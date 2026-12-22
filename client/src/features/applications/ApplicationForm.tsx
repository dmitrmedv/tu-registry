import { zodResolver } from '@hookform/resolvers/zod';
import {
  type ApplicationDto,
  type CreateApplicationData,
  type CreateApplicationInput,
  createApplicationSchema,
  hasRegistrationRights,
  kyivCalendarDate,
  type ManualApplicationData,
  manualApplicationSchema,
} from '@tu-registry/shared';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import {
  type FieldErrors,
  type FieldPath,
  FormProvider,
  type Resolver,
  useForm,
} from 'react-hook-form';
import { useCurrentUser } from '@/features/auth';
import { useDepartments } from '@/features/departments';
import { toApiError } from '@/shared/api/apiError';
import { useFormDraft } from '@/shared/hooks/useFormDraft';
import { formatCalendarDate, formatDateTime } from '@/shared/lib/format';
import { Button, LinkButton, SelectField, Spinner, TextField } from '@/shared/ui';
import { ApplicationContentFields, CommentField } from './ApplicationContentFields';
import styles from './ApplicationForm.module.scss';
import { ManualNumberStatus } from './ManualNumberStatus';
import { useCreateApplication, useCreateManualApplication, useNextNumber } from './queries';
import { notifyError } from '@/shared/lib/notify';
import { useDayOff } from '@/features/calendar';

type FormValues = CreateApplicationInput & { manual: boolean; regDate: string; regSeq: string };
type Submitted =
  (CreateApplicationData & { manual: false }) | (ManualApplicationData & { manual: true });

type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

/** One form, two strict schemas: the switch decides which one validates the values. */
function useApplicationResolver(today: string): Resolver<FormValues, unknown, Submitted> {
  return useMemo(() => {
    const autoResolver = zodResolver(createApplicationSchema);
    const manualResolver = zodResolver(manualApplicationSchema(today));
    return async (values, context, options) => {
      const { manual, regDate, regSeq, ...fields } = values;
      const result = manual
        ? await manualResolver({ ...fields, regDate, regSeq }, context, options as never)
        : await autoResolver(fields, context, options as never);
      if (Object.keys(result.errors).length > 0) {
        return { values: {}, errors: result.errors as FieldErrors<FormValues> };
      }
      return { values: { ...(result.values as object), manual } as Submitted, errors: {} };
    };
  }, [today]);
}

/** «28.11.2026» → «28.11.26», as in the mock-up. */
const shortDate = (iso: string) => formatCalendarDate(iso).replace(/\.\d{2}(\d{2})$/, '.$1');

function RegistrationPreview({ next }: { next: ReturnType<typeof useNextNumber> }) {
  if (next.isPending) return <Spinner label="Визначення наступного номера…" />;
  if (next.isError) {
    return <p className={styles.preview}>Дату й номер буде присвоєно під час збереження.</p>;
  }
  // Orientational: another registration may take it first; the number is given on saving.
  return (
    <p className={styles.preview}>
      Заяву буде зареєстровано за номером {next.data.regNumber} від {shortDate(next.data.regDate)}
    </p>
  );
}

const EMPTY_VALUES: FormValues = {
  customer: '',
  customerRepresentative: '',
  phone: '',
  email: '',
  extraPhones: [],
  extraEmails: [],
  objectAddress: '',
  areaType: '' as FormValues['areaType'],
  submissionMethod: '' as FormValues['submissionMethod'],
  gasificationType: '' as FormValues['gasificationType'],
  objectType: '' as FormValues['objectType'],
  objectCategory: '' as FormValues['objectCategory'],
  objectCategoryOther: '',
  accountNumber: '',
  comment: '',
  projectDeveloper: '' as FormValues['projectDeveloper'],
  connectionContractor: '' as FormValues['connectionContractor'],
  meterInstaller: '' as FormValues['meterInstaller'],
  equipmentSupplier: '' as FormValues['equipmentSupplier'],
  department: undefined,
  // Every new form starts in automatic mode, also right after a manual entry.
  manual: false,
  regDate: '',
  regSeq: '',
};

/** `onCreated` may be async (the page uploads the scan): the form stays busy until it ends. */
type Props = {
  onCreated: (app: ApplicationDto) => void | Promise<void>;
  /** The scan's zone, in the registration block beside the number (mock-up of 2026-11-28). */
  scan?: ReactNode;
};

