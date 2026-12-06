import { zodResolver } from '@hookform/resolvers/zod';
import {
  type ApplicationDto,
  createTieInSchema,
  type InstallationOrganizationDto,
  kyivCalendarDate,
  NO_TIE_IN,
  type TieInDto,
  type TieInFileKind,
  tieInOptional,
} from '@tu-registry/shared';
import { useRef, useState } from 'react';
import { type FieldPath, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { ScanPanel, useScanChange } from '@/features/applications';
import { useDayOff } from '@/features/calendar';
import { documentStyles } from '@/features/documents';
import { useInstallationOrganizations } from '@/features/supervisors';
import { useTechnicalConditions } from '@/features/technicalConditions';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate } from '@/shared/lib/format';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { openPdf } from '@/shared/lib/pdf';
import { Button, Dialog, LoadFailed, SelectField, Spinner, TextField } from '@/shared/ui';
import { tieInsApi } from './api';
import { useCreateTieIn, useRemoveTieInFile, useUpdateTieIn, useUploadTieInFile } from './queries';
import { tieInName } from './tieInName';
import styles from './TieInDialog.module.scss';

type FormInput = z.input<typeof createTieInSchema>;
type FormData = z.output<typeof createTieInSchema>;
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

const FORM_ID = 'tie-in-form';

type Props = {
  app: ApplicationDto;
  /** The tie-in to change; a new one when absent. */
  tieIn?: TieInDto;
  onClose: () => void;
  onSaved: (saved: TieInDto) => void;
};

/**
 * «Врізка» (2026-12-06): who does the tie-in (МД, СВП, … — or nobody, for a non-standard
 * connection with more capacity), the day it was done (the work order) once it was, and the
 * scans: the scheme and the form N at once, the act of the connection service once the date is
 * there. The scans change only on «Зберегти», after the fields.
 */
export function TieInDialog(props: Props) {
  const organizations = useInstallationOrganizations();
  const technicalConditions = useTechnicalConditions(props.app.id);
  const title = props.tieIn ? 'Врізка' : 'Нова врізка';
  const failed = [organizations, technicalConditions].find((query) => query.isError);
  if (failed || !organizations.data || !technicalConditions.data) {
    return (
      <Dialog open title={title} onClose={props.onClose}>
        {failed ? (
          <LoadFailed error={failed.error} onRetry={() => failed.refetch()} />
        ) : (
          <Spinner label="Завантаження…" />
        )}
      </Dialog>
    );
  }
  const connectionType = technicalConditions.data.find((row) => !row.cancellation)?.connectionType;
  return (
    <TieInForm
      {...props}
      title={title}
      organizations={organizations.data}
      // «Без врізання» — for more capacity; a tie-in that already goes without keeps it.
      optional={tieInOptional(connectionType) || (!!props.tieIn && !props.tieIn.organization)}
    />
  );
}

