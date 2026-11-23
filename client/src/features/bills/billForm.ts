import {
  type BillDto,
  type BillLineSum,
  billLineSums,
  type ContractDto,
  type CreateBillData,
  type CreateBillInput,
  type InvoiceDto,
} from '@tu-registry/shared';
import type { FieldPath, UseFormSetError } from 'react-hook-form';
import { formatAmountInput } from '@/features/tuPayments';
import { toApiError } from '@/shared/api/apiError';
import { formatCalendarDate } from '@/shared/lib/format';
import { notifyError } from '@/shared/lib/notify';

/** A line as typed: every field a string, the sums as «1 234,56». */
export type FormLine = {
  key: string;
  billNumber: string;
  billDate: string;
  paidAmount: string;
  paidDate: string;
};
/** As the schema takes it: the form's lines are `FormLine`s. */
export type FormInput = CreateBillInput;
type TypedLine = NonNullable<FormInput['lines']>[number];
export type FormData = CreateBillData;

const emptyLine = (key: string): FormLine => ({
  key,
  billNumber: '',
  billDate: '',
  paidAmount: '',
  paidDate: '',
});

/** The lines of a calculation, as the server counts them (2026-11-23). */
export const lineSumsOf = (invoice: InvoiceDto | undefined): BillLineSum[] =>
  invoice ? billLineSums(invoice.works) : [];

/** «до дод. угоди № 2»: the bill as named in titles and messages. */
export const billTitle = (bill: Pick<BillDto, 'agreementNumber'>) =>
  `до дод. угоди № ${bill.agreementNumber ?? '—'}`;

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
 * valid one (the server then says it is taken).
 */
export function defaultInvoiceId(invoices: InvoiceDto[], bills: BillDto[]) {
  const valid = choices(invoices);
  const taken = new Set(bills.filter((bill) => !bill.cancellation).map((bill) => bill.invoiceId));
  return (valid.findLast((invoice) => !taken.has(invoice.id)) ?? valid.at(-1))?.id ?? '';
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
  paidAmount: line.paidAmount === null ? '' : formatAmountInput(line.paidAmount),
  paidDate: line.paidDate ?? '',
});

/**
 * The form's lines for a calculation: its lines, then the bill's lines no longer in it (their
 * data kept); what was typed stays with its line when another agreement is chosen.
 */
export function formLines(
  invoice: InvoiceDto | undefined,
  typed: TypedLine[] | undefined,
  bill?: BillDto,
): TypedLine[] {
  const byKey = new Map<string, TypedLine>([
    ...(bill?.lines ?? []).map((line) => [line.key, lineOf(line)] as const),
    ...(typed ?? []).map((line) => [line.key, line] as const),
  ]);
  const keys = lineSumsOf(invoice).map((sum) => sum.key);
  const stored = (bill?.lines ?? []).map((line) => line.key).filter((key) => !keys.includes(key));
  return [...keys, ...stored].map((key) => byKey.get(key) ?? emptyLine(key));
}

export function formDefaults(
  bill: BillDto | undefined,
  invoice: InvoiceDto | undefined,
  contractId: string,
): FormInput {
  return {
    invoiceId: bill?.invoiceId ?? invoice?.id ?? '',
    contractId: bill?.contractId ?? contractId,
    lines: formLines(invoice, [], bill),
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
