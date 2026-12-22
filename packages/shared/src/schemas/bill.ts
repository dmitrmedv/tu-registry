import { z } from 'zod';
import { addCalendarDays, calendarDaysBetween } from '../dates';
import type { ScanDto } from '../scan';
import type { SupplierDetails } from './supplier';
import type { InvoiceWorkGroup } from './invoice';
import { amountField, fromKopecks, toKopecks } from '../money';

/**
 * «Рахунок» (agreed 2026-11-23): the bills to the customer under one additional agreement (a
 * «Розрахунок») and a contract, one valid bill per agreement. Its lines and their sums come
 * from the calculation as it stands (never stored): construction and assembly, the tie-in with
 * the work plan, and each earthworks permit on its own; 20% VAT on top. Each line has its own
 * bill number and date and the bill's scan, and its payments — a bill may be paid in parts
 * (2026-12-01): each with its sum, date and the receipt's scan (PDF).
 */
export const BILL_NUMBER_MAX = 50;
export const BILL_LINES_MAX = 100;
/** Payments of one line (2026-12-01): a bill may be paid in parts. */
export const BILL_PAYMENTS_MAX = 50;
/** VAT on top of the sums without it, in percent. */
export const BILL_VAT_PERCENT = 20;

export const BILL_CONSTRUCTION = 'CONSTRUCTION';
/**
 * The one line of a standard connection's bill (2026-11-29): the contract's cost. Such a bill
 * goes to the contract alone — a standard connection has no calculation or agreement.
 */
export const BILL_STANDARD = 'STANDARD';
export const BILL_TIE_IN = 'TIE_IN';
/**
 * A line's scans (2026-11-25): the bill's («scan») and the payment receipts' — one per payment
 * since 2026-12-01.
 */
export type BillScanKind = 'scan' | 'receipt';

/** The key of an earthworks line: the prefix and the work's name. */
export const BILL_EARTHWORKS_PREFIX = 'EARTHWORKS:';
const BILL_KEY_MAX = BILL_EARTHWORKS_PREFIX.length + 300;

/** The line's name as shown: the earthworks keep the name of their work. */
export function billLineName(key: string) {
  if (key === BILL_CONSTRUCTION) return 'Будівельно-монтажні роботи';
  if (key === BILL_TIE_IN) return 'Врізання';
  if (key === BILL_STANDARD) return 'Стандартне приєднання';
  return key.startsWith(BILL_EARTHWORKS_PREFIX) ? key.slice(BILL_EARTHWORKS_PREFIX.length) : key;
}

export type BillLineSum = { key: string; amount: number };

/**
 * The lines of a bill from the calculation's works (2026-11-23): «Будівельно-монтажні роботи» —
 * the construction group (the total less the tie-in, the work plan and the earthworks);
 * «Врізання» — the tie-in and the work plan; each earthworks work on its own line (works of the
 * same name together). Lines with nothing to pay are left out.
 */
export function billLineSums(
  works: { group: InvoiceWorkGroup; name: string; amount: number }[],
): BillLineSum[] {
  const kopecks = new Map<string, number>([
    [BILL_CONSTRUCTION, 0],
    [BILL_TIE_IN, 0],
  ]);
  for (const work of works) {
    const key =
      work.group === 'CONSTRUCTION'
        ? BILL_CONSTRUCTION
        : work.group === 'EARTHWORKS'
          ? `${BILL_EARTHWORKS_PREFIX}${work.name}`
          : BILL_TIE_IN;
    kopecks.set(key, (kopecks.get(key) ?? 0) + toKopecks(work.amount));
  }
  return [...kopecks]
    .filter(([, sum]) => sum > 0)
    .map(([key, sum]) => ({ key, amount: fromKopecks(sum) }));
}

/**
 * A calculation's bill lines with their sums: its works' (2026-11-23) — or, for a standard
 * connection's calculation (2026-12-01), its one sum as the one line.
 */
