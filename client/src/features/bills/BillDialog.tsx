import {
  amountField,
  type ApplicationDto,
  type BillDto,
  type BillLineDto,
  billLineName,
  billTotals,
  BILL_PAYMENTS_MAX,
  BILL_VAT_PERCENT,
  type ContractDto,
  formatHryvnias,
  type InvoiceDto,
  kyivCalendarDate,
} from '@tu-registry/shared';
import clsx from 'clsx';
import type { ChangeEvent, FocusEvent } from 'react';
import {
  type Control,
  type FieldErrors,
  type UseFormRegister,
  type UseFormSetValue,
  useFieldArray,
  useForm,
  useWatch,
} from 'react-hook-form';
import { useDayOff } from '@/features/calendar';
import { useContracts } from '@/features/contracts/queries';
import { documentStyles } from '@/features/documents';
import { useInvoices } from '@/features/invoices';
import { toApiError } from '@/shared/api/apiError';
import { tidyAmount } from '@/shared/lib/format';
import { notifyError } from '@/shared/lib/notify';
import { Button, Dialog, Icon, IconButton, SelectField, Spinner, TextField } from '@/shared/ui';
import type { BillScanTarget } from './api';
import {
  agreementLabel,
  billResolver,
  billTitle,
  choices,
  contractLabel,
  defaultContractId,
  defaultInvoiceId,
  emptyPayment,
  type FileChange,
  type FormData,
  formDefaults,
  type FormInput,
  formLines,
  isStandard,
  lineSumsOf,
  showServerError,
} from './billForm';
import styles from './BillDialog.module.scss';
import { PendingScan } from './LineScan';
import {
  useBills,
  useCreateBill,
  useRemoveBillScan,
  useUpdateBill,
  useUploadBillScan,
} from './queries';

const FORM_ID = 'bill-form';

/** Opening a line's payments with none yet: one empty to fill in. */
function withFirstPayment(values: FormInput, key: string | undefined): FormInput {
  if (!key) return values;
  return {
    ...values,
    lines: values.lines.map((line) =>
      line.key === key && line.payments.length === 0
        ? { ...line, payments: [emptyPayment()] }
        : line,
    ),
  };
}

type Props = {
  app: ApplicationDto;
  /** The bill to change; a new one when absent. */
  bill?: BillDto;
  /**
   * The payments of this line only (decision 90, 2026-12-11): a later event, from its row in
   * the table. Without it the dialog is the bill's own data — its sources and the lines' bills —
   * with no payments.
   */
  paymentsOf?: string;
  onClose: () => void;
  onSaved: (saved: BillDto) => void;
};

/** Loads the calculations, contracts and bills the form chooses from. */
export function BillDialog(props: Props) {
  const invoices = useInvoices(props.app.id);
  const contracts = useContracts(props.app.id);
  const bills = useBills(props.app.id);
  const title = props.paymentsOf
    ? `Оплата: ${billLineName(props.paymentsOf)}`
    : props.bill
      ? `Рахунок ${billTitle(props.bill)}`
      : 'Новий рахунок';
  if (invoices.isPending || contracts.isPending || bills.isPending) {
    return (
      <Dialog open title={title} onClose={props.onClose}>
        <Spinner label="Завантаження розрахунків і договорів…" />
      </Dialog>
    );
  }
  return (
    <BillForm
      {...props}
      title={title}
      invoices={invoices.data ?? []}
      contracts={contracts.data ?? []}
      bills={bills.data ?? []}
    />
  );
}

/**
 * «Рахунок» (agreed 2026-11-23): «Рахунок до додаткової угоди № … договору № …» — the latest
 * ones by default, either may be changed; then the calculation's lines with their sums, each
 * with its bill's number, date and scan, and its payments — a bill may be paid in parts
 * (2026-12-01): each with its sum, date and receipt, the receipt once the sum and date are in;
 * «Всього без ПДВ», the VAT and «Разом» under them. The scans are sent after the fields, a new
 * bill's too.
 */
