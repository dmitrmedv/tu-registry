import { zodResolver } from '@hookform/resolvers/zod';
import {
  kyivCalendarDate,
  type TechnicalConditionsDto,
  type TuPaymentDto,
  type TuPaymentScanKind,
} from '@tu-registry/shared';
import { type FocusEvent, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { ScanPanel, useScanChange } from '@/features/applications';
import { documentStyles } from '@/features/documents';
import { notifyError } from '@/shared/lib/notify';
import { downloadFile, openPdf } from '@/shared/lib/pdf';
import { Button, Dialog, TextField } from '@/shared/ui';
import { tuPaymentApi } from './api';
import { SCAN_FIELDS } from './scanFields';
import {
  useNextContractNumber,
  useRemoveTuPaymentScan,
  useSaveTuPayment,
  useUploadTuPaymentScan,
} from './queries';
import {
  formatAmountInput,
  type FormData,
  formDefaults,
  type FormInput,
  formSchema,
  showServerError,
  tidyAmount,
  toInput,
} from './tuPaymentForm';
import styles from './TuPaymentDialog.module.scss';
import { useDayOff } from '@/features/calendar';

const FORM_ID = 'tu-payment-form';

const STEP_FIELDS: Record<TuPaymentStep, (keyof FormInput)[]> = {
  invoice: ['invoiceNumber', 'invoiceDate', 'amount', 'contractNumber', 'contractDate'],
  payment: ['paidAmount', 'paidDate'],
  act: ['actTransferMonth'],
};

/**
 * What the dialog changes (decision 90): the invoice with the contract for the payment (✏️ in
 * the frame); the payment with its receipt; the act with the month it went to accounting.
 */
export type TuPaymentStep = 'invoice' | 'payment' | 'act';

type Props = {
  applicationId: string;
  tu: TechnicalConditionsDto;
  step: TuPaymentStep;
  onClose: () => void;
  onSaved: (payment: TuPaymentDto) => void;
};

/**
 * «Оплата за технічні умови»: the invoice, then the payment with its receipt, then the act and
 * the month it went to accounting — each step its own dialog (decision 90, 2026-12-11; one form
 * before), all saving the whole payment: the steps not shown keep their values. Scans change
 * only on «Зберегти», after the fields; if a scan fails, the fields are already saved and the
 * dialog stays open.
 */
export function TuPaymentDialog({ applicationId, tu, step, onClose, onSaved }: Props) {
  const [payment, setPayment] = useState(tu.payment);
  const save = useSaveTuPayment(applicationId, tu.id);
  const upload = useUploadTuPaymentScan(applicationId, tu.id);
  const removeScan = useRemoveTuPaymentScan(applicationId, tu.id);
  const scanChange = (kind: TuPaymentScanKind) => ({
    upload: (file: File, onProgress?: (percent: number) => void) =>
      upload.mutateAsync({ kind, file, onProgress }),
    remove: () => removeScan.mutateAsync(kind),
  });
  const invoice = useScanChange(scanChange('invoice'));
  const receipt = useScanChange(scanChange('receipt'));
  const act = useScanChange(scanChange('act'));
  const contract = useScanChange(scanChange('contract'));
  const contractDocument = useScanChange(scanChange('contractDocument'));
  // Offered as soon as the dialog opens (2026-11-20); kept only with the contract's date.
  const offered = useNextContractNumber(applicationId, tu.id, !tu.payment?.contractNumber);
  const dayOff = useDayOff();
  const {
    register,
    watch,
    handleSubmit,
    setValue,
    getValues,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(formSchema),
    // The sum is the price of the conditions by the price protocol (2026-12-21), never typed.
    defaultValues: {
      ...formDefaults(tu.payment),
      ...(tu.price && { amount: formatAmountInput(tu.price.amount) }),
    },
  });
  const offeredNumber = offered.data;
  useEffect(() => {
    // Into the empty field only: what the user typed meanwhile stays.
    if (offeredNumber && !getValues('contractNumber')) {
      setValue('contractNumber', String(offeredNumber));
    }
  }, [offeredNumber, getValues, setValue]);

  // A step's dialog shows its own fields only: a refusal of another step's (an act left without
  // its payment date) comes as a notification instead.
  const onInvalid = (invalid: typeof errors) => {
    const hidden = (Object.keys(invalid) as (keyof FormInput)[]).find(
      (field) => !STEP_FIELDS[step].includes(field),
    );
    if (hidden) notifyError(invalid[hidden]?.message ?? 'Перевірте дані оплати');
  };

  const onSubmit = handleSubmit(async (values) => {
    let saved: TechnicalConditionsDto;
    try {
      saved = await save.mutateAsync(toInput(values, payment));
    } catch (error) {
      return showServerError(error, setError);
    }
    // From here on the dialog changes this payment, whatever happens to the scans.
    setPayment(saved.payment);
    try {
      await contractDocument.apply();
      await invoice.apply();
      await receipt.apply();
      await contract.apply();
      await act.apply();
    } catch {
      return; // The reason is in a notification.
    }
    onSaved(saved.payment!);
  }, onInvalid);

  const files = { invoice, receipt, act, contract, contractDocument };
  const zone = (kind: TuPaymentScanKind, title: string) => {
    const field = SCAN_FIELDS[kind];
    const name = payment?.[field]?.name ?? '';
    return (
      <ScanPanel
        title={title}
        fileType={kind === 'contractDocument' ? 'docx' : 'pdf'}
        scan={payment?.[field] ?? null}
        scanChange={files[kind]}
        onView={() =>
          kind === 'contractDocument'
            ? downloadFile(() => tuPaymentApi.scanFile(applicationId, tu.id, kind), name)
            : openPdf(() => tuPaymentApi.scanFile(applicationId, tu.id, kind), name)
        }
        disabled={isSubmitting}
      />
    );
  };
  const today = kyivCalendarDate();
  /** A sum in hryvnias, tidied to «2 750,00» once the field is left. */
  const amountField = (name: 'amount' | 'paidAmount', label: string) => (
    <TextField
      label={label}
      readOnly={name === 'amount' && !!tu.price}
      hint={
        name === 'amount' && tu.price
          ? `За протоколом цін, п. ${tu.price.code}: змінюється кнопкою «Вартість ТУ»`
          : undefined
      }
      amount
      inputMode="decimal"
      autoComplete="off"
      placeholder="1 234,56"
      error={errors[name]?.message}
      {...register(name, {
        onBlur: (event: FocusEvent<HTMLInputElement>) =>
          setValue(name, tidyAmount(event.target.value)),
      })}
    />
  );

  return (
    <Dialog
      busy={isSubmitting}
      open
      size={step === 'invoice' ? 'xl' : undefined}
      title={
        step === 'payment'
          ? `Оплата за рахунком № ${payment?.invoiceNumber}`
          : step === 'act'
            ? `Акт до рахунку № ${payment?.invoiceNumber}`
            : payment
              ? `Рахунок № ${payment.invoiceNumber}`
              : 'Інформація про рахунок'
      }
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          Зберегти
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={documentStyles.formContents}>
        {/*
          The mock-ups of 2026-11-19 and 2026-11-20: each step's fields on the left, its files
          beside them — the invoice and the contract's Word document, the receipt and the signed
          contract, the act.
        */}
        {step === 'invoice' && (
          <div className={styles.layout}>
            <div className={styles.row}>
              <div className={styles.fields}>
                <div className={styles.pair}>
                  <TextField
                    label="№ рахунку"
                    autoComplete="off"
                    // Empty in a new payment: the registry numbers it; a bill it made keeps its
                    // number and date (2026-12-20).
                    readOnly={!!payment?.issue}
                    hint={
                      payment?.issue
                        ? 'Рахунок сформовано: № і дату не змінюють'
                        : payment
                          ? undefined
                          : 'Порожнім — № видасть реєстр'
                    }
                    error={errors.invoiceNumber?.message}
                    {...register('invoiceNumber')}
                  />
                  {amountField('amount', 'Сума, грн')}
                </div>
                <TextField
                  label="Дата рахунку"
                  type="date"
                  max={today}
                  readOnly={!!payment?.issue}
                  error={errors.invoiceDate?.message ?? dayOff(watch('invoiceDate'))}
                  {...register('invoiceDate')}
                />
                <div className={styles.pair}>
                  <TextField
                    label="№ договору"
                    inputMode="numeric"
                    autoComplete="off"
                    hint="Зберігається лише з датою договору"
                    error={errors.contractNumber?.message}
                    {...register('contractNumber')}
                  />
                  <TextField
                    label="Дата договору"
                    type="date"
                    max={today}
                    error={errors.contractDate?.message ?? dayOff(watch('contractDate'))}
                    {...register('contractDate')}
                  />
                </div>
              </div>
              {zone('invoice', 'Скан рахунку')}
              {zone('contractDocument', 'Договір (DOCX)')}
            </div>
            <div className={styles.row}>
              <div className={styles.fields} />
              {zone('contract', 'Скан договору')}
            </div>
          </div>
        )}
        {step === 'payment' && (
          <>
            {amountField('paidAmount', 'Фактична оплата, грн')}
            <TextField
              label="Дата оплати"
              type="date"
              min={payment?.invoiceDate}
              max={today}
              error={errors.paidDate?.message ?? dayOff(watch('paidDate'))}
              {...register('paidDate')}
            />
            {zone('receipt', 'Скан квитанції')}
          </>
        )}
        {step === 'act' && (
          <>
            <TextField
              label="Місяць здачі акта"
              type="month"
              error={errors.actTransferMonth?.message}
              {...register('actTransferMonth')}
            />
            {zone('act', 'Скан акта')}
          </>
        )}
      </form>
    </Dialog>
  );
}
