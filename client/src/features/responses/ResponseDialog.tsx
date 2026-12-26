import { zodResolver } from '@hookform/resolvers/zod';
import {
  type ApplicationDto,
  kyivCalendarDate,
  type ResponseDto,
  responseFormSchema,
} from '@tu-registry/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type FieldPath, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { ScanPanel, useScanChange } from '@/features/applications';
import { documentStyles } from '@/features/documents';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate } from '@/shared/lib/format';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { downloadFile } from '@/shared/lib/pdf';
import { Alert, Button, Dialog, TextAreaField, TextField } from '@/shared/ui';
import { responsesApi } from './api';
import {
  useCreateResponse,
  useNextResponseNumber,
  useRemoveResponseDocument,
  useUpdateResponse,
  useUploadResponseDocument,
} from './queries';
import styles from './ResponseDialog.module.scss';
import { useDayOff } from '@/features/calendar';
import {
  OverdueNotice,
  useOverdueBlocked,
  useOverdueDue,
  useResponseDueDate,
} from '@/features/processing';

type FormInput = z.input<ReturnType<typeof responseFormSchema>>;
type FormOutput = z.output<ReturnType<typeof responseFormSchema>>;
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

const FORM_ID = 'response-form';

type Props = {
  app: ApplicationDto;
  /** Editing this one; a new response when absent. */
  response?: ResponseDto;
  onClose: () => void;
  onSaved: (response: ResponseDto) => void;
};

/**
 * A response, laid out by the mock-up of 2026-12-26: number, date and the list of remarks
 * (required) beside its Word document. No engineer to choose: it is written to the application's executor, so it
 * waits until one is assigned. The file changes on «Зберегти», after the fields: if only it
 * fails, the response is already saved — the dialog switches to editing it, and saving again
 * sends just the file.
 */
