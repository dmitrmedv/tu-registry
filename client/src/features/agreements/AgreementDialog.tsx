import { zodResolver } from '@hookform/resolvers/zod';
import {
  AGREEMENT_KIND_LABELS,
  type AgreementDto,
  type AgreementKind,
  type ApplicationDto,
  constructionTotal,
  type ContractDto,
  createAgreementSchema,
  formatHryvnias,
  type InvoiceDto,
  SIGNER_FIELDS,
  type SignerDto,
} from '@tu-registry/shared';
import { type ChangeEvent, type FocusEvent, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useDayOff } from '@/features/calendar';
import { SignerFields, signerInput } from '@/features/departments';
import { documentStyles } from '@/features/documents';
import { useInvoices } from '@/features/invoices';
import { defaultSignerOf, SignerPicker, useSigners } from '@/features/signers';
import { tidyAmount, typedAmount } from '@/shared/lib/format';
import { Button, Dialog, SelectField, Spinner, TextAreaField, TextField } from '@/shared/ui';
import styles from './AgreementDialog.module.scss';
import {
  agreementTitle,
  defaultInvoice,
  type FormData,
  formDefaults,
  type FormInput,
  fromInvoice,
  invoiceLabel,
  nextNumber,
  showServerError,
  validInvoices,
} from './agreementForm';
import { useCreateAgreement, useUpdateAgreement } from './queries';

const FORM_ID = 'agreement-form';

type Props = {
  app: ApplicationDto;
  /** The contract the agreement is to. */
  contract: ContractDto;
  /** The application's agreements: the next number. */
  agreements: AgreementDto[];
  /** The agreement to change; a new one when absent. */
  agreement?: AgreementDto;
  /** The calculations with a valid bill to the contract: only those are offered (2026-12-12). */
  billed: Set<string>;
  onClose: () => void;
  onSaved: (saved: AgreementDto) => void;
};

/** What each kind is for, said where it is chosen (2026-11-29). */
const KIND_HINTS: Record<AgreementKind, string> = {
  REGULAR: 'Вартість приєднання за розрахунком; оплачує замовник.',
  TRIPARTITE: 'Замовник доручає оплату приєднання платнику: рахунок виставляється платнику.',
};

/**
 * Loads the calculations the form chooses from. A new agreement's kind is chosen first, then
 * its form (agreed 2026-11-29); the kind stays.
 */
export function AgreementDialog(props: Props) {
  const invoices = useInvoices(props.app.id);
  // The department's signers (2026-12-01): a new agreement starts with the default one.
  const signers = useSigners({ department: props.contract.department, document: 'AGREEMENT' });
  const [chosen, setChosen] = useState<AgreementKind | null>(null);
  const kind = props.agreement?.kind ?? chosen;
  const tripartite = kind === 'TRIPARTITE';
  const title = props.agreement
    ? `${tripartite ? 'Тристороння додаткова угода' : 'Додаткова угода'} ${agreementTitle(props.agreement)}`
    : tripartite
      ? 'Нова тристороння додаткова угода'
      : 'Нова додаткова угода';
  // An ordinary agreement needs a billed calculation without a valid one (2026-12-13): once
  // the queue's estimate has gone through the whole chain, only a tripartite one is left.
  const regularTaken = new Set(
    props.agreements
      .filter((row) => !row.cancellation && row.kind === 'REGULAR')
      .map((row) => row.invoiceId),
  );
  const noRegular = [...props.billed].every((id) => regularTaken.has(id))
    ? 'До кожного розрахунку з рахунком уже є звичайна додаткова угода: нова — до нового розрахунку'
    : null;
  if (!kind) {
    return (
      <Dialog open title={title} onClose={props.onClose}>
        <div className={styles.kinds} role="group" aria-label="Вид додаткової угоди">
          {(['REGULAR', 'TRIPARTITE'] as const).map((option) => (
            <button
              key={option}
              type="button"
              className={styles.kind}
              disabled={option === 'REGULAR' && !!noRegular}
              onClick={() => setChosen(option)}
            >
              <strong>{AGREEMENT_KIND_LABELS[option]}</strong>
              <span>{(option === 'REGULAR' && noRegular) || KIND_HINTS[option]}</span>
            </button>
          ))}
        </div>
      </Dialog>
    );
  }
  if (invoices.isPending || signers.isPending) {
    return (
      <Dialog open title={title} onClose={props.onClose}>
        <Spinner label="Завантаження…" />
      </Dialog>
    );
  }
  return (
    <AgreementForm
      {...props}
      kind={kind}
      title={title}
      invoices={(invoices.data ?? []).filter(
        (invoice) => props.billed.has(invoice.id) || invoice.id === props.agreement?.invoiceId,
      )}
      signers={signers.data ?? []}
    />
  );
}