export function invoiceBillSums(invoice: {
  standard?: boolean | null;
  works: { group: InvoiceWorkGroup; name: string; amount: number }[];
}): BillLineSum[] {
  if (!invoice.standard) return billLineSums(invoice.works);
  const total = invoice.works.reduce((sum, work) => sum + toKopecks(work.amount), 0);
  return [{ key: BILL_STANDARD, amount: fromKopecks(total) }];
}

export type BillTotals = { net: number; vat: number; total: number };

/**
 * «Всього без ПДВ», «ПДВ 20%» and «Разом». The calculation's sums include the VAT (2026-11-25):
 * «Разом» is their sum, the VAT is taken out of it (20/120, rounded to the kopeck).
 */
export function billTotals(lines: { amount: number }[]): BillTotals {
  const total = lines.reduce((sum, line) => sum + toKopecks(line.amount), 0);
  const vat = Math.round((total * BILL_VAT_PERCENT) / (100 + BILL_VAT_PERCENT));
  return { net: fromKopecks(total - vat), vat: fromKopecks(vat), total: fromKopecks(total) };
}

const blankToNull = (value: unknown) =>
  value === undefined || (typeof value === 'string' && value.trim() === '') ? null : value;
const optionalDate = z
  .preprocess(blankToNull, z.iso.date('Вкажіть коректну дату').nullable())
  .default(null);
const objectId = (message: string) => z.string(message).regex(/^[a-f\d]{24}$/i, message);

/**
 * One payment of a line (2026-12-01): its sum and date, both required. `id` — a payment already
 * stored (its receipt stays with it); none — a new one.
 */
export const billPaymentSchema = z
  .object({
    id: z.preprocess(blankToNull, objectId('Невідома оплата').nullable()).default(null),
    amount: amountField,
    date: z.iso.date('Вкажіть дату оплати'),
  })
  .strict();

/** What is entered for a line; the bill's number and date optional, filled in as things happen. */
export const billLineSchema = z
  .object({
    key: z.string('Невідомий рядок рахунку').min(1).max(BILL_KEY_MAX),
    billNumber: z
      .preprocess(
        blankToNull,
        z
          .string('Вкажіть № рахунку')
          .trim()
          .max(BILL_NUMBER_MAX, `№ рахунку: не більше ${BILL_NUMBER_MAX} символів`)
          .nullable(),
      )
      .default(null),
    billDate: optionalDate,
    payments: z
      .array(billPaymentSchema)
      .max(BILL_PAYMENTS_MAX, `Не більше ${BILL_PAYMENTS_MAX} оплат`)
      .default([]),
  })
  .strict()
  .superRefine((line, ctx) => {
    const ids = line.payments.flatMap((payment) => (payment.id ? [payment.id] : []));
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', path: ['payments'], message: 'Оплати повторюються' });
    }
    for (const [index, payment] of line.payments.entries()) {
      if (line.billDate && payment.date < line.billDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['payments', index, 'date'],
          message: 'Дата оплати не може бути раніше дати рахунку',
        });
      }
    }
  });

const fields = {
  /** The additional agreement: a valid «Розрахунок»; none for a standard contract. */
  invoiceId: z
    .preprocess(blankToNull, objectId('Оберіть додаткову угоду').nullable())
    .default(null),
  contractId: objectId('Оберіть договір'),
  lines: z
    .array(billLineSchema)
    .max(BILL_LINES_MAX, `Не більше ${BILL_LINES_MAX} рядків`)
    .refine(
      (lines) => new Set(lines.map((line) => line.key)).size === lines.length,
      'Рядки рахунку повторюються',
    )
    .default([]),
};

export const createBillSchema = z.object(fields).strict();
export const updateBillSchema = z
  .object({ ...fields, version: z.number('Відсутня версія документа').int().min(1) })
  .strict();

export type BillLineInput = z.input<typeof billLineSchema>;
export type BillPaymentInput = z.input<typeof billPaymentSchema>;
export type CreateBillInput = z.input<typeof createBillSchema>;
export type CreateBillData = z.output<typeof createBillSchema>;
export type UpdateBillInput = z.input<typeof updateBillSchema>;
export type UpdateBillData = z.output<typeof updateBillSchema>;