export function ResponseDialog({ app, response: initial, onClose, onSaved }: Props) {
  const [response, setResponse] = useState(initial);
  // The file goes to the response just saved: its id is known only after the fields are.
  const idRef = useRef(initial?.id);
  const create = useCreateResponse(app.id);
  const update = useUpdateResponse(app.id);
  const uploadDocument = useUploadResponseDocument(app.id);
  const removeDocument = useRemoveResponseDocument(app.id);
  const document = useScanChange({
    upload: (file) => uploadDocument.mutateAsync({ id: idRef.current!, file }),
    remove: () => removeDocument.mutateAsync(idRef.current!),
    label: 'Документ',
  });
  const dayOff = useDayOff();
  const savedNumber = response?.outgoingNumber;
  const schema = useMemo(() => responseFormSchema(savedNumber), [savedNumber]);
  const {
    register,
    watch,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(schema),
    defaultValues: {
      outgoingNumber: initial?.outgoingNumber ?? '',
      responseDate: initial?.responseDate ?? kyivCalendarDate(),
      description: initial?.description ?? '',
      overdueReason: '',
    },
  });
  // Past the term (2026-12-19): known ahead for a new response, or refused by the server.
  const [refusal, setRefusal] = useState<{ date: string; message: string } | null>(null);
  const responseDate = watch('responseDate');
  // The next number shows by itself and may be typed over (2026-12-26). Only a typed one is sent:
  // otherwise the server takes the free one at the moment of saving.
  const typedNumber = Boolean(dirtyFields.outgoingNumber);
  const nextNumber = useNextResponseNumber(
    app.id,
    !response && /^\d{4}-\d{2}-\d{2}$/.test(responseDate) ? responseDate : null,
  ).data;
  useEffect(() => {
    if (nextNumber && !typedNumber) setValue('outgoingNumber', nextNumber);
  }, [nextNumber, typedNumber, setValue]);
  const dueDate = useOverdueDue(app, 'response', responseDate, response?.responseDate);
  // The term itself, until it is missed: then the notice says so.
  const lastDay = useResponseDueDate(app);
  const refused = refusal?.date === responseDate ? refusal.message : null;
  const blocked = useOverdueBlocked(dueDate, refused);

  const hasDocument =
    document.change.kind === 'replace' ||
    (document.change.kind === 'keep' && Boolean(response?.document));
  const unassigned = !response && !app.assignment;

  const save = async (values: FormOutput) => {
    if (!response) {
      // The reason only when asked for (past the term).
      const { overdueReason, outgoingNumber, ...fields } = values;
      return create.mutateAsync({
        ...fields,
        ...(typedNumber && { outgoingNumber }),
        ...(overdueReason && { overdueReason }),
      });
    }
    const current = {
      outgoingNumber: response.outgoingNumber,
      responseDate: response.responseDate,
      description: response.description,
    };
    const changed = (Object.keys(current) as (keyof typeof current)[]).filter(
      (field) => values[field] !== current[field],
    );
    if (changed.length === 0) return response;
    return update.mutateAsync({
      id: response.id,
      input: {
        version: response.version,
        ...Object.fromEntries(changed.map((field) => [field, values[field]])),
        // The reason goes with a new date, judged again.
        ...(changed.includes('responseDate') && values.overdueReason
          ? { overdueReason: values.overdueReason }
          : {}),
      },
    });
  };

  const onSubmit = handleSubmit(async (values) => {
    let saved: ResponseDto;
    try {
      saved = await save(values);
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.code === 'DEADLINE_EXPIRED') {
        setRefusal({ date: values.responseDate, message: apiError.message });
        return;
      }
      const fieldErrors = (apiError.details as ServerErrorDetails | undefined)?.fieldErrors ?? {};
      const fields = Object.entries(fieldErrors);
      for (const [field, messages] of fields) {
        if (messages?.[0]) setError(field as FieldPath<FormInput>, { message: messages[0] });
      }
      if (fields.length === 0) notifyError(apiError.message);
      return;
    }
    // From here on the dialog changes this response, whatever happens to the file.
    idRef.current = saved.id;
    setResponse(saved);
    setValue('outgoingNumber', saved.outgoingNumber);
    try {
      await document.apply();
    } catch {
      // The response stands, the file does not: the reason is in a notification already.
      if (!response) notifySuccess(`Відповідь № ${saved.outgoingNumber} збережено`);
      return;
    }
    onSaved(saved);
  });

  return (
    <Dialog
      busy={isSubmitting}
      open
      size="lg"
      title={initial ? `Відповідь № ${initial.outgoingNumber}` : 'Нова відповідь'}
      onClose={onClose}
      footer={
        <Button
          type="submit"
          form={FORM_ID}
          variant="primary"
          loading={isSubmitting}
          disabled={blocked || unassigned}
        >
          {response ? 'Зберегти' : 'Додати'}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={documentStyles.formContents}>
        {unassigned && (
          <Alert variant="warning">
            Виконавця заяви не призначено: відповідь записується на виконавця, тож спершу призначте
            його в картці заяви.
          </Alert>
        )}
        <div className={styles.row}>
          <div className={styles.fields}>
            <TextField
              label="№ Відповіді"
              autoComplete="off"
              error={errors.outgoingNumber?.message}
              {...register('outgoingNumber')}
            />
            <TextField
              label="Дата відповіді"
              type="date"
              max={kyivCalendarDate()}
              hint={
                !response && lastDay && !dueDate
                  ? `Строк — до ${formatCalendarDate(lastDay)}`
                  : undefined
              }
              error={errors.responseDate?.message ?? dayOff(watch('responseDate'))}
              {...register('responseDate')}
            />
            <TextAreaField
              className={styles.description}
              label="Перелік зауважень"
              rows={3}
              autoGrow
              error={errors.description?.message}
              {...register('description')}
            />
          </div>
          <ScanPanel
            title={hasDocument ? 'Документ відповіді додано' : 'Додати docx'}
            fileType="docx"
            scan={response?.document ?? null}
            scanChange={document}
            onView={() =>
              downloadFile(
                () => responsesApi.documentFile(app.id, response!.id),
                response!.document!.name,
              )
            }
            disabled={isSubmitting}
            // As the TU's Word document.
            wordy
            noReplace
            trashIcon
          />
        </div>
        <OverdueNotice
          kind="response"
          dueDate={dueDate}
          refusal={refused}
          reasonError={errors.overdueReason?.message}
          reason={register('overdueReason')}
        />
      </form>
    </Dialog>
  );
}