/**
 * «Додаткова угода» (agreed 2026-11-27): on a calculation — its number (1, then +1), date and
 * total by default, each may be changed; the term empty until known; the customer's party and
 * details for the Word document.
 */
function AgreementForm({
  app,
  contract,
  agreements,
  agreement,
  kind,
  title,
  invoices,
  signers,
  onClose,
  onSaved,
}: Props & { kind: AgreementKind; title: string; invoices: InvoiceDto[]; signers: SignerDto[] }) {
  const create = useCreateAgreement(app.id);
  const update = useUpdateAgreement(app.id);
  const dayOff = useDayOff();
  const departmentSigner = agreement ? undefined : defaultSignerOf(signers, 'AGREEMENT');
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(createAgreementSchema),
    defaultValues: formDefaults(
      contract,
      agreement,
      agreement ? undefined : defaultInvoice(invoices, agreements, kind),
      agreements,
      departmentSigner,
      kind,
    ),
  });
  const options = validInvoices(invoices, agreement?.invoiceId);
  // One valid agreement of a kind per calculation (2026-12-13): the others' are shown, not offered.
  const taken = new Set(
    agreements
      .filter((row) => !row.cancellation && row.kind === kind && row.id !== agreement?.id)
      .map((row) => row.invoiceId),
  );
  const typedDate = watch('agreementDate');
  // A later queue (№ 2 and on): its cost and the whole construction's so far (2026-11-29).
  const typedNumber = Number(String(watch('agreementNumber') ?? '').trim());
  const total =
    kind === 'REGULAR' && Number.isInteger(typedNumber) && typedNumber > 1
      ? constructionTotal(
          {
            id: agreement?.id,
            contractId: contract.id,
            agreementNumber: typedNumber,
            amount: typedAmount(watch('amount')),
          },
          agreements,
        )
      : null;

  const onSubmit = handleSubmit(async (values) => {
    let saved: AgreementDto;
    try {
      // The kind is the agreement's own: not sent again.
      const { kind: _kind, ...fields } = values;
      saved = agreement
        ? await update.mutateAsync({
            id: agreement.id,
            input: { ...fields, version: agreement.version },
          })
        : await create.mutateAsync(values);
    } catch (error) {
      return showServerError(error, setError);
    }
    onSaved(saved);
  });

  // Another calculation brings its number, date and total (what was typed is replaced).
  const chooseInvoice = (event: ChangeEvent<HTMLSelectElement>) => {
    const invoice = invoices.find((item) => item.id === event.target.value);
    if (!invoice) return;
    const values = fromInvoice(invoice, nextNumber(contract, agreements), kind);
    if (!agreement) setValue('agreementNumber', values.agreementNumber);
    setValue('agreementDate', values.agreementDate);
    setValue('amount', values.amount);
  };

  return (
    <Dialog
      busy={isSubmitting}
      open
      size="lg"
      title={title}
      onClose={onClose}
      footer={
        options.length > 0 && (
          <Button type="submit" form={FORM_ID} variant="primary" loading={isSubmitting}>
            {agreement ? 'Зберегти' : 'Додати'}
          </Button>
        )
      }
    >
      {options.length === 0 ? (
        <p className={documentStyles.muted}>
          Додаткова угода складається за розрахунком: спершу внесіть розрахунок.
        </p>
      ) : (
        <form id={FORM_ID} onSubmit={onSubmit} noValidate className={styles.form}>
          <p className={documentStyles.muted}>До договору № {contract.contractNumber}</p>
          <SelectField
            label="Розрахунок"
            options={options.map((invoice) => ({
              value: invoice.id,
              label: taken.has(invoice.id)
                ? `${invoiceLabel(invoice)} (${kind === 'TRIPARTITE' ? 'є тристороння угода' : 'є додаткова угода'})`
                : invoiceLabel(invoice),
              disabled: taken.has(invoice.id),
            }))}
            error={errors.invoiceId?.message}
            {...register('invoiceId', { onChange: chooseInvoice })}
          />
          <div className={styles.row}>
            <TextField
              label="№ додаткової угоди"
              inputMode="numeric"
              autoComplete="off"
              error={errors.agreementNumber?.message}
              {...register('agreementNumber')}
            />
            <TextField
              label="Дата додаткової угоди"
              type="date"
              error={errors.agreementDate?.message ?? dayOff(typedDate)}
              {...register('agreementDate')}
            />
          </div>
          <div className={styles.row}>
            <TextField
              label="Вартість приєднання, грн"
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
              label="Строк приєднання (до)"
              type="date"
              error={errors.term?.message}
              {...register('term')}
            />
          </div>
          {total !== null && (
            <p className={styles.total}>
              <span>Загальна вартість будівництва</span>
              <span>{formatHryvnias(total)}</span>
            </p>
          )}
          <TextAreaField
            label="Замовник в особі"
            hint="Після «(далі - Замовник)»: платник податку, в особі кого, на підставі чого."
            rows={3}
            error={errors.customerParty?.message}
            {...register('customerParty')}
          />
          <TextAreaField
            label="Реквізити та підписанти замовника"
            hint="Адреса, IBAN, банк, ЄДРПОУ, посади й імена підписантів — кожне з нового рядка."
            rows={6}
            error={errors.customerDetails?.message}
            {...register('customerDetails')}
          />
          {/* Who pays instead of the customer: the bill goes to it (2026-11-29). */}
          {kind === 'TRIPARTITE' && (
            <fieldset className={styles.signer}>
              <legend>Платник</legend>
              <TextField
                label="Платник"
                required
                autoComplete="off"
                error={errors.payer?.message}
                {...register('payer')}
              />
              <TextAreaField
                label="Платник в особі"
                hint="Платник податку, в особі кого, на підставі чого."
                rows={3}
                error={errors.payerParty?.message}
                {...register('payerParty')}
              />
              <TextAreaField
                label="Реквізити та підписанти платника"
                hint="Адреса, IBAN, банк, ЄДРПОУ, посади й імена підписантів — кожне з нового рядка."
                rows={6}
                error={errors.payerDetails?.message}
                {...register('payerDetails')}
              />
            </fieldset>
          )}
          {/* A copy of the register's signer: changing it here changes this agreement only. */}
          <fieldset className={styles.signer}>
            <legend>Підписант виконавця</legend>
            {!agreement && !departmentSigner && (
              <p className={documentStyles.muted}>
                Для управління договору підписанта додаткових угод за замовчуванням не задано: його
                задають на сторінці «Підписанти». Можна вписати тут.
              </p>
            )}
            <SignerPicker
              signers={signers}
              initialId={departmentSigner?.id}
              onPick={(picked) => {
                const fields = signerInput(picked);
                for (const field of SIGNER_FIELDS) {
                  setValue(`signer.${field}`, fields[field], { shouldDirty: true });
                }
              }}
            />
            <SignerFields register={register} errors={errors.signer} />
          </fieldset>
        </form>
      )}
    </Dialog>
  );
}
