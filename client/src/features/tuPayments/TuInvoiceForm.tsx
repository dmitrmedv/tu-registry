import { zodResolver } from '@hookform/resolvers/zod';
import {
  formatHryvnias,
  kyivCalendarDate,
  type TechnicalConditionsDto,
  type TuPaymentDto,
  type TuPaymentScanKind,
} from '@tu-registry/shared';
import { type FocusEvent, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { ScanPanel, useScanChange } from '@/features/applications';
import { useDayOff } from '@/features/calendar';
import { toApiError } from '@/shared/api/apiError';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import { downloadFile, openPdf } from '@/shared/lib/pdf';
import { Button, IconButton, LinkButton, TextAreaField, TextField } from '@/shared/ui';
import { tuPaymentApi } from './api';
import {
  useIssueTuPayment,
  useNextContractNumber,
  useRemoveTuPaymentScan,
  useSaveTuPayment,
  useUploadTuPaymentScan,
} from './queries';
import { SCAN_FIELDS } from './scanFields';
import styles from './TuInvoiceForm.module.scss';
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
import { TuPriceDialog } from './TuPriceDialog';

const FIELDS: (keyof FormInput)[] = [
  'invoiceNumber',
  'invoiceDate',
  'amount',
  'payer',
  'contractNumber',
  'contractDate',
];

type Props = {
  applicationId: string;
  tu: TechnicalConditionsDto;
  /** An admin's: the price is chosen anew by the protocol, until paid. */
  changesPrice: boolean;
  cancelTo: string;
  /** `formed` — the bill was made of it too. */
  onDone: (payment: TuPaymentDto, formed: boolean) => void;
};

/**
 * The invoice for the technical conditions on a page of its own (Figma 301:839, 2026-12-23): on
 * the left its number and date, the sum by the price protocol, which an admin changes in the
 * price's dialog, and the payer — the customer unless a third party pays; on the right the contract
 * for the payment with its scan, when one is made.
 *
 * «Сформувати рахунок» saves it all, makes the bill and opens it. A bill made keeps its number and
 * date; the rest may still change, then it is made again.
 */
export function TuInvoiceForm({ applicationId, tu, changesPrice, cancelTo, onDone }: Props) {
  // As saved last: after a new price, a failed file or bill the page goes on from here.
  const [current, setCurrent] = useState(tu);
  const [choosesPrice, setChoosesPrice] = useState(false);
  const payment = current.payment;
  const price = current.price;
  const formed = !!payment?.issue;
  // By the price the registry makes the bill at once, again too once it says other; without a
  // protocol the invoice is typed.
  const makesBill = !!price && (!formed || (payment.issueOutdated && !payment.paidDate));

  const save = useSaveTuPayment(applicationId, tu.id);
  const issue = useIssueTuPayment(applicationId, tu.id);
  const upload = useUploadTuPaymentScan(applicationId, tu.id);
  const removeScan = useRemoveTuPaymentScan(applicationId, tu.id);
  const scanChange = (kind: TuPaymentScanKind) => ({
    upload: (file: File, onProgress?: (percent: number) => void) =>
      upload.mutateAsync({ kind, file, onProgress }),
    remove: () => removeScan.mutateAsync(kind),
  });
  const invoice = useScanChange(scanChange('invoice'));
  const contract = useScanChange(scanChange('contract'));
  const contractDocument = useScanChange(scanChange('contractDocument'));
  const files = { invoice, contract, contractDocument };
  const filesChanged = Object.values(files).some((file) => file.changed);
  // Offered as soon as the page opens (2026-11-20); kept only with the contract's date.
  const offered = useNextContractNumber(applicationId, tu.id, !tu.payment?.contractNumber);
  const dayOff = useDayOff();
  const {
    register,
    watch,
    handleSubmit,
    setValue,
    getValues,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      ...formDefaults(tu.payment),
      payer: tu.payment?.payer ?? tu.customer,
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

  /** The fields, then the files; null when refused (the reason is shown already). */
  const persist = async (values: FormData) => {
    let saved: TechnicalConditionsDto;
    try {
      saved = await save.mutateAsync(toInput(values, payment));
    } catch (error) {
      showServerError(error, setError);
      return null;
    }
    setCurrent(saved);
    try {
      await contractDocument.apply();
      await invoice.apply();
      await contract.apply();
    } catch {
      return null; // The reason is in a notification.
    }
    return saved.payment!;
  };

  const onSubmit = handleSubmit(
    async (values) => {
      if (!makesBill) {
        const saved = await persist(values);
        if (saved) onDone(saved, false);
        return;
      }
      let refused = false;
      let made: TuPaymentDto | null = null;
      try {
        // The tab opens at the click, the PDF follows.
        await openPdf(
          async () => {
            if (!(await persist(values))) {
              refused = true;
              throw new Error('Рахунок не збережено');
            }
            made = (await issue.mutateAsync()).payment;
            if (!made?.issue) throw new Error('Рахунок не сформовано');
            return (await import('@/features/bills/billPdf')).billPdf(made.issue);
          },
          `Рахунок ${values.invoiceNumber ?? `ТУ ${tu.tuNumber ?? ''}`}.pdf`,
        );
      } catch (error) {
        if (!refused) notifyError(toApiError(error).message);
      }
      if (made) onDone(made, true);
    },
    (invalid) => {
      // A refusal of a field not on this page (the act without its payment) as a notification.
      const hidden = (Object.keys(invalid) as (keyof FormInput)[]).find(
        (field) => !FIELDS.includes(field),
      );
      if (hidden) notifyError(invalid[hidden]?.message ?? 'Перевірте дані рахунку');
    },
  );

  const zone = (kind: keyof typeof files, title: string) => {
    const scan = payment?.[SCAN_FIELDS[kind]] ?? null;
    const load = () => tuPaymentApi.scanFile(applicationId, tu.id, kind);
    const name = scan?.name ?? '';
    return (
      <ScanPanel
        title={title}
        fileType={kind === 'contractDocument' ? 'docx' : 'pdf'}
        scan={scan}
        scanChange={files[kind]}
        onView={() =>
          kind === 'contractDocument' ? downloadFile(load, name) : openPdf(load, name)
        }
        disabled={isSubmitting}
      />
    );
  };
  const today = kyivCalendarDate();

  return (
    <>
      <form noValidate onSubmit={onSubmit}>
        <section aria-label="Рахунок за ТУ" className={styles.sheet}>
          <div className={styles.part}>
            <div className={styles.pair}>
              <TextField
                label="№ рахунку"
                autoComplete="off"
                // The registry numbers one left empty; a bill made keeps its number and date.
                readOnly={formed}
                error={errors.invoiceNumber?.message}
                {...register('invoiceNumber')}
              />
              <TextField
                label="Дата рахунку"
                type="date"
                max={today}
                readOnly={formed}
                error={errors.invoiceDate?.message ?? dayOff(watch('invoiceDate'))}
                {...register('invoiceDate')}
              />
            </div>
            {(formed || !payment) && (
              <p className={styles.note}>
                {formed
                  ? 'Рахунок сформовано: щоб змінити № чи дату, видаліть його й сформуйте заново.'
                  : 'Порожній № видасть реєстр.'}
              </p>
            )}
            <div className={styles.sum}>
              <TextField
                label="Сума, грн"
                amount
                inputMode="decimal"
                autoComplete="off"
                placeholder={price ? undefined : '1 234,56'}
                readOnly={!!price}
                error={errors.amount?.message}
                {...register('amount', {
                  onBlur: (event: FocusEvent<HTMLInputElement>) =>
                    setValue('amount', tidyAmount(event.target.value)),
                })}
              />
              {changesPrice && (
                <IconButton
                  icon="pencil"
                  label="Змінити суму за протоколом цін"
                  disabled={isSubmitting}
                  onClick={() => setChoosesPrice(true)}
                />
              )}
            </div>
            {price && (
              <div className={styles.basis}>
                <p>
                  Згідно з протоколом цін №{price.protocolNumber} п. {price.code}
                </p>
                <p>{price.name}</p>
              </div>
            )}
            <TextAreaField
              label="Платник"
              rows={1}
              autoGrow
              // Left empty, the customer pays.
              placeholder={current.customer}
              error={errors.payer?.message}
              {...register('payer')}
            />
          </div>
          <div className={styles.part}>
            <div className={styles.pair}>
              <TextField
                label="№ договору"
                inputMode="numeric"
                autoComplete="off"
                error={errors.contractNumber?.message}
                {...register('contractNumber')}
              />
              <TextField
                label="Дата договору"
                type="date"
                max={today}
                hint="Без дати договір не зберігається"
                error={errors.contractDate?.message ?? dayOff(watch('contractDate'))}
                {...register('contractDate')}
              />
            </div>
            {zone('contract', 'Скан договору')}
            {/* An invoice typed by hand has its own files; by the price — only those kept already. */}
            {(!price || payment?.contractDocument) && zone('contractDocument', 'Договір (DOCX)')}
            {(!price || payment?.invoiceScan) && zone('invoice', 'Скан рахунку')}
            <div className={styles.actions}>
              <LinkButton to={cancelTo}>Скасувати</LinkButton>
              <Button
                type="submit"
                variant="primary"
                loading={isSubmitting}
                disabled={!!payment && !makesBill && !isDirty && !filesChanged}
              >
                {makesBill ? 'Сформувати рахунок' : 'Зберегти'}
              </Button>
            </div>
          </div>
        </section>
      </form>
      {choosesPrice && (
        <TuPriceDialog
          applicationId={applicationId}
          tu={current}
          onClose={() => setChoosesPrice(false)}
          onSaved={(saved) => {
            setChoosesPrice(false);
            setCurrent(saved);
            setValue('amount', formatAmountInput(saved.price!.amount), { shouldValidate: true });
            notifySuccess(
              `Вартість ТУ: п. ${saved.price!.code}, ${formatHryvnias(saved.price!.amount)}`,
            );
          }}
        />
      )}
    </>
  );
}
