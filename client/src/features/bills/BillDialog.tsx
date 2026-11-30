import { zodResolver } from '@hookform/resolvers/zod';
import {
  type ApplicationDto,
  type BillDto,
  BILL_SCAN_KINDS,
  billLineName,
  billTotals,
  BILL_VAT_PERCENT,
  type ContractDto,
  createBillSchema,
  formatHryvnias,
  type InvoiceDto,
  kyivCalendarDate,
} from '@tu-registry/shared';
import clsx from 'clsx';
import type { ChangeEvent, FocusEvent } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useDayOff } from '@/features/calendar';
import { useContracts } from '@/features/contracts/queries';
import { documentStyles } from '@/features/documents';
import { useInvoices } from '@/features/invoices';
import { tidyAmount } from '@/shared/lib/format';
import { Button, Dialog, SelectField, Spinner, TextField } from '@/shared/ui';
import {
  agreementLabel,
  billTitle,
  choices,
  contractLabel,
  defaultContractId,
  defaultInvoiceId,
  type FormData,
  formDefaults,
  type FormInput,
  formLines,
  isStandard,
  lineSumsOf,
  showServerError,
} from './billForm';
import styles from './BillDialog.module.scss';
import { LineScan } from './LineScan';
import { useBills, useCreateBill, useUpdateBill } from './queries';

const FORM_ID = 'bill-form';

type Props = {
  app: ApplicationDto;
  /** The bill to change; a new one when absent. */
  bill?: BillDto;
  onClose: () => void;
  onSaved: (saved: BillDto) => void;
};

/** Loads the calculations, contracts and bills the form chooses from. */
export function BillDialog(props: Props) {
  const invoices = useInvoices(props.app.id);
  const contracts = useContracts(props.app.id);
  const bills = useBills(props.app.id);
  const title = props.bill ? `Рахунок ${billTitle(props.bill)}` : 'Новий рахунок';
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
 * with its bill's number and date, the payment received and its date (all optional, filled in
 * as things happen); «Всього без ПДВ», the VAT and «Разом» under them.
 */