function TieInForm({
  app,
  tieIn: initial,
  title,
  organizations,
  optional,
  onClose,
  onSaved,
}: Props & { title: string; organizations: InstallationOrganizationDto[]; optional: boolean }) {
  const [tieIn, setTieIn] = useState(initial);
  // The files go to the tie-in just saved: its id is known only after the fields are.
  const idRef = useRef(initial?.id);
  const create = useCreateTieIn(app.id);
  const update = useUpdateTieIn(app.id);
  const uploadFile = useUploadTieInFile(app.id);
  const removeFile = useRemoveTieInFile(app.id);
  const fileChange = (kind: TieInFileKind) => ({
    upload: (file: File, onProgress?: (percent: number) => void) =>
      uploadFile.mutateAsync({ id: idRef.current!, kind, file, onProgress }),
    remove: () => removeFile.mutateAsync({ id: idRef.current!, kind }),
  });
  const scheme = useScanChange(fileChange('scheme'));
  const formN = useScanChange(fileChange('formN'));
  const act = useScanChange(fileChange('act'));
  const dayOff = useDayOff();
  const {
    register,
    watch,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(createTieInSchema),
    defaultValues: {
      organizationId: initial ? (initial.organization?.id ?? NO_TIE_IN) : '',
      tieInDate: initial?.tieInDate ?? '',
    },
  });

  const save = async (values: FormData) => {
    if (!tieIn) return create.mutateAsync(values);
    const unchanged =
      values.organizationId === (tieIn.organization?.id ?? NO_TIE_IN) &&
      values.tieInDate === tieIn.tieInDate;
    return unchanged
      ? tieIn
      : update.mutateAsync({ id: tieIn.id, input: { ...values, version: tieIn.version } });
  };

  const onSubmit = handleSubmit(async (typed) => {
    // Without a tie-in there is no date, whatever was typed before.
    const values = typed.organizationId === NO_TIE_IN ? { ...typed, tieInDate: null } : typed;
    let saved: TieInDto;
    try {
      // The act removed with its date: the act goes first (the server keeps the date while it is).
      if (tieIn && act.change.kind === 'remove') await act.apply();
      saved = await save(values);
    } catch (error) {
      const apiError = toApiError(error);
      const fieldErrors = (apiError.details as ServerErrorDetails | undefined)?.fieldErrors ?? {};
      const fields = Object.entries(fieldErrors);
      for (const [field, messages] of fields) {
        if (messages?.[0]) setError(field as FieldPath<FormInput>, { message: messages[0] });
      }
      if (fields.length === 0) notifyError(apiError.message);
      return;
    }
    // From here on the dialog changes this tie-in, whatever happens to the files.
    idRef.current = saved.id;
    setTieIn(saved);
    try {
      await scheme.apply();
      await formN.apply();
      if (saved.tieInDate) await act.apply();
    } catch {
      // The tie-in stands, a file does not: the reason is in a notification already.
      if (!tieIn) notifySuccess(`${tieInName(saved)} збережено`);
      return;
    }
    onSaved(saved);
  });

  const viewFile = (kind: TieInFileKind) => () =>
    openPdf(() => tieInsApi.file(app.id, tieIn!.id, kind), tieIn?.[kind]?.name ?? 'скан.pdf');

  const organizationId = watch('organizationId');
  const tieInDate = watch('tieInDate') as string | undefined;
  const current = tieIn?.organization;
  const options = [
    { value: '', label: 'Оберіть відділ' },
    ...organizations
      .filter((row) => row.isActive || row.id === current?.id)
      .map((row) => ({
        value: row.id,
        label: `${row.shortName} — ${row.name}${row.isActive ? '' : ' (неактивний)'}`,
      })),
    ...(current && !organizations.some((row) => row.id === current.id)
      ? [{ value: current.id, label: `${current.shortName} — ${current.name}` }]
      : []),
    ...(optional ? [{ value: NO_TIE_IN, label: 'Без врізання' }] : []),
  ];
  const withTieIn = organizationId !== NO_TIE_IN;

  return (
    <Dialog
      busy={isSubmitting}
      open
      size="xl"
      title={tieIn ? tieInName(tieIn) : title}
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          {tieIn ? 'Зберегти' : 'Додати'}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={documentStyles.formContents}>
        <div className={styles.row}>
          <div className={styles.fields}>
            <SelectField
              label="Відділ, що виконує врізання"
              options={options}
              error={errors.organizationId?.message}
              {...register('organizationId')}
            />
            {withTieIn && (
              <TextField
                label="Дата фактичного врізання (наряд на врізання)"
                type="date"
                max={kyivCalendarDate()}
                hint="Заповніть, коли врізання виконано"
                error={errors.tieInDate?.message ?? dayOff(tieInDate)}
                {...register('tieInDate')}
              />
            )}
            <p className={documentStyles.muted}>
              Дата внесення:{' '}
              <strong>{formatCalendarDate(tieIn?.enteredDate ?? kyivCalendarDate())}</strong>
            </p>
          </div>
          <div className={styles.files}>
            <ScanPanel
              title="Скан схеми"
              scan={tieIn?.scheme ?? null}
              scanChange={scheme}
              onView={viewFile('scheme')}
              disabled={isSubmitting}
            />
            <ScanPanel
              title="Скан форми Н"
              scan={tieIn?.formN ?? null}
              scanChange={formN}
              onView={viewFile('formN')}
              disabled={isSubmitting}
            />
            {/* The act follows the tie-in: once its date is typed (2026-12-06). */}
            {((withTieIn && tieInDate) || tieIn?.act) && (
              <ScanPanel
                title="Скан акта надання послуги з приєднання"
                scan={tieIn?.act ?? null}
                scanChange={act}
                onView={viewFile('act')}
                disabled={isSubmitting}
              />
            )}
          </div>
        </div>
      </form>
    </Dialog>
  );
}
