import {
  BILL_STANDARD,
  type BillDto,
  type BillLineSum,
  type BillScanKind,
  billLineSums,
  type ContractDto,
  type CreateBillData,
  type CreateBillInput,
  type InvoiceDto,
} from '@tu-registry/shared';
import type { FieldPath, UseFormSetError } from 'react-hook-form';
import { formatAmountInput } from '@/shared/lib/format';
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

/** A standard connection's contract: its bill goes to it alone, one line (2026-11-29). */
export const isStandard = (contract: ContractDto | undefined) =>
  contract?.connectionType === 'STANDARD';

/**
 * The lines with their sums, as the server counts them: of the calculation (2026-11-23) — or,
 * for a standard contract, its cost as the one line (none while the cost is not set).
 */
export function lineSumsOf(
  invoice: InvoiceDto | undefined,
  contract?: ContractDto | undefined,
): BillLineSum[] {
  if (isStandard(contract)) {
    return contract!.connectionCost === null
      ? []
      : [{ key: BILL_STANDARD, amount: contract!.connectionCost }];
  }
  return invoice ? billLineSums(invoice.works) : [];
}

/** «до дод. угоди № 2» or «до договору № 6441»: the bill as named in titles and messages. */
export const billTitle = (
  bill: Pick<BillDto, 'agreementNumber' | 'invoiceId' | 'contractNumber'>,
) =>
  bill.invoiceId === null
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
 * The form's lines for the chosen sources: their lines, then the bill's lines no longer in them
 * (their data kept); what was typed stays with its line when another agreement is chosen.
 */
export function formLines(
  sums: BillLineSum[],
  typed: TypedLine[] | undefined,
  bill?: BillDto,
): TypedLine[] {
  const byKey = new Map<string, TypedLine>([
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
  const standard = isStandard(contract);
  return {
    // A standard contract's bill has no agreement.
    invoiceId: standard ? '' : (bill?.invoiceId ?? invoice?.id ?? ''),
    contractId: bill?.contractId ?? contract?.id ?? '',
    lines: formLines(lineSumsOf(standard ? undefined : invoice, contract), [], bill),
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

/** «скан рахунку», «скан квитанції»: how each of a line's scans is named (2026-11-25). */
export const SCAN_KIND_LABELS: Record<BillScanKind, string> = {
  scan: 'скан рахунку',
  receipt: 'скан квитанції',
};
