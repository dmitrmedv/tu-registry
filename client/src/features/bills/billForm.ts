import {
  BILL_STANDARD,
  type BillDto,
  type BillLineSum,
  type BillScanKind,
  billLineSums,
  type ContractDto,
  type CreateBillData,
  createBillSchema,
  type InvoiceDto,
} from '@tu-registry/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import type { FieldPath, Resolver, UseFormSetError } from 'react-hook-form';
import { formatAmountInput } from '@/shared/lib/format';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate } from '@/shared/lib/format';
import { notifyError } from '@/shared/lib/notify';

/**
 * What «Зберегти» does to a scan (2026-12-01): nothing, puts this file in, removes the one
 * stored. Scans are sent after the bill's fields, a new bill's too.
 */
export type FileChange = 'keep' | File | null;

/** A payment as typed (2026-12-01): `id` — one stored, '' — a new one. */
export type FormPayment = { id: string; amount: string; date: string; receipt: FileChange };

/** A line as typed: every field a string, the sums as «1 234,56»; the scans to change. */
export type FormLine = {
  key: string;
  billNumber: string;
  billDate: string;
  scan: FileChange;
  payments: FormPayment[];
};
export type FormInput = { invoiceId: string; contractId: string; lines: FormLine[] };
export type FormData = CreateBillData;

const emptyLine = (key: string): FormLine => ({
  key,
  billNumber: '',
  billDate: '',
  scan: 'keep',
  payments: [],
});

export const emptyPayment = (): FormPayment => ({ id: '', amount: '', date: '', receipt: 'keep' });

const parseBill = zodResolver(createBillSchema);
/** The schema's check of the fields; the scans to change are not sent with them. */
export const billResolver: Resolver<FormInput, unknown, FormData> = (values, context, options) =>
  parseBill(
    {
      ...values,
      lines: values.lines.map(({ scan: _scan, payments, ...line }) => ({
        ...line,
        payments: payments.map(({ receipt: _receipt, ...payment }) => payment),
      })),
    },
    context,
    options as never,
  ) as ReturnType<Resolver<FormInput, unknown, FormData>>;

/** A standard connection's contract: its bill goes to it alone, one line (2026-11-29). */
export const isStandard = (contract: ContractDto | undefined) =>
  contract?.connectionType === 'STANDARD';

/**
 * The lines with their sums, as the server counts them: of the calculation (2026-11-23) — or,
 * for a standard connection's calculation, its one sum as the one line (2026-12-01).
 */
export function lineSumsOf(invoice: InvoiceDto | undefined): BillLineSum[] {
  if (!invoice) return [];
  return invoice.standard
    ? [{ key: BILL_STANDARD, amount: invoice.totals.total }]
    : billLineSums(invoice.works);
}

/** «до дод. угоди № 2» or «до договору № 6441»: the bill as named in titles and messages. */
export const billTitle = (
  bill: Pick<BillDto, 'agreementNumber' | 'standard' | 'contractNumber'>,
) =>
  bill.standard
    ? `до договору № ${bill.contractNumber ?? '—'}`
    : `до дод. угоди № ${bill.agreementNumber ?? '—'}`;

/** «№ 2 від 20.11.2026»: an additional agreement in the list. */
export const agreementLabel = (invoice: InvoiceDto) =>
  `${invoice.agreementNumber === null ? '—' : invoice.agreementNumber} від ${formatCalendarDate(invoice.invoiceDate)}`;

export const contractLabel = (contract: ContractDto) =>
  `${contract.contractNumber} від ${formatCalendarDate(contract.contractDate)}`;

/** The valid ones, and the bill's own even when cancelled since. */
export const choices = <T extends { id: string; cancellation: unknown }>(
  rows: T[],
  keep?: string,
) => rows.filter((row) => !row.cancellation || row.id === keep);

/**
 * The agreement of a new bill: the latest valid one without a valid bill yet, else the latest
 * valid one (the server then says it is taken). A standard contract's: the standard calculation
 * (2026-12-01).
 */
export function defaultInvoiceId(invoices: InvoiceDto[], bills: BillDto[], standard = false) {
  const valid = choices(invoices).filter((invoice) => invoice.standard === standard);
  const taken = new Set(bills.filter((bill) => !bill.cancellation).map((bill) => bill.invoiceId));
  return (valid.findLast((invoice) => !taken.has(invoice.id)) ?? valid.at(-1))?.id ?? '';
}