function BillForm({
  app,
  bill,
  title,
  invoices,
  contracts,
  bills,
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
  const dayOff = useDayOff();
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
    resolver: zodResolver(createBillSchema),
    defaultValues: formDefaults(
      bill,
      invoiceById(bill?.invoiceId ?? defaultInvoiceId(invoices, bills)),
      contractById(bill?.contractId ?? defaultContractId(contracts)),
    ),
  });
  const { fields, replace } = useFieldArray({ control, name: 'lines' });
  // The schema reads «» as no agreement; the form holds it as text.
  const asId = (value: unknown) => (typeof value === 'string' ? value : '');
  const invoiceId = asId(watch('invoiceId'));
  const contract = contractById(watch('contractId'));
  // A standard contract's bill: no agreement, its cost the one line (2026-11-29).
  const standard = isStandard(contract);
  const sums = new Map(
    lineSumsOf(invoiceById(invoiceId), contract).map((sum) => [sum.key, sum.amount]),
  );
  const totals = billTotals([...sums.values()].map((amount) => ({ amount })));
  const typedLines = watch('lines');
  // A line's scans are changed right away, on the saved bill and its own agreement.
  const stored = (key: string) =>
    bill && (invoiceId || null) === bill.invoiceId
      ? bill.lines.find((line) => line.key === key)
      : undefined;

  const invoiceOptions = choices(invoices, bill?.invoiceId ?? undefined);
  const contractOptions = choices(contracts, bill?.contractId);
  const missing =
    contractOptions.length === 0
      ? 'Рахунок складається за договором: спершу внесіть договір.'
      : standard
        ? contract!.connectionCost === null
          ? 'У договорі не вказано вартість стандартного приєднання: спершу внесіть її в договір.'
          : null
        : invoiceOptions.length === 0
          ? 'Рахунок складається за розрахунком: спершу внесіть розрахунок.'
          : null;

  const onSubmit = handleSubmit(async (values) => {
    let saved: BillDto;
    try {
      saved = bill
        ? await update.mutateAsync({ id: bill.id, input: { ...values, version: bill.version } })
        : await create.mutateAsync(values);
    } catch (error) {
      return showServerError(error, setError);
    }
    onSaved(saved);
  });

  // The bill is dated on a working day; the customer pays on any day (2026-11-26).
  const dateError = (index: number, field: 'billDate' | 'paidDate') =>
    errors.lines?.[index]?.[field]?.message ??
    (field === 'billDate' ? dayOff(typedLines?.[index]?.[field]) : undefined);

  return (
    <Dialog
      busy={isSubmitting}
      open
      size="2xl"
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
          <div className={styles.top}>
            {!standard && (
              <SelectField
                label="Рахунок до додаткової угоди №"
                className={styles.choice}
                options={invoiceOptions.map((invoice) => ({
                  value: invoice.id,
                  label: agreementLabel(invoice),
                }))}
                error={errors.invoiceId?.message}
                {...register('invoiceId', {
                  // The lines follow the calculation; what was typed stays with its line.
                  onChange: (event: ChangeEvent<HTMLSelectElement>) =>
                    replace(
                      formLines(
                        lineSumsOf(invoiceById(event.target.value), contract),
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
                // A standard contract takes no agreement; its cost is the one line.
                onChange: (event: ChangeEvent<HTMLSelectElement>) => {
                  const chosen = contractById(event.target.value);
                  const agreement = isStandard(chosen)
                    ? ''
                    : asId(getValues('invoiceId')) || defaultInvoiceId(invoices, bills);
                  setValue('invoiceId', agreement);
                  replace(
                    formLines(lineSumsOf(invoiceById(agreement), chosen), getValues('lines'), bill),
                  );
                },
              })}
            />
          </div>

          {fields.length === 0 && (
            <p className={documentStyles.muted}>
              {standard
                ? 'У договорі не вказано вартість приєднання.'
                : 'У розрахунку немає робіт до оплати.'}
            </p>
          )}
          {fields.map((field, index) => {
            const amount = sums.get(field.key);
            const name = billLineName(field.key);
            return (
              <section key={field.id} aria-label={name} className={styles.line}>
                <h3 className={styles.lineTitle}>
                  <span>{name}</span>
                  <span className={clsx(amount === undefined && styles.gone)}>
                    {amount === undefined ? 'немає в розрахунку' : formatHryvnias(amount)}
                  </span>
                </h3>
                <div className={styles.fields}>
                  <TextField
                    label="№ рахунку"
                    autoComplete="off"
                    error={errors.lines?.[index]?.billNumber?.message}
                    {...register(`lines.${index}.billNumber`)}
                  />
                  <TextField
                    label="Дата рахунку"
                    type="date"
                    max={kyivCalendarDate()}
                    error={dateError(index, 'billDate')}
                    {...register(`lines.${index}.billDate`)}
                  />
                  <TextField
                    label="Оплачено, грн"
                    amount
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="1 234,56"
                    error={errors.lines?.[index]?.paidAmount?.message}
                    {...register(`lines.${index}.paidAmount`, {
                      onBlur: (event: FocusEvent<HTMLInputElement>) =>
                        setValue(`lines.${index}.paidAmount`, tidyAmount(event.target.value)),
                    })}
                  />
                  <TextField
                    label="Дата оплати"
                    type="date"
                    max={kyivCalendarDate()}
                    error={dateError(index, 'paidDate')}
                    {...register(`lines.${index}.paidDate`)}
                  />
                </div>
                {stored(field.key) && (
                  <div className={styles.scans}>
                    {BILL_SCAN_KINDS.map((kind) => (
                      <LineScan
                        key={kind}
                        app={app}
                        bill={bill!}
                        line={stored(field.key)!}
                        kind={kind}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}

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
          {!bill && fields.length > 0 && (
            <p className={documentStyles.muted}>
              Скани рахунків і квитанцій можна додати після збереження, при редагуванні.
            </p>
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
