import { zodResolver } from '@hookform/resolvers/zod';
import {
  type ApplicationDto,
  type ConnectionType,
  createInstallationSchema,
  INSTALLATION_DEFAULT_DAYS,
  INSTALLATION_KIND_LABELS,
  type InstallationDto,
  type InstallationKind,
  type InstallationOrganizationDto,
  installationDueDate,
  installationKindsFor,
  kindExcludesSubcontract,
  kyivCalendarDate,
  type SupervisorDto,
} from '@tu-registry/shared';
import { useEffect, useRef } from 'react';
import { type FieldPath, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { useDayOff } from '@/features/calendar';
import { documentStyles } from '@/features/documents';
import {
  type AgreementChoice,
  choiceLabel,
  useAgreementSources,
  useSubcontracts,
} from '@/features/subcontracts';
import { useInstallationOrganizations, useSupervisors } from '@/features/supervisors';
import { useTechnicalConditions } from '@/features/technicalConditions';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate } from '@/shared/lib/format';
import { notifyError } from '@/shared/lib/notify';
import { Button, Dialog, LoadFailed, SelectField, Spinner, TextField } from '@/shared/ui';
import { useCreateInstallation, useInstallations, useUpdateInstallation } from './queries';

type FormInput = z.input<typeof createInstallationSchema>;
type FormData = z.output<typeof createInstallationSchema>;
type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

const FORM_ID = 'installation-form';

type Props = {
  app: ApplicationDto;
  /** The installation to change; a new one when absent. */
  installation?: InstallationDto;
  onClose: () => void;
  onSaved: (saved: InstallationDto) => void;
};

/**
 * «Монтаж» (2026-12-02): the works handed to an installation organization — which networks,
 * when the project documents were handed over, who answers for the works and the days for them
 * (30 unless typed otherwise); the term follows (calendar days). The kinds follow the valid TU's
 * connection; the external networks are not offered while a subcontract is in force.
 * Queues of construction (2026-12-13): the external networks (a reconstruction) are made to an
 * additional agreement whose queue has neither a subcontractor nor fitters yet; the internal ones
 * and a standard connection's take none.
 */