/**
 * Why a new bill cannot be added, or null (2026-12-13): a bill is made on a calculation, one
 * valid per calculation — so there must be a valid calculation without a valid bill. The server
 * checks the same (409 `NO_INVOICE` / `DOCUMENT_TAKEN`); the button only spares a dead end.
 */
export function noFreeInvoice(invoices: InvoiceDto[], bills: BillDto[]) {
  const valid = choices(invoices);
  if (valid.length === 0) return 'Спершу внесіть розрахунок: рахунок складається на його основі';
  const taken = new Set(bills.filter((bill) => !bill.cancellation).map((bill) => bill.invoiceId));
  return valid.some((invoice) => !taken.has(invoice.id))
    ? null
    : 'Рахунок уже виставлено за кожним розрахунком: новий рахунок — до нового розрахунку';
}

/** The contract of a new bill: the latest valid one by its date. */
export function defaultContractId(contracts: ContractDto[]) {
  const valid = [...choices(contracts)].sort((a, b) =>
    a.contractDate.localeCompare(b.contractDate),
  );
  return valid.at(-1)?.id ?? '';
}

const lineOf = (line: BillDto['lines'][number]): FormLine => ({
  key: line.key,
  billNumber: line.billNumber ?? '',
  billDate: line.billDate ?? '',
  scan: 'keep',
  payments: line.payments.map((payment) => ({
    id: payment.id,
    amount: payment.amount === null ? '' : formatAmountInput(payment.amount),
    date: payment.date ?? '',
    receipt: 'keep',
  })),
});

/**
 * The form's lines for the chosen sources: their lines, then the bill's lines no longer in them
 * (their data kept); what was typed stays with its line when another agreement is chosen.
 */
export function formLines(
  sums: BillLineSum[],
  typed: FormLine[] | undefined,
  bill?: BillDto,
): FormLine[] {
  const byKey = new Map<string, FormLine>([
    ...(bill?.lines ?? []).map((line) => [line.key, lineOf(line)] as const),
    ...(typed ?? []).map((line) => [line.key, line] as const),
  ]);
  const keys = sums.map((sum) => sum.key);
  const stored = (bill?.lines ?? []).map((line) => line.key).filter((key) => !keys.includes(key));
  return [...keys, ...stored].map((key) => byKey.get(key) ?? emptyLine(key));
}

export function formDefaults(
  bill: BillDto | undefined,
  invoice: InvoiceDto | undefined,
  contract: ContractDto | undefined,
): FormInput {
  return {
    invoiceId: bill?.invoiceId ?? invoice?.id ?? '',
    contractId: bill?.contractId ?? contract?.id ?? '',
    lines: formLines(lineSumsOf(invoice), [], bill),
  };
}

type ServerErrorDetails = { fieldErrors?: Record<string, string[] | undefined> };

/** The server's refusal next to its fields, or as a notification. */
export function showServerError(error: unknown, setError: UseFormSetError<FormInput>) {
  const apiError = toApiError(error);
  const fieldErrors = (apiError.details as ServerErrorDetails | undefined)?.fieldErrors ?? {};
  const fields = Object.entries(fieldErrors).filter(([field]) => field !== 'lines');
  for (const [field, messages] of fields) {
    if (messages?.[0]) setError(field as FieldPath<FormInput>, { message: messages[0] });
  }
  if (fields.length === 0) notifyError(apiError.message);
}

/** «скан рахунку», «скан квитанції»: how each kind of scan is named (2026-11-25). */
export const SCAN_KIND_LABELS: Record<BillScanKind, string> = {
  scan: 'скан рахунку',
  receipt: 'скан квитанції',
};

/**
 * The standard line of a standard contract's valid bill (2026-12-01): its sum — the
 * calculation's — and its payment.
 */
export const standardPaymentOf = (bills: BillDto[] | undefined, contract: ContractDto) =>
  bills
    ?.filter((bill) => bill.contractId === contract.id && !bill.cancellation)
    .flatMap((bill) => bill.lines)
    .find((line) => line.key === BILL_STANDARD);
