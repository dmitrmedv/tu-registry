import { z } from 'zod';
import type { ScanDto } from '../scan';
import type { InvoiceWorkGroup } from './invoice';
import { amountField, fromKopecks, toKopecks } from './tuPayment';

/**
 * «Рахунок» (agreed 2026-11-23): the bills to the customer under one additional agreement (a
 * «Розрахунок») and a contract, one valid bill per agreement. Its lines and their sums come
 * from the calculation as it stands (never stored): construction and assembly, the tie-in with
 * the work plan, and each earthworks permit on its own; 20% VAT on top. Each line has its own
 * bill number and date, the payment actually received and its date, and a scan (PDF).
 */
export const BILL_NUMBER_MAX = 50;
export const BILL_LINES_MAX = 100;
/** VAT on top of the sums without it, in percent. */
export const BILL_VAT_PERCENT = 20;

export const BILL_CONSTRUCTION = 'CONSTRUCTION';
export const BILL_TIE_IN = 'TIE_IN';
/** The key of an earthworks line: the prefix and the work's name. */
export const BILL_EARTHWORKS_PREFIX = 'EARTHWORKS:';
const BILL_KEY_MAX = BILL_EARTHWORKS_PREFIX.length + 300;

/** The line's name as shown: the earthworks keep the name of their work. */
export function billLineName(key: string) {
  if (key === BILL_CONSTRUCTION) return 'Будівельно-монтажні роботи';
  if (key === BILL_TIE_IN) return 'Врізання';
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

export type BillTotals = { net: number; vat: number; total: number };

/** «Всього без ПДВ», «ПДВ 20%» (rounded to the kopeck) and «Разом». */
export function billTotals(lines: { amount: number }[]): BillTotals {
  const net = lines.reduce((sum, line) => sum + toKopecks(line.amount), 0);
  const vat = Math.round((net * BILL_VAT_PERCENT) / 100);
  return { net: fromKopecks(net), vat: fromKopecks(vat), total: fromKopecks(net + vat) };
}

const blankToNull = (value: unknown) =>
  value === undefined || (typeof value === 'string' && value.trim() === '') ? null : value;
const optionalDate = z
  .preprocess(blankToNull, z.iso.date('Вкажіть коректну дату').nullable())
  .default(null);
const objectId = (message: string) => z.string(message).regex(/^[a-f\d]{24}$/i, message);

/** What is entered for a line; every field is optional, filled in as things happen. */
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
    paidAmount: z.preprocess(blankToNull, amountField.nullable()).default(null),
    paidDate: optionalDate,
  })
  .strict()
  .superRefine((line, ctx) => {
    if (line.billDate && line.paidDate && line.paidDate < line.billDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['paidDate'],
        message: 'Дата оплати не може бути раніше дати рахунку',
      });
    }
  });

const fields = {
  /** The additional agreement: a valid «Розрахунок» of the application. */
  invoiceId: objectId('Оберіть додаткову угоду'),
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
export type CreateBillInput = z.input<typeof createBillSchema>;
export type CreateBillData = z.output<typeof createBillSchema>;
export type UpdateBillInput = z.input<typeof updateBillSchema>;
export type UpdateBillData = z.output<typeof updateBillSchema>;

type Person = { id: string; fullName: string };

export type BillLineDto = {
  key: string;
  name: string;
  /** From the calculation as it stands; null — the work is no longer in it (data kept). */
  amount: number | null;
  billNumber: string | null;
  billDate: string | null;
  paidAmount: number | null;
  paidDate: string | null;
  scan: ScanDto | null;
};

export type BillDto = {
  id: string;
  applicationId: string;
  invoiceId: string;
  /** The calculation's agreement number; null when it has none or is gone. */
  agreementNumber: number | null;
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
