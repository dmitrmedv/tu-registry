import { zodResolver } from '@hookform/resolvers/zod';
import {
  kyivCalendarDate,
  type TechnicalConditionsDto,
  type TuPaymentDto,
  type TuPaymentScanKind,
} from '@tu-registry/shared';
import { type FocusEvent, useState } from 'react';
import { useForm } from 'react-hook-form';
import { ScanPanel, useScanChange } from '@/features/applications';
import { documentStyles } from '@/features/documents';
import { notifyError } from '@/shared/lib/notify';
import { openPdf } from '@/shared/lib/pdf';
import { Button, Dialog, TextField } from '@/shared/ui';
import { tuPaymentApi } from './api';
import { SCAN_FIELDS } from './scanFields';
import { useRemoveTuPaymentScan, useSaveTuPayment, useUploadTuPaymentScan } from './queries';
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

const FORM_ID = 'tu-payment-form';

const STEP_FIELDS: Record<TuPaymentStep, (keyof FormInput)[]> = {
  payment: ['paidAmount', 'paidDate'],
  act: ['actTransferMonth'],
};

/**
 * What the dialog changes (decision 90): the payment with its receipt; the act with the month it
 * went to accounting. The invoice with its contract has a page of its own (`TuInvoiceForm`).
 */
export type TuPaymentStep = 'payment' | 'act';

type Props = {
  applicationId: string;
  tu: TechnicalConditionsDto;
  step: TuPaymentStep;
  onClose: () => void;
  onSaved: (payment: TuPaymentDto) => void;
};

/**
 * «Оплата за технічні умови»: the payment with its receipt, then the act and the month it went to
 * accounting — each step its own dialog (decision 90, 2026-12-11), both saving the whole payment:
 * what is not shown keeps its values. Scans change only on «Зберегти», after the fields; if a
 * scan fails, the fields are already saved and the dialog stays open.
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
  const receipt = useScanChange(scanChange('receipt'));
  const act = useScanChange(scanChange('act'));
  const {
    register,
    handleSubmit,
    setValue,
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
      await receipt.apply();
      await act.apply();
    } catch {
      return; // The reason is in a notification.
    }
    onSaved(saved.payment!);
  }, onInvalid);

  const files = { receipt, act };
  const zone = (kind: keyof typeof files, title: string) => {
    const field = SCAN_FIELDS[kind];
    const name = payment?.[field]?.name ?? '';
    return (
      <ScanPanel
        title={title}
        scan={payment?.[field] ?? null}
        scanChange={files[kind]}
        onView={() => openPdf(() => tuPaymentApi.scanFile(applicationId, tu.id, kind), name)}
        disabled={isSubmitting}
      />
    );
  };
  const today = kyivCalendarDate();
  return (
    <Dialog
      busy={isSubmitting}
      open
      title={
        step === 'payment'
          ? `Оплата за рахунком № ${payment?.invoiceNumber}`
          : `Акт до рахунку № ${payment?.invoiceNumber}`
      }
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
          Зберегти
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} noValidate className={documentStyles.formContents}>
        {step === 'payment' && (
          <>
            <TextField
              label="Фактична оплата, грн"
              amount
              inputMode="decimal"
              autoComplete="off"
              placeholder="1 234,56"
              error={errors.paidAmount?.message}
              // Tidied to «2 750,00» once the field is left.
              {...register('paidAmount', {
                onBlur: (event: FocusEvent<HTMLInputElement>) =>
                  setValue('paidAmount', tidyAmount(event.target.value)),
              })}
            />
            <TextField
              label="Дата оплати"
              type="date"
              min={payment?.invoiceDate}
              max={today}
              // Any day: the customer may pay on a day off (2026-12-22).
              error={errors.paidDate?.message}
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
