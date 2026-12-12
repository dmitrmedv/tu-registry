import type {
  AgreementDto,
  AgreementKind,
  AgreementSigner,
  BillDto,
  ContractDto,
  CreateAgreementData,
  CreateAgreementInput,
  InvoiceDto,
} from '@tu-registry/shared';
import type { FieldPath, UseFormSetError } from 'react-hook-form';
import { signerInput } from '@/features/departments';
import { formatAmountInput } from '@/shared/lib/format';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate } from '@/shared/lib/format';
import { notifyError } from '@/shared/lib/notify';

/** As the schema takes it: the number and the sum are typed as strings. */
export type FormInput = CreateAgreementInput;
export type FormData = CreateAgreementData;

/** «№ 2 від 20.11.2026»: an additional agreement in titles and messages. */
export const agreementTitle = (
  agreement: Pick<AgreementDto, 'agreementNumber' | 'agreementDate'>,
) => `№ ${agreement.agreementNumber} від ${formatCalendarDate(agreement.agreementDate)}`;

/** «Розрахунок від 18.12.2025, 3 955,81 грн»: a calculation to choose. */
export const invoiceLabel = (invoice: InvoiceDto) =>
  `від ${formatCalendarDate(invoice.invoiceDate)}${
    invoice.agreementNumber === null ? '' : ` (дод. угода № ${invoice.agreementNumber})`
  }`;

/**
 * The calculations with a valid bill to this contract (2026-12-12): an agreement is drawn up on
 * the bill, so only those take one.
 */
export const billedInvoices = (bills: BillDto[], contractId: string) =>
  new Set(
    bills.flatMap((bill) =>
      !bill.cancellation && !bill.standard && bill.invoiceId && bill.contractId === contractId
        ? [bill.invoiceId]
        : [],
    ),
  );

/** The valid ones, and the agreement's own even when cancelled since. */
export const validInvoices = (invoices: InvoiceDto[], keep?: string) =>
  invoices.filter((invoice) => !invoice.cancellation || invoice.id === keep);

/**
 * The calculation of a new agreement: the latest valid one without a valid agreement of its kind
 * yet, else the latest valid one (the server then says it is taken). A tripartite one goes
 * first to a calculation with an ordinary agreement: it restates that one for its payer.
 */
export function defaultInvoice(
  invoices: InvoiceDto[],
  agreements: AgreementDto[],
  kind: AgreementKind = 'REGULAR',
) {
  const valid = validInvoices(invoices);
  const ofKind = (wanted: AgreementKind) =>
    new Set(agreements.filter((a) => !a.cancellation && a.kind === wanted).map((a) => a.invoiceId));
  const taken = ofKind(kind);
  const free = valid.filter((invoice) => !taken.has(invoice.id));
  const agreed = kind === 'TRIPARTITE' ? ofKind('REGULAR') : null;
  return (
    (agreed && free.findLast((invoice) => agreed.has(invoice.id))) ?? free.at(-1) ?? valid.at(-1)
  );
}

/** 1 for the contract's first agreement, then the largest valid number + 1 (2026-11-27). */
export function nextNumber(contract: ContractDto, agreements: AgreementDto[]) {
  const numbers = agreements
    .filter((a) => a.contractId === contract.id && !a.cancellation)
    .map((a) => a.agreementNumber);
  return Math.max(0, ...numbers) + 1;
}

/**
 * What the calculation suggests (2026-11-27): its agreement number when it has one, its date
 * (the bill for the connection is drawn up on it) and its total as the cost. A tripartite
 * agreement follows the ordinary one, so it takes the next number (2026-11-29).
 */
export const fromInvoice = (invoice: InvoiceDto, nextNumber: number, kind: AgreementKind) => ({
  agreementNumber: String(
    kind === 'TRIPARTITE' ? nextNumber : (invoice.agreementNumber ?? nextNumber),
  ),
  agreementDate: invoice.invoiceDate,
  amount: formatAmountInput(invoice.totals.total),
});

export function formDefaults(
  contract: ContractDto,
  agreement: AgreementDto | undefined,
  invoice: InvoiceDto | undefined,
  agreements: AgreementDto[],
  /** The department's default signer from the register: a new agreement's (2026-12-01). */
  departmentSigner: AgreementSigner | undefined,
  kind: AgreementKind,
): FormInput {
  if (agreement) {
    return {
      kind: agreement.kind,
      contractId: agreement.contractId,
      invoiceId: agreement.invoiceId,
      agreementNumber: String(agreement.agreementNumber),
      agreementDate: agreement.agreementDate,
      amount: formatAmountInput(agreement.amount),
      term: agreement.term ?? '',
      customerParty: agreement.customerParty ?? '',
      customerDetails: agreement.customerDetails ?? '',
      payer: agreement.payer ?? '',
      payerParty: agreement.payerParty ?? '',
      payerDetails: agreement.payerDetails ?? '',
      signer: signerInput(agreement.signer),
    };
  }
  const number = nextNumber(contract, agreements);
  return {
    kind,
    contractId: contract.id,
    invoiceId: invoice?.id ?? '',
    ...(invoice
      ? fromInvoice(invoice, number, kind)
      : { agreementNumber: String(number), agreementDate: '', amount: '' }),
    // No term by default; it may be set when editing (2026-11-27).
    term: '',
    customerParty: '',
    customerDetails: '',
    payer: '',
    payerParty: '',
    payerDetails: '',
    signer: signerInput(departmentSigner),
  };
}

type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

/** The server's refusal next to its fields, or as a notification. */
export function showServerError(error: unknown, setError: UseFormSetError<FormInput>) {
  const apiError = toApiError(error);
  const fieldErrors = (apiError.details as ServerErrorDetails | undefined)?.fieldErrors ?? {};
  const fields = Object.entries(fieldErrors);
  for (const [field, messages] of fields) {
    if (messages?.[0]) setError(field as FieldPath<FormInput>, { message: messages[0] });
  }
  if (fields.length === 0) notifyError(apiError.message);
}