function BillForm({
  app,
  bill,
  title,
  invoices,
  contracts,
  bills,
  paymentsOf,
  onClose,
  onSaved,
}: Props & {
  title: string;
  invoices: InvoiceDto[];
  contracts: ContractDto[];
  bills: BillDto[];
}) {
  const create = useCreateBill(app.id);
  const update = useUpdateBill(app.id);
  const upload = useUploadBillScan(app.id);
  const removeScan = useRemoveBillScan(app.id);
  const invoiceById = (id: string) => invoices.find((invoice) => invoice.id === id);
  const contractById = (id: string) => contracts.find((contract) => contract.id === id);
  const {
    control,
    register,
    handleSubmit,
    getValues,
    setValue,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormData>({
    resolver: billResolver,
    defaultValues: withFirstPayment(
      formDefaults(
        bill,
        invoiceById(
          bill?.invoiceId ??
            defaultInvoiceId(
              invoices,
              bills,
              isStandard(contractById(defaultContractId(contracts))),
            ),
        ),
        contractById(bill?.contractId ?? defaultContractId(contracts)),
      ),
      paymentsOf,
    ),
  });
  const { fields, replace } = useFieldArray({ control, name: 'lines' });
  // The schema reads «» as no agreement; the form holds it as text.
  const asId = (value: unknown) => (typeof value === 'string' ? value : '');
  const invoiceId = asId(watch('invoiceId'));
  const contract = contractById(watch('contractId'));
  // A standard contract's bill: its calculation's one sum the one line, no agreement to choose:
  // the standard calculation is taken (2026-12-01).
  const standard = isStandard(contract);
  const sums = new Map(lineSumsOf(invoiceById(invoiceId)).map((sum) => [sum.key, sum.amount]));
  const totals = billTotals([...sums.values()].map((amount) => ({ amount })));
  // The scans stored: the saved bill's line, while its own agreement is chosen.
  const stored = (key: string) =>
    bill && (invoiceId || null) === bill.invoiceId
      ? bill.lines.find((line) => line.key === key)
      : undefined;

  const invoiceOptions = choices(invoices, bill?.invoiceId ?? undefined).filter(
    (invoice) => invoice.standard === standard,
  );
  // One valid bill per calculation (2026-12-13): the others' are shown, not offered.
  const billedElsewhere = new Set(
    bills
      .filter((row) => !row.cancellation && row.id !== bill?.id && row.invoiceId)
      .map((row) => row.invoiceId),
  );
  const contractOptions = choices(contracts, bill?.contractId);
  const missing =
    contractOptions.length === 0
      ? 'Рахунок складається за договором: спершу внесіть договір.'
      : invoiceOptions.length === 0
        ? 'Рахунок складається за розрахунком: спершу внесіть розрахунок.'
        : null;

  /**
   * The scans chosen, after the fields: each payment as saved, in the order typed. A scan that
   * fails is named in a notification; the bill stands.
   */
  const applyScans = async (saved: BillDto, typed: FormInput['lines']) => {
    let latest = saved;
    for (const line of typed) {
      const savedLine = saved.lines.find((row) => row.key === line.key);
      const changes: [BillScanTarget, FileChange][] = [
        [{ key: line.key }, line.scan],
        ...line.payments.map((payment, at): [BillScanTarget, FileChange] => [
          { key: line.key, paymentId: savedLine?.payments[at]?.id },
          payment.receipt,
        ]),
      ];
      for (const [target, change] of changes) {
        if (change === 'keep' || ('paymentId' in target && !target.paymentId)) continue;
        try {
          latest =
            change instanceof File
              ? await upload.mutateAsync({ id: saved.id, target, file: change })
              : await removeScan.mutateAsync({ id: saved.id, target });
        } catch (error) {
          const action = change instanceof File ? 'завантажено' : 'видалено';
          notifyError(
            `Скан не ${action} (${billLineName(line.key)}): ${toApiError(error).message}`,
          );
        }
      }
    }
    return latest;
  };

  const onSubmit = handleSubmit(async (values) => {
    // With the files chosen: the resolver leaves them out of `values`.
    const typed = getValues('lines');
    let saved: BillDto;
    try {
      saved = bill
        ? await update.mutateAsync({ id: bill.id, input: { ...values, version: bill.version } })
        : await create.mutateAsync(values);
    } catch (error) {
      return showServerError(error, setError);
    }
    onSaved(await applyScans(saved, typed));
  });

  return (
    <Dialog
      busy={isSubmitting}
      open
      size={paymentsOf ? 'xl' : '2xl'}
      title={title}
      onClose={onClose}
      footer={
        <Button
          type="submit"
          form={FORM_ID}
          variant="primary"
          loading={isSubmitting}
          disabled={!!missing}
        >
          {bill ? 'Зберегти' : 'Додати'}
        </Button>
      }
    >
      {missing ? (
        <p className={documentStyles.muted}>{missing}</p>
      ) : (
        <form id={FORM_ID} onSubmit={onSubmit} noValidate className={styles.form}>
          {/* The payments' dialog keeps the rest of the bill as it is, unseen. */}
          {!paymentsOf && (
            <div className={styles.top}>
              {!standard && (
                <SelectField
                  label="Рахунок до додаткової угоди №"
                  className={styles.choice}
                  options={invoiceOptions.map((invoice) => ({
                    value: invoice.id,
                    label: billedElsewhere.has(invoice.id)
                      ? `${agreementLabel(invoice)} (є рахунок)`
                      : agreementLabel(invoice),
                    disabled: billedElsewhere.has(invoice.id),
                  }))}
                  error={errors.invoiceId?.message}
                  {...register('invoiceId', {
                    // The lines follow the calculation; what was typed stays with its line.
                    onChange: (event: ChangeEvent<HTMLSelectElement>) =>
                      replace(
                        formLines(
                          lineSumsOf(invoiceById(event.target.value)),
                          getValues('lines'),
                          bill,
                        ),
                      ),
                  })}
                />
              )}
              <SelectField
                label={standard ? 'Рахунок до договору №' : 'договору №'}
                className={styles.choice}
                options={contractOptions.map((option) => ({
                  value: option.id,
                  label: contractLabel(option),
                }))}
                error={errors.contractId?.message}
                {...register('contractId', {
                  // A standard contract takes the standard calculation; the others an agreement.
                  onChange: (event: ChangeEvent<HTMLSelectElement>) => {
                    const kind = isStandard(contractById(event.target.value));
                    const current = invoiceById(asId(getValues('invoiceId')));
                    const agreement =
                      current && current.standard === kind
                        ? current.id
                        : defaultInvoiceId(invoices, bills, kind);
                    setValue('invoiceId', agreement);
                    replace(
                      formLines(lineSumsOf(invoiceById(agreement)), getValues('lines'), bill),
                    );
                  },
                })}
              />
            </div>
          )}

          {fields.length === 0 && (
            <p className={documentStyles.muted}>У розрахунку немає робіт до оплати.</p>
          )}
          {fields.map((field, index) =>
            paymentsOf && field.key !== paymentsOf ? null : (
              <BillLineFields
                key={field.id}
                app={app}
                bill={bill}
                index={index}
                lineKey={field.key}
                amount={sums.get(field.key)}
                stored={stored(field.key)}
                control={control}
                register={register}
                setValue={setValue}
                errors={errors}
                disabled={isSubmitting}
                part={paymentsOf ? 'payments' : 'bill'}
              />
            ),
          )}

          {!paymentsOf && (
            <dl className={styles.totals}>
              <div>
                <dt>Всього без ПДВ</dt>
                <dd>{formatHryvnias(totals.net)}</dd>
              </div>
              <div>
                <dt>ПДВ {BILL_VAT_PERCENT}%</dt>
                <dd>{formatHryvnias(totals.vat)}</dd>
              </div>
              <div className={styles.grandTotal}>
                <dt>Разом</dt>
                <dd>{formatHryvnias(totals.total)}</dd>
              </div>
            </dl>
          )}
          {errors.lines?.message && (
            <p role="alert" className={styles.error}>
              {errors.lines.message}
            </p>
          )}
        </form>
      )}
    </Dialog>
  );
}

type LineProps = {
  app: ApplicationDto;
  bill?: BillDto;
  index: number;
  lineKey: string;
  /** From the calculation; none — the work is no longer in it. */
  amount: number | undefined;
  stored: BillLineDto | undefined;
  control: Control<FormInput, unknown, FormData>;
  register: UseFormRegister<FormInput>;
  setValue: UseFormSetValue<FormInput>;
  errors: FieldErrors<FormInput>;
  disabled: boolean;
  /** The line's bill (✏️ of the bill) or its payments (their own action, decision 90). */
  part: 'bill' | 'payments';
};

/**
 * A line of the bill: its bill's number, date and scan; its payments (2026-12-01), each with
 * its sum, date and receipt — the receipt once the sum and date are in; «＋ Додати оплату».
 */
function BillLineFields({
  app,
  bill,
  index,
  lineKey,
  amount,
  stored,
  control,
  register,
  setValue,
  errors,
  disabled,
  part,
}: LineProps) {
  const dayOff = useDayOff();
  const name = billLineName(lineKey);
  const { fields, append, remove } = useFieldArray({
    control,
    name: `lines.${index}.payments`,
    // Not «id»: a payment's own id is a field of the form.
    keyName: 'fieldKey',
  });
  const line = useWatch({ control, name: `lines.${index}` });
  const lineErrors = errors.lines?.[index];
  const storedPayment = (id: string) => stored?.payments.find((payment) => payment.id === id);
  const paid = (line?.payments ?? []).reduce((sum, payment) => {
    const parsed = amountField.safeParse(payment.amount);
    return parsed.success ? sum + Math.round(parsed.data * 100) : sum;
  }, 0);

  return (
    <section aria-label={name} className={styles.line}>
      <h3 className={styles.lineTitle}>
        <span>{name}</span>
        <span className={clsx(amount === undefined && styles.gone)}>
          {amount === undefined ? 'немає в розрахунку' : formatHryvnias(amount)}
        </span>
      </h3>
      {part === 'bill' && (
        <div className={styles.bill}>
          <TextField
            label="№ рахунку"
            autoComplete="off"
            // A bill made by the registry keeps its number and date (2026-12-20).
            readOnly={!!stored?.issue}
            hint={stored?.issue ? 'Рахунок сформовано: № і дату не змінюють' : undefined}
            error={lineErrors?.billNumber?.message}
            {...register(`lines.${index}.billNumber`)}
          />
          <TextField
            label="Дата рахунку"
            type="date"
            max={kyivCalendarDate()}
            readOnly={!!stored?.issue}
            // The bill is dated on a working day; the customer pays on any day (2026-11-26).
            error={lineErrors?.billDate?.message ?? dayOff(line?.billDate)}
            {...register(`lines.${index}.billDate`)}
          />
        </div>
      )}
      {part === 'bill' && (
        <PendingScan
          app={app}
          bill={bill}
          target={{ key: lineKey }}
          what={`скан рахунку: ${name}`}
          stored={stored?.scan ?? null}
          value={line?.scan === undefined ? 'keep' : line.scan}
          onChange={(value) => setValue(`lines.${index}.scan`, value)}
        />
      )}

      {part === 'payments' && (
        <div className={styles.payments}>
          {fields.map((field, at) => {
            const payment = line?.payments?.[at];
            const errorsOf = lineErrors?.payments?.[at];
            const ready = amountField.safeParse(payment?.amount).success && !!payment?.date;
            const label = `Оплата ${at + 1}`;
            const kept = payment?.id ? storedPayment(payment.id) : undefined;
            return (
              <fieldset key={field.fieldKey} className={styles.payment} aria-label={label}>
                <legend className={styles.paymentTitle}>
                  {label}
                  <IconButton
                    icon="trash"
                    tone="danger"
                    label={`Видалити оплату ${at + 1}: ${name}`}
                    disabled={disabled}
                    onClick={() => remove(at)}
                  />
                </legend>
                <div className={styles.paymentFields}>
                  <TextField
                    label="Оплачено, грн"
                    amount
                    required
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="1 234,56"
                    error={errorsOf?.amount?.message}
                    {...register(`lines.${index}.payments.${at}.amount`, {
                      onBlur: (event: FocusEvent<HTMLInputElement>) =>
                        setValue(
                          `lines.${index}.payments.${at}.amount`,
                          tidyAmount(event.target.value),
                        ),
                    })}
                  />
                  <TextField
                    label="Дата оплати"
                    type="date"
                    required
                    max={kyivCalendarDate()}
                    error={errorsOf?.date?.message}
                    {...register(`lines.${index}.payments.${at}.date`)}
                  />
                </div>
                <PendingScan
                  app={app}
                  bill={bill}
                  target={{ key: lineKey, paymentId: kept?.id ?? 'new' }}
                  what={`скан квитанції (оплата ${at + 1}): ${name}`}
                  stored={kept?.receipt ?? null}
                  value={payment?.receipt === undefined ? 'keep' : payment.receipt}
                  onChange={(value) => setValue(`lines.${index}.payments.${at}.receipt`, value)}
                  // The receipt follows the payment: its sum and date first (2026-12-01).
                  blocked={ready ? undefined : 'Спершу вкажіть суму й дату оплати'}
                />
              </fieldset>
            );
          })}
          {lineErrors?.payments?.message && (
            <p role="alert" className={styles.error}>
              {lineErrors.payments.message}
            </p>
          )}
          <div className={styles.paymentsFooter}>
            {fields.length < BILL_PAYMENTS_MAX && (
              <Button size="sm" disabled={disabled} onClick={() => append(emptyPayment())}>
                <Icon name="plus" />
                Додати оплату
              </Button>
            )}
            {fields.length > 1 && <span>Сплачено разом: {formatHryvnias(paid / 100)}</span>}
          </div>
        </div>
      )}
    </section>
  );
}