export function InstallationDialog(props: Props) {
  const organizations = useInstallationOrganizations();
  const supervisors = useSupervisors();
  const technicalConditions = useTechnicalConditions(props.app.id);
  const subcontracts = useSubcontracts(props.app.id);
  const installations = useInstallations(props.app.id);
  const sources = useAgreementSources(props.app.id);
  const title = props.installation ? 'Монтаж' : 'Новий монтаж';
  const queries = [organizations, supervisors, technicalConditions, subcontracts, installations];
  const failed = queries.find((query) => query.isError) ?? sources.failed;
  if (
    failed ||
    sources.isPending ||
    !organizations.data ||
    !supervisors.data ||
    !technicalConditions.data ||
    !subcontracts.data ||
    !installations.data
  ) {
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
  // With agreements, the external networks are taken per queue (2026-12-13).
  const agreements =
    connectionType && connectionType !== 'STANDARD'
      ? sources.choices(subcontracts.data, props.installation?.id)
      : null;
  const subcontractInForce = agreements
    ? !agreements.some((choice) => !choice.takenBy)
    : subcontracts.data.some((row) => !row.cancellation);
  // One valid of each kind: the kinds of the others in force are not offered; the external
  // networks of a queued connection while an agreement is free.
  const takenKinds = installations.data
    .filter(
      (row) =>
        !row.cancellation &&
        row.id !== props.installation?.id &&
        !(agreements && kindExcludesSubcontract(row.kind)),
    )
    .map((row) => row.kind);
  return (
    <InstallationForm
      {...props}
      title={title}
      organizations={organizations.data}
      supervisors={supervisors.data}
      connectionType={connectionType ?? 'STANDARD'}
      subcontractInForce={subcontractInForce}
      takenKinds={takenKinds}
      agreements={agreements}
    />
  );
}

/** The active ones, and the installation's own (deactivated or gone by now). */
function choices<T extends { id: string; isActive: boolean }>(
  rows: T[],
  current: { id: string; label: string } | undefined,
  label: (row: T) => string,
  inactive: string,
) {
  return [
    ...rows
      .filter((row) => row.isActive || row.id === current?.id)
      .map((row) => ({
        value: row.id,
        label: row.isActive ? label(row) : `${label(row)} (${inactive})`,
      })),
    ...(current && !rows.some((row) => row.id === current.id)
      ? [{ value: current.id, label: current.label }]
      : []),
  ];
}

function InstallationForm({
  app,
  installation,
  title,
  organizations,
  supervisors,
  connectionType,
  subcontractInForce,
  takenKinds,
  agreements,
  onClose,
  onSaved,
}: Props & {
  takenKinds: InstallationKind[];
  /** The agreements to choose from; null for a standard connection (2026-12-13). */
  agreements: AgreementChoice[] | null;
  title: string;
  organizations: InstallationOrganizationDto[];
  supervisors: SupervisorDto[];
  connectionType: ConnectionType;
  subcontractInForce: boolean;
}) {
  const create = useCreateInstallation(app.id);
  const update = useUpdateInstallation(app.id);
  const dayOff = useDayOff();
  const kinds: InstallationKind[] = installationKindsFor(connectionType, subcontractInForce).filter(
    (kind) => !takenKinds.includes(kind),
  );
  // A change keeps its own kind among the choices.
  if (installation && !kinds.includes(installation.kind)) kinds.unshift(installation.kind);
  const {
    register,
    watch,
    setValue,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(createInstallationSchema),
    defaultValues: {
      kind: installation?.kind ?? (kinds.length === 1 ? kinds[0] : ('' as InstallationKind)),
      organizationId: installation?.organization.id ?? '',
      transferDate: installation?.transferDate ?? kyivCalendarDate(),
      supervisorId: installation?.supervisor.id ?? '',
      workDays: String(installation?.workDays ?? INSTALLATION_DEFAULT_DAYS),
      invoiceId: installation
        ? (installation.invoiceId ?? '')
        : (agreements?.find((choice) => !choice.takenBy)?.invoiceId ?? ''),
    },
  });
  // The agreement only for the external networks (a reconstruction).
  const kind = watch('kind');
  const toAgreement = Boolean(agreements) && !!kind && kindExcludesSubcontract(kind);

  const onSubmit = handleSubmit(async (typed) => {
    const values = { ...typed, invoiceId: toAgreement ? typed.invoiceId : null };
    try {
      const saved = installation
        ? await update.mutateAsync({
            id: installation.id,
            input: { ...values, version: installation.version },
          })
        : await create.mutateAsync(values);
      onSaved(saved);
    } catch (error) {
      const apiError = toApiError(error);
      const fieldErrors = (apiError.details as ServerErrorDetails | undefined)?.fieldErrors ?? {};
      const fields = Object.entries(fieldErrors);
      for (const [field, messages] of fields) {
        if (messages?.[0]) setError(field as FieldPath<FormInput>, { message: messages[0] });
      }
      if (fields.length === 0) notifyError(apiError.message);
    }
  });

  const organizationId = watch('organizationId');
  const currentOrganization = installation?.organization;
  const organizationOptions = [
    { value: '', label: 'Оберіть організацію' },
    ...choices(
      organizations,
      currentOrganization && {
        id: currentOrganization.id,
        label: `${currentOrganization.name}`,
      },
      (row) => `${row.name}`,
      'неактивна',
    ),
  ];
  // The people of the chosen organization only.
  const own = supervisors.filter((row) => row.organizationId === organizationId);
  const currentPerson =
    installation && installation.organization.id === organizationId
      ? { id: installation.supervisor.id, label: installation.supervisor.fullName }
      : undefined;
  const people = [
    {
      value: '',
      label: organizationId ? 'Оберіть відповідальну особу' : 'Спершу оберіть організацію',
    },
    ...choices(own, currentPerson, (row) => row.fullName, 'неактивна'),
  ];
  // Another organization, other people: its only active one is chosen at once — once the
  // select shows them.
  const shownOrganization = useRef(organizationId);
  useEffect(() => {
    if (shownOrganization.current === organizationId) return;
    shownOrganization.current = organizationId;
    const active = supervisors.filter(
      (row) => row.organizationId === organizationId && row.isActive,
    );
    setValue('supervisorId', active.length === 1 ? active[0]!.id : '');
  }, [organizationId, supervisors, setValue]);

  // The term as typed: the transfer date + the days, in calendar days.
  const transferDate = watch('transferDate');
  const workDays = Number(watch('workDays'));
  const dueDate =
    /^\d{4}-\d{2}-\d{2}$/.test(transferDate ?? '') && Number.isInteger(workDays) && workDays > 0
      ? formatCalendarDate(installationDueDate(transferDate!, workDays))
      : '—';

  return (
    <Dialog
      busy={isSubmitting}
      open
      title={title}
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          {installation ? 'Зберегти' : 'Додати'}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={documentStyles.formContents}>
        <SelectField
          label="Вид монтажу"
          options={[
            ...(kinds.length > 1 ? [{ value: '', label: 'Оберіть вид монтажу' }] : []),
            ...kinds.map((value) => ({ value, label: INSTALLATION_KIND_LABELS[value] })),
          ]}
          hint={
            subcontractInForce && connectionType !== 'RECONSTRUCTION'
              ? agreements
                ? agreements.length === 0
                  ? 'Зовнішні мережі — до додаткової угоди: спершу внесіть її'
                  : 'Зовнішні мережі кожної додаткової угоди вже доручено'
                : 'Зовнішні мережі виконує субпідрядник за чинним договором субпідряду'
              : undefined
          }
          error={
            errors.kind?.message ??
            (kinds.length === 0
              ? agreements
                ? agreements.length === 0
                  ? 'Реконструкція — до додаткової угоди: спершу внесіть її'
                  : 'Реконструкцію кожної додаткової угоди вже доручено'
                : 'Реконструкцію вже доручено субпідряднику: спершу скасуйте договір субпідряду'
              : undefined)
          }
          {...register('kind')}
        />
        {toAgreement && agreements && (
          <SelectField
            label="До додаткової угоди"
            error={errors.invoiceId?.message}
            options={[
              { value: '', label: 'Оберіть додаткову угоду', disabled: true },
              ...agreements.map((choice) => ({
                value: choice.invoiceId,
                label: choiceLabel(choice),
                disabled: !!choice.takenBy,
              })),
            ]}
            {...register('invoiceId')}
          />
        )}
        <SelectField
          label="Монтажна організація"
          options={organizationOptions}
          error={errors.organizationId?.message}
          {...register('organizationId')}
        />
        <TextField
          label="Дата передачі проєктної документації"
          type="date"
          max={kyivCalendarDate()}
          error={errors.transferDate?.message ?? dayOff(transferDate)}
          {...register('transferDate')}
        />
        <SelectField
          label="Відповідальна особа"
          options={people}
          error={errors.supervisorId?.message}
          {...register('supervisorId')}
        />
        <TextField
          label="Кількість днів на виконання робіт"
          inputMode="numeric"
          autoComplete="off"
          error={errors.workDays?.message}
          {...register('workDays')}
        />
        <p className={documentStyles.muted}>
          Строк виконання робіт: <strong>{dueDate}</strong>
        </p>
      </form>
    </Dialog>
  );
}
