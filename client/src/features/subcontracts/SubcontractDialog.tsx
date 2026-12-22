import { zodResolver } from '@hookform/resolvers/zod';
import {
  type ApplicationDto,
  kyivCalendarDate,
  type SubcontractDraftDto,
  type SubcontractDto,
  type SubcontractFileKind,
  type SignerDto,
  subcontractDueDate,
} from '@tu-registry/shared';
import { type ChangeEvent, type FocusEvent, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { ScanPanel, useScanChange } from '@/features/applications';
import { useDayOff } from '@/features/calendar';
import { documentStyles } from '@/features/documents';
import { defaultSignerOf, useSigners } from '@/features/signers';
import { useSubcontractors } from '@/features/subcontractors';
import { useTechnicalConditions } from '@/features/technicalConditions';
import { formatAmountInput, formatCalendarDate, tidyAmount } from '@/shared/lib/format';
import { notifySuccess } from '@/shared/lib/notify';
import { downloadFile, openPdf } from '@/shared/lib/pdf';
import { Button, Dialog, LoadFailed, SelectField, Spinner, TextField } from '@/shared/ui';
import { type AgreementChoice, choiceLabel, useAgreementSources } from './agreementChoices';
import { subcontractsApi } from './api';
import {
  useCreateSubcontract,
  useRemoveSubcontractFile,
  useSubcontractDraft,
  useSubcontracts,
  useUpdateSubcontract,
  useUploadSubcontractFile,
} from './queries';
import {
  type FormData,
  formDefaults,
  type FormInput,
  formSchema,
  isChanged,
  showServerError,
} from './subcontractForm';
import styles from './SubcontractDialog.module.scss';

const FORM_ID = 'subcontract-form';

type Props = {
  app: ApplicationDto;
  /** The subcontract to change; a new one when absent. */
  subcontract?: SubcontractDto;
  onClose: () => void;
  onSaved: (saved: SubcontractDto) => void;
};

/**
 * «Договір субпідряду» (2026-12-01): its number (the department's next by default, or typed),
 * date (today by default), sum, days for the works and the subcontractor from the register; the
 * term of the works follows. Its files — the signed scan, the estimate (.imd) and the estimate's
 * scan — change only on «Зберегти», after the fields.
 */
export function SubcontractDialog(props: Props) {
  const draft = useSubcontractDraft(props.app.id, !props.subcontract);
  // The agreements it is made to (2026-12-13), and the subcontracts that took some already.
  const sources = useAgreementSources(props.app.id);
  const list = useSubcontracts(props.app.id);
  const tus = useTechnicalConditions(props.app.id);
  const subcontractors = useSubcontractors();
  // The department's signers (2026-12-01): a new subcontract starts with the default one.
  const signers = useSigners({ department: props.app.department, document: 'SUBCONTRACT' });
  const title = props.subcontract
    ? `Договір субпідряду № ${props.subcontract.contractNumber}`
    : 'Новий договір субпідряду';
  const failed =
    (!props.subcontract && draft.isError && draft) ||
    (subcontractors.isError && subcontractors) ||
    sources.failed ||
    (list.isError && list) ||
    (tus.isError && tus);
  if (
    (!props.subcontract && draft.isPending) ||
    signers.isPending ||
    subcontractors.isPending ||
    sources.isPending ||
    list.isPending ||
    tus.isPending ||
    failed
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
  const current = props.subcontract?.subcontractorId;
  const options = [
    { value: '', label: 'Оберіть субпідрядника' },
    ...subcontractors.data
      .filter((row) => row.isActive || row.id === current)
      .map((row) => ({
        value: row.id,
        label: row.isActive ? row.name : `${row.name} (неактивний)`,
      })),
  ];
  // A standard connection has no additional agreements: no choice, the sum typed.
  const standard = props.subcontract
    ? props.subcontract.connectionType === 'STANDARD'
    : tus.data.find((row) => !row.cancellation)?.connectionType === 'STANDARD';
  return (
    <SubcontractForm
      {...props}
      title={title}
      agreements={standard ? null : sources.choices(list.data, props.subcontract?.id)}
      draft={draft.data}
      options={options}
      signers={signers.data ?? []}
    />
  );
}

function SubcontractForm({
  app,
  subcontract: initial,
  title,
  draft,
  options,
  signers,
  agreements,
  onClose,
  onSaved,
}: Props & {
  title: string;
  /** The agreements to choose from; null for a standard connection (2026-12-13). */
  agreements: AgreementChoice[] | null;
  draft?: SubcontractDraftDto;
  options: { value: string; label: string }[];
  signers: SignerDto[];
}) {
  const [subcontract, setSubcontract] = useState(initial);
  // The files go to the subcontract just saved: its id is known only after the fields are.
  const idRef = useRef(initial?.id);
  const create = useCreateSubcontract(app.id);
  const update = useUpdateSubcontract(app.id);
  const uploadFile = useUploadSubcontractFile(app.id);
  const removeFile = useRemoveSubcontractFile(app.id);
  const fileChange = (kind: SubcontractFileKind) => ({
    upload: (file: File, onProgress?: (percent: number) => void) =>
      uploadFile.mutateAsync({ id: idRef.current!, kind, file, onProgress }),
    remove: () => removeFile.mutateAsync({ id: idRef.current!, kind }),
  });
  const scan = useScanChange(fileChange('scan'));
  const estimate = useScanChange(fileChange('estimate'));
  const estimateScan = useScanChange(fileChange('estimateScan'));
  const dayOff = useDayOff();
  const departmentSigner = initial ? undefined : defaultSignerOf(signers, 'SUBCONTRACT');
  const signerOptions = signerOptionsOf(signers, initial);
  const {
    register,
    watch,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: formDefaults(
      initial,
      draft,
      departmentSigner?.id,
      initial ? undefined : agreements?.find((choice) => !choice.takenBy),
    ),
  });

  const save = async (values: FormData) => {
    if (!subcontract) return create.mutateAsync(values);
    return isChanged(subcontract, values)
      ? update.mutateAsync({
          id: subcontract.id,
          input: { ...values, version: subcontract.version },
        })
      : subcontract;
  };

  const onSubmit = handleSubmit(async (values) => {
    let saved: SubcontractDto;
    try {
      saved = await save(values);
    } catch (error) {
      return showServerError(error, setError);
    }
    // From here on the dialog changes this subcontract, whatever happens to the files.
    idRef.current = saved.id;
    setSubcontract(saved);
    try {
      await scan.apply();
      await estimate.apply();
      await estimateScan.apply();
    } catch {
      // The subcontract stands, a file does not: the reason is in a notification already.
      if (!subcontract) notifySuccess(`Договір субпідряду № ${saved.contractNumber} збережено`);
      return;
    }
    onSaved(saved);
  });

  const viewFile = (kind: SubcontractFileKind) => () => {
    const load = () => subcontractsApi.file(app.id, subcontract!.id, kind);
    const stored = subcontract?.[kind];
    return kind === 'estimate'
      ? downloadFile(load, stored?.name ?? 'кошторис.imd')
      : openPdf(load, stored?.name ?? 'договір.pdf');
  };

  // The term of the works as typed: the contract's date + the days, in calendar days.
  const contractDate = watch('contractDate');
  const workDays = Number(watch('workDays'));
  const dueDate =
    /^\d{4}-\d{2}-\d{2}$/.test(contractDate ?? '') && Number.isInteger(workDays) && workDays > 0
      ? formatCalendarDate(subcontractDueDate(contractDate!, workDays))
      : '—';

  return (
    <Dialog
      busy={isSubmitting}
      open
      size="xl"
      title={subcontract ? `Договір субпідряду № ${subcontract.contractNumber}` : title}
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          {subcontract ? 'Зберегти' : 'Додати'}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={documentStyles.formContents}>
        <div className={styles.row}>
          <div className={styles.fields}>
            {agreements && (
              <SelectField
                label="До додаткової угоди"
                hint="Сума договору — сума по кошторису (субпідряд) черги цієї угоди; можна змінити"
                error={errors.invoiceId?.message}
                options={[
                  { value: '', label: 'Оберіть додаткову угоду', disabled: true },
                  ...agreements.map((choice) => ({
                    value: choice.invoiceId,
                    label: choiceLabel(choice),
                    disabled: !!choice.takenBy,
                  })),
                ]}
                {...register('invoiceId', {
                  // The chosen agreement's sum, when its estimate has one.
                  onChange: (event: ChangeEvent<HTMLSelectElement>) => {
                    const sum = agreements.find(
                      (choice) => choice.invoiceId === event.target.value,
                    )?.subcontractAmount;
                    if (sum !== null && sum !== undefined) {
                      setValue('amount', formatAmountInput(sum));
                    }
                  },
                })}
              />
            )}
            <TextField
              label="№ договору"
              autoComplete="off"
              hint={subcontract ? undefined : 'Наступний номер управління; можна змінити'}
              error={errors.contractNumber?.message}
              {...register('contractNumber')}
            />
            <TextField
              label="Дата договору"
              type="date"
              max={kyivCalendarDate()}
              error={errors.contractDate?.message ?? dayOff(contractDate)}
              {...register('contractDate')}
            />
            <TextField
              label="Сума договору, грн"
              amount
              inputMode="decimal"
              autoComplete="off"
              placeholder="1 234,56"
              error={errors.amount?.message}
              {...register('amount', {
                onBlur: (event: FocusEvent<HTMLInputElement>) =>
                  setValue('amount', tidyAmount(event.target.value)),
              })}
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
            <SelectField
              label="Субпідрядник"
              options={options}
              error={errors.subcontractorId?.message}
              {...register('subcontractorId')}
            />
            {/* The general contractor's signer (2026-12-02): from the register; a choice only
                when there is one to make. The subcontract keeps a copy of their fields. */}
            {signerOptions.length > 1 && (
              <SelectField
                label="Підписант Генпідрядника"
                options={signerOptions}
                error={errors.signerId?.message}
                {...register('signerId')}
              />
            )}
            {!subcontract && !departmentSigner && (
              <p className={documentStyles.muted}>
                Для управління не задано підписанта договорів субпідряду за замовчуванням: його
                задають на сторінці «Підписанти».
              </p>
            )}
          </div>
          <div className={styles.files}>
            <ScanPanel
              title="Скан договору"
              scan={subcontract?.scan ?? null}
              scanChange={scan}
              onView={viewFile('scan')}
              disabled={isSubmitting}
            />
            <ScanPanel
              title="Кошторис (IMD)"
              fileType="imd"
              scan={subcontract?.estimate ?? null}
              scanChange={estimate}
              onView={viewFile('estimate')}
              disabled={isSubmitting}
            />
            <ScanPanel
              title="Скан кошторису"
              scan={subcontract?.estimateScan ?? null}
              scanChange={estimateScan}
              onView={viewFile('estimateScan')}
              disabled={isSubmitting}
            />
          </div>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * The signers to choose from: the department's active ones, the subcontract's own (inactive by
 * now) too; a subcontract made before the register keeps its copy until another is chosen.
 */
function signerOptionsOf(signers: SignerDto[], subcontract?: SubcontractDto) {
  const label = (row: SignerDto) => row.name ?? row.person ?? '';
  const options = signers
    .filter((row) => row.isActive || row.id === subcontract?.signerId)
    .map((row) => ({
      value: row.id,
      label: row.isActive ? label(row) : `${label(row)} (неактивний)`,
    }));
  if (subcontract && !subcontract.signerId) {
    const name = subcontract.signer.name ?? subcontract.signer.person ?? 'не вказано';
    return [{ value: '', label: `${name} (як у договорі)` }, ...options];
  }
  if (
    !subcontract &&
    !signers.some((row) => row.isActive && row.defaultFor.includes('SUBCONTRACT'))
  ) {
    return [{ value: '', label: 'Оберіть підписанта' }, ...options];
  }
  return options;
}
