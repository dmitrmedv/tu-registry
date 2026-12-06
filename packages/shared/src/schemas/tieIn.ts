import { z } from 'zod';
import type { ConnectionType } from '../enums';
import type { ScanDto } from '../scan';

/**
 * «Врізка» (2026-12-06): the tie-in into the gas network — which department of Odesagaz does it
 * (an organization of the installation register: МД, СВП, …), or none: a non-standard
 * connection with more capacity may need no tie-in. One valid per application, after the valid
 * technical conditions and a contract with the customer. The day it is entered is kept; the
 * scheme's and the form N's scans may come at once, the act of the connection service — only
 * once the tie-in was done (the date of the work order).
 */
export const TIE_IN_FILE_KINDS = ['scheme', 'formN', 'act'] as const;
export type TieInFileKind = (typeof TIE_IN_FILE_KINDS)[number];

/** «Без врізання»: in place of the organization's id. */
export const NO_TIE_IN = 'NONE';

/** Only a non-standard connection with more capacity may go without a tie-in. */
export const tieInOptional = (connectionType: ConnectionType | null | undefined) =>
  connectionType === 'NON_STANDARD_CAPACITY';

const emptyToNull = (value: unknown) =>
  value === undefined || (typeof value === 'string' && value.trim() === '') ? null : value;

const fields = {
  /** The organization's id, or «NONE» — without a tie-in. */
  organizationId: z
    .string('Оберіть, хто виконує врізання')
    .regex(/^([a-f\d]{24}|NONE)$/i, 'Оберіть, хто виконує врізання'),
  /** The day of the tie-in (the work order); empty until it is done. */
  tieInDate: z.preprocess(emptyToNull, z.iso.date('Вкажіть коректну дату').nullable()),
};

export const createTieInSchema = z.object(fields).strict();
/** Changes the tie-in the user saw (`version`); the fields as in a new one. */
export const updateTieInSchema = z
  .object({ ...fields, version: z.number('Відсутня версія документа').int().min(1) })
  .strict();

export type CreateTieInInput = z.input<typeof createTieInSchema>;
export type CreateTieInData = z.output<typeof createTieInSchema>;
export type UpdateTieInInput = z.input<typeof updateTieInSchema>;
export type UpdateTieInData = z.output<typeof updateTieInSchema>;

type Person = { id: string; fullName: string };

export type TieInDto = {
  id: string;
  applicationId: string;
  /** Who does it: the names as chosen; null — without a tie-in. */
  organization: { id: string; name: string; shortName: string } | null;
  tieInDate: string | null;
  /** The day it was entered (Kyiv). */
  enteredDate: string;
  scheme: ScanDto | null;
  formN: ScanDto | null;
  /** The act of the connection service: only once the tie-in date is there. */
  act: ScanDto | null;
  cancellation: { reason: string; at: string; by: Person } | null;
  createdBy: Person;
  createdAt: string;
  version: number;
};
