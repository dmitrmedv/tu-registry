import { zodResolver } from '@hookform/resolvers/zod';
import {
  CLARIFICATION_METHOD_LABELS,
  CLARIFICATION_METHODS,
  clarificationSchema,
  kyivCalendarDate,
  type ResponseDto,
} from '@tu-registry/shared';
import { type FieldPath, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { documentStyles } from '@/features/documents';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate } from '@/shared/lib/format';
import { notifyError } from '@/shared/lib/notify';
import { Button, ChoiceField, Dialog, TextAreaField, TextField } from '@/shared/ui';
import styles from './ClarificationDialog.module.scss';
import { useClarificationDue, useUpdateResponse } from './queries';

type FormInput = {
  /** None chosen yet: a clarification from before 2026-12-27, or a second click on the choice. */
  method: string | null;
  incomingNumber: string;
  date: string;
  note: string;
};
type FormOutput = z.output<typeof clarificationSchema>;
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

const FORM_ID = 'response-clarification-form';
const METHODS = CLARIFICATION_METHODS.map((value) => ({
  value,
  label: CLARIFICATION_METHOD_LABELS[value],
}));

type Props = {
  response: ResponseDto;
  onClose: () => void;
  onSaved: (response: ResponseDto) => void;
};

/**
 * «Внести уточнення» (2026-12-27): the customer clarified what the response asked for, by a
 * letter or orally, and the TU term goes on. The remarks are shown to check that all of them are
 * answered; under the date — the new end of the term.
 */
export function ClarificationDialog({ response, onClose, onSaved }: Props) {
  const update = useUpdateResponse(response.applicationId);
  const current = response.clarification;
  const today = kyivCalendarDate();
  const {
    register,
    watch,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    // The form's empty choice is refused by the schema.
    resolver: zodResolver(clarificationSchema) as never,
    defaultValues: {
      method: current ? current.method : 'LETTER',
      incomingNumber: current?.incomingNumber ?? '',
      date: current?.date ?? today,
      note: current?.note ?? '',
    },
  });
  const oral = watch('method') === 'ORAL';
  const date = watch('date');
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= response.responseDate && date <= today;
  const dueDate = useClarificationDue(response, valid ? date : null).data?.dueDate;

  const onSubmit = handleSubmit(async (clarification) => {
    try {
      onSaved(
        await update.mutateAsync({
          id: response.id,
          input: { version: response.version, clarification },
        }),
      );
    } catch (error) {
      const apiError = toApiError(error);
      const fields = Object.entries(
        (apiError.details as ServerErrorDetails | undefined)?.fieldErrors ?? {},
      );
      for (const [field, messages] of fields) {
        if (messages?.[0]) setError(field as FieldPath<FormInput>, { message: messages[0] });
      }
      if (fields.length === 0) notifyError(apiError.message);
    }
  });

  return (
    <Dialog
      busy={isSubmitting}
      open
      title={`Уточнення до відповіді № ${response.outgoingNumber}`}
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          Зберегти
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={documentStyles.formContents}>
        {response.description && (
          <section className={styles.remarks} aria-label="Перелік зауважень">
            <p className={documentStyles.muted}>Вносьте, коли замовник уточнив усі зауваження:</p>
            <p className={styles.text}>{response.description}</p>
          </section>
        )}
        <ChoiceField
          legend="Спосіб"
          options={METHODS}
          error={errors.method?.message}
          {...register('method')}
        />
        <div className={styles.row}>
          {!oral && (
            <TextField
              label="Вхідний №"
              autoComplete="off"
              error={errors.incomingNumber?.message}
              {...register('incomingNumber')}
            />
          )}
          <TextField
            label={oral ? 'Дата розмови' : 'Дата надходження'}
            type="date"
            min={response.responseDate}
            max={today}
            hint={
              dueDate
                ? `Строк ТУ ${dueDate < today ? 'минув' : '— до'} ${formatCalendarDate(dueDate)}`
                : undefined
            }
            error={errors.date?.message}
            {...register('date')}
          />
        </div>
        <TextAreaField
          label={oral ? 'Зміст уточнення' : 'Зміст уточнення (необовʼязково)'}
          rows={3}
          autoGrow
          placeholder={
            oral ? 'Замовник зателефонував, огляд обʼєкта домовлено на 29.12' : undefined
          }
          error={errors.note?.message}
          {...register('note')}
        />
      </form>
    </Dialog>
  );
}