type Person = { id: string; fullName: string };

export type BillPaymentDto = {
  id: string;
  /** Null only in a payment moved over from before 2026-12-01 without it. */
  amount: number | null;
  date: string | null;
  /** The payment receipt's scan. */
  receipt: ScanDto | null;
};

/**
 * A line's bill as the registry made it (agreed 2026-12-20): what the printed bill and its QR
 * code say, kept as it was made — a later change of the calculation, the customer or the
 * supplier's details does not change a bill already handed over.
 */
export type BillIssueDto = {
  number: string;
  date: string;
  /** With VAT, as in the calculation when the bill was made. */
  amount: number;
  vat: number;
  /** «Сплата за нестандартне приєднання до газових мереж (будівельно-монтажні роботи) за адресою: …». */
  service: string;
  /** The customer, or the payer of a tripartite agreement. */
  buyer: string;
  contractNumber: string | null;
  /** Also in the QR code, the same text. */
  purpose: string;
  supplier: SupplierDetails;
  /** «Орлова Н.Г.»: who made it. */
  issuedBy: string;
  issuedAt: string;
};

export type BillLineDto = {
  key: string;
  name: string;
  /** From the calculation as it stands; null — the work is no longer in it (data kept). */
  amount: number | null;
  billNumber: string | null;
  billDate: string | null;
  /** The bill's scan. */
  scan: ScanDto | null;
  /** In the order entered (2026-12-01): a bill may be paid in parts. */
  payments: BillPaymentDto[];
  /** The sum of the payments; 0 — none. */
  paid: number;
  /** The bill made by the registry (2026-12-20); its number and date are then fixed. */
  issue: BillIssueDto | null;
  /**
   * The bill made says other than the calculation, the contract or the application now
   * (2026-12-20): «Сформувати рахунок» makes it again with the changes, the same number and date.
   */
  issueOutdated: boolean;
};

export type BillDto = {
  id: string;
  applicationId: string;
  /**
   * The calculation; a standard connection's since 2026-12-01 (null in its bills made before:
   * they went to the contract alone).
   */
  invoiceId: string | null;
  /** A standard connection's bill (2026-11-29): named by its contract, one line. */
  standard: boolean;
  /** The calculation's agreement number; null when it has none or is gone. */
  agreementNumber: number | null;
  /**
   * Who the bill goes to instead of the customer: the payer of a valid tripartite agreement on
   * the calculation (2026-11-29); none otherwise.
   */
  payer: string | null;
  contractId: string;
  contractNumber: string | null;
  contractDate: string | null;
  /** The calculation's lines in their order, then the ones no longer in it. */
  lines: BillLineDto[];
  totals: BillTotals;
  cancellation: { reason: string; at: string; by: Person } | null;
  createdBy: Person;
  createdAt: string;
  version: number;
};

/**
 * A standard connection's works (agreed 2026-12-01): 90 calendar days from the day after the
 * payment of its whole cost.
 */
export const STANDARD_CONNECTION_TERM_DAYS = 90;

export type StandardTerm = {
  /** The last day of the term. */
  dueDate: string;
  /** Calendar days left from `today`; negative once past. */
  daysLeft: number;
};

/**
 * The term once the whole cost is paid: from the date of the payment that brings the sum paid
 * up to the cost (payments in parts, 2026-12-01) — none while the cost is not set or the
 * payments with a date fall short of it.
 */
export function standardTerm(
  cost: number | null,
  payments: { amount: number | null; date: string | null }[] | undefined,
  today: string,
): StandardTerm | null {
  if (cost === null || !payments) return null;
  const dated = payments
    .filter((payment) => payment.date && payment.amount !== null)
    .sort((a, b) => a.date!.localeCompare(b.date!));
  let paid = 0;
  for (const payment of dated) {
    paid += toKopecks(payment.amount!);
    if (paid >= toKopecks(cost)) {
      const dueDate = addCalendarDays(payment.date!, STANDARD_CONNECTION_TERM_DAYS);
      return { dueDate, daysLeft: calendarDaysBetween(today, dueDate) };
    }
  }
  return null;
}
