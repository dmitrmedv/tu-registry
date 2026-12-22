import { z } from 'zod';
import { addCalendarDays } from '../dates';
import type { ConnectionType } from '../enums';
import { amountField } from '../money';
import type { AgreementSigner } from './signer';
import type { ScanDto } from '../scan';
import type { SubcontractorDetails } from './subcontractor';

/**
 * «Договір субпідряду» (agreed 2026-12-01): the contract with a subcontractor for the
 * construction works, made after the valid technical conditions and
 * a contract with the customer. Its number is the department's own sequence (from 1, never
 * reset by the year); a number typed by hand counts too: after 3526 comes 3527. The term of the
 * works is the contract's date + the days for them, in calendar days.
 *
 * Queues of construction (2026-12-13): a subcontract is made to an additional agreement — to the
 * calculation it was made from (`invoiceId`), one valid per calculation; its sum by default is
 * the calculation's queue estimate's «сума по кошторису (субпідряд)». A standard connection has
 * no agreements: one valid per application, the sum typed.
 */
export const SUBCONTRACT_NUMBER_MAX = 20;
export const SUBCONTRACT_DAYS_MAX = 3650;

/** The subcontract's files as they appear in the API path. */
export const SUBCONTRACT_FILE_KINDS = ['scan', 'estimate', 'estimateScan'] as const;
export type SubcontractFileKind = (typeof SUBCONTRACT_FILE_KINDS)[number];

const SUBCONTRACT_NUMBER = /^\d{1,9}$/;

/** The place of a number in the department's sequence; null for a number written otherwise. */
export function subcontractSequence(text: string) {
  const trimmed = text.trim();
  return SUBCONTRACT_NUMBER.test(trimmed) ? Number(trimmed) : null;
}

/** «2026-02-19» + 60 → «2026-04-20»: calendar days, as in the contract (3.2). */
export const subcontractDueDate = (contractDate: string, workDays: number) =>
  addCalendarDays(contractDate, workDays);

/** The days for the works: a whole number, typed in a text box. */
export const workDaysField = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() !== '' ? Number(value) : value),
  z
    .number('Вкажіть кількість днів числом')
    .int('Кількість днів — ціле число')
    .min(1, 'Кількість днів — від 1')
    .max(SUBCONTRACT_DAYS_MAX, `Кількість днів — до ${SUBCONTRACT_DAYS_MAX}`),
);

const objectId = (message: string) => z.string(message).regex(/^[a-f\d]{24}$/i, message);

const fields = {
  contractNumber: z
    .string('Вкажіть № договору')
    .trim()
    .min(1, 'Вкажіть № договору')
    .max(SUBCONTRACT_NUMBER_MAX, `№ договору: не більше ${SUBCONTRACT_NUMBER_MAX} символів`),
  contractDate: z.iso.date('Вкажіть дату договору'),
  amount: amountField,
  workDays: workDaysField,
  subcontractorId: objectId('Оберіть субпідрядника'),
  /**
   * The calculation whose additional agreement it is made to (2026-12-13); required except for a
   * standard connection (the server checks).
   */
  invoiceId: z
    .preprocess(
      (value) => (value === '' || value === undefined ? null : value),
      objectId('Оберіть додаткову угоду').nullable(),
    )
    .default(null),
  /**
   * The general contractor's signer from the department's register (2026-12-02); absent: the
   * department's default one for subcontracts (a new subcontract) or the one it has (a change).
   */
  signerId: objectId('Оберіть підписанта').optional(),
};

export const createSubcontractSchema = z.object(fields).strict();
/** Changes the subcontract the user saw (`version`); the fields as in a new one. */
export const updateSubcontractSchema = z
  .object({
    ...fields,
    version: z.number('Відсутня версія документа').int().min(1),
  })
  .strict();

export type CreateSubcontractInput = z.input<typeof createSubcontractSchema>;
export type CreateSubcontractData = z.output<typeof createSubcontractSchema>;
export type UpdateSubcontractInput = z.input<typeof updateSubcontractSchema>;
export type UpdateSubcontractData = z.output<typeof updateSubcontractSchema>;

/** What the new subcontract's form starts with: the next number and today (Kyiv). */
export type SubcontractDraftDto = { contractNumber: string; contractDate: string };

type Person = { id: string; fullName: string };

export type SubcontractDto = {
  id: string;
  applicationId: string;
  /** The TU it was made after: the object's address in the Word document. */
  technicalConditionsId: string;
  /** From the valid TU when made: the Word document's subtitle. */
  connectionType: ConnectionType;
  /** The calculation whose additional agreement it is made to; none for a standard connection's
   * and in the subcontracts before 2026-12-13. */
  invoiceId: string | null;
  contractNumber: string;
  contractDate: string;
  amount: number;
  workDays: number;
  /** The contract's date + the days for the works. */
  dueDate: string;
  subcontractorId: string;
  /** The subcontractor's details as the subcontract was made (or last changed) with. */
  subcontractor: SubcontractorDetails;
  /** The register's signer it was made with; null for one made before 2026-12-02. */
  signerId: string | null;
  /** The general contractor's signer: a copy of the register's, as signed. */
  signer: AgreementSigner;
  /** The scan of the signed subcontract (PDF). */
  scan: ScanDto | null;
  /** The estimate's file (.imd). */
  estimate: ScanDto | null;
  /** The scan of the estimate (PDF). */
  estimateScan: ScanDto | null;
  cancellation: { reason: string; at: string; by: Person } | null;
  createdBy: Person;
  createdAt: string;
  version: number;
};