export function ApplicationForm({ onCreated, scan }: Props) {
  const user = useCurrentUser();
  const canRegisterManually = hasRegistrationRights(user);
  const chooseDepartment = user.role === 'ADMIN';
  const departments = useDepartments();
  const today = kyivCalendarDate();
  const createAuto = useCreateApplication();
  const createManual = useCreateManualApplication();

  // An admin registers into their own department unless they pick another; a user always
  // into their own.
  const emptyValues = useMemo<FormValues>(
    () => ({ ...EMPTY_VALUES, department: user.department }),
    [user.department],
  );
  // Typed data survives a page reload; the draft belongs to this user only.
  const draft = useFormDraft(`new-application:${user.id}`, emptyValues);
  const [draftNoticeVisible, setDraftNoticeVisible] = useState(draft.restoredAt !== null);

  const dayOff = useDayOff();
  const form = useForm<FormValues, unknown, Submitted>({
    resolver: useApplicationResolver(today),
    // Rights may have been revoked since the draft was saved.
    defaultValues: {
      ...draft.initialValues,
      manual: canRegisterManually && draft.initialValues.manual,
      department: (chooseDepartment && draft.initialValues.department) || user.department,
    },
  });
  const {
    register,
    handleSubmit,
    setError,
    watch,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = form;
  const manual = watch('manual');
  const department = watch('department') ?? user.department;
  const next = useNextNumber(department);
  // The number automatic registration would give next is the one to recommend (2026-12-11), in
  // the field itself; only for a date of its year (or none yet), since numbering starts anew.
  const regYear = watch('regDate')?.slice(0, 4);
  const recommendedNumber =
    next.data && (!regYear || Number(regYear) === next.data.regYear)
      ? next.data.regNumber
      : undefined;

  useEffect(() => {
    const subscription = watch((values) => draft.save(values as FormValues));
    return () => subscription.unsubscribe();
  }, [watch, draft]);

  const discardDraft = () => {
    reset(emptyValues);
    draft.clear();
    setDraftNoticeVisible(false);
  };

  const onSubmit = handleSubmit(async (values) => {
    try {
      // Only an admin chooses; for a user the server takes their own department anyway.
      if (!chooseDepartment) delete values.department;
      if (values.manual) {
        const { manual: _manual, ...data } = values;
        const created = await createManual.mutateAsync(data);
        draft.clear();
        await onCreated(created);
      } else {
        const { manual: _manual, ...data } = values;
        const created = await createAuto.mutateAsync(data);
        draft.clear();
        await onCreated(created);
      }
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.code === 'REG_NUMBER_TAKEN') {
        setError('regSeq', { message: apiError.message }, { shouldFocus: true });
        return;
      }
      // Server-side validation mirrors the client; show its field messages where they belong.
      const fieldErrors = (apiError.details as ServerErrorDetails | undefined)?.fieldErrors ?? {};
      for (const [field, messages] of Object.entries(fieldErrors)) {
        if (messages?.[0]) setError(field as FieldPath<FormValues>, { message: messages[0] });
      }
      notifyError(apiError.message);
    }
  });

  const departmentField = chooseDepartment && !departments.isPending && (
    // Rendered once the departments are loaded: an uncontrolled select takes its value from the
    // form when it mounts, and must have that option by then.
    <SelectField
      label="Управління"
      aria-required
      options={departments.activeOptions}
      title="Заява отримає номер цього управління й буде видна його працівникам"
      {...register('department')}
    />
  );

  return (
    <FormProvider {...form}>
      <form className={`${styles.form} ${styles.applicationForm}`} onSubmit={onSubmit} noValidate>
        {draftNoticeVisible && draft.restoredAt && (
          <div className={styles.notice} role="status">
            <span>Відновлено незбережені дані від {formatDateTime(draft.restoredAt)}.</span>
            <Button className={styles.secondary} onClick={discardDraft}>
              Очистити форму
            </Button>
          </div>
        )}

        <ApplicationContentFields department={departmentField} />

        {/* The number, the comment, the scan and the buttons in one card (2026-12-11). */}
        <fieldset className={`${styles.section} ${styles.registrationCard}`}>
          <legend className="visually-hidden">Реєстрація</legend>
          <div className={styles.registrationTop}>
            {/* The line stays in the manual mode too, so the switch doesn't jump (2026-12-12). */}
            {manual ? (
              <p className={styles.preview}>
                Заяву буде зареєстровано за вказаними датою й номером
              </p>
            ) : (
              <RegistrationPreview next={next} />
            )}
            {canRegisterManually && (
              // For applications registered earlier but not yet in the electronic registry.
              // A switch, not a button (2026-12-12): it is a setting of the form, not its data.
              <label className={styles.switch}>
                <input
                  type="checkbox"
                  role="switch"
                  checked={manual}
                  onChange={(event) => setValue('manual', event.target.checked)}
                />
                <span aria-hidden className={styles.switchTrack} />
                Ручне встановлення дати
              </label>
            )}
            {manual && (
              <>
                <div className={styles.grid}>
                  <TextField
                    label="Дата реєстрації"
                    type="date"
                    aria-required
                    max={today}
                    error={errors.regDate?.message ?? dayOff(watch('regDate'))}
                    {...register('regDate')}
                  />
                  <TextField
                    label="Порядковий номер"
                    inputMode="numeric"
                    autoComplete="off"
                    aria-required
                    placeholder={recommendedNumber}
                    title="Лише цифри; «т» і рік додаються автоматично"
                    error={errors.regSeq?.message}
                    {...register('regSeq')}
                  />
                </div>
                <ManualNumberStatus
                  regDate={watch('regDate')}
                  regSeq={watch('regSeq')}
                  department={department}
                />
              </>
            )}
          </div>
          <div className={styles.registration}>
            <CommentField />
            {scan && <div className={styles.registrationScan}>{scan}</div>}
          </div>
          <div className={styles.actions}>
            {/* Leaving on purpose drops what was typed: the draft is for an unexpected reload. */}
            <LinkButton className={styles.secondary} to="/" onClick={draft.clear}>
              Скасувати
            </LinkButton>
            <Button
              type="submit"
              variant="primary"
              className={styles.submit}
              loading={isSubmitting}
            >
              Внести заяву
            </Button>
          </div>
        </fieldset>
      </form>
    </FormProvider>
  );
}
