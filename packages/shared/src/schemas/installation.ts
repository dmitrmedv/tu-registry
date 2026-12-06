import { z } from 'zod';
import { addCalendarDays } from '../dates';
import { type ConnectionType, INSTALLATION_KINDS, type InstallationKind } from '../enums';
import { workDaysField } from './subcontract';

/**
 * «Монтаж» (agreed 2026-12-02): the works done by Odesagaz's own fitters — an organization of the
 * register (МД, СВП, …). One valid of each kind per application (the external networks first,
 * the internal ones asked for later), after the valid technical conditions and a
 * contract with the customer. Its kind: the external or the internal networks (a standard, a
 * non-standard connection or one with more capacity), a reconstruction for a reconstruction.
 * The external networks (and a reconstruction) are a subcontractor's or the fitters', not both.
 * The term of the works is the date the project documents were handed over + the days for
 * them, in calendar days; 30 days unless typed otherwise.
 */
export const INSTALLATION_DEFAULT_DAYS = 30;

/** The kinds open to an installation by the valid TU's connection and a subcontract in force. */
export function installationKindsFor(
  connectionType: ConnectionType,
  subcontractInForce: boolean,
): InstallationKind[] {
  if (connectionType === 'RECONSTRUCTION') return subcontractInForce ? [] : ['RECONSTRUCTION'];
  return subcontractInForce ? ['INTERNAL'] : ['EXTERNAL', 'INTERNAL'];
}

/** The kinds a subcontractor does instead: not two contractors for one network. */
export const kindExcludesSubcontract = (kind: InstallationKind) => kind !== 'INTERNAL';

export const installationDueDate = (transferDate: string, workDays: number) =>
  addCalendarDays(transferDate, workDays);

const objectId = (message: string) => z.string(message).regex(/^[a-f\d]{24}$/i, message);

const fields = {
  kind: z.enum(INSTALLATION_KINDS, 'Оберіть вид монтажу'),
  organizationId: objectId('Оберіть монтажну організацію'),
  /** The day the project documents were handed to the fitters. */
  transferDate: z.iso.date('Вкажіть дату передачі проєктної документації'),
  /** From the register of the people responsible for the works. */
  supervisorId: objectId('Оберіть відповідальну особу'),
  workDays: workDaysField,
};

export const createInstallationSchema = z.object(fields).strict();
/** Changes the installation the user saw (`version`); the fields as in a new one. */
export const updateInstallationSchema = z
  .object({ ...fields, version: z.number('Відсутня версія документа').int().min(1) })
  .strict();

export type CreateInstallationInput = z.input<typeof createInstallationSchema>;
export type CreateInstallationData = z.output<typeof createInstallationSchema>;
export type UpdateInstallationInput = z.input<typeof updateInstallationSchema>;
export type UpdateInstallationData = z.output<typeof updateInstallationSchema>;

type Person = { id: string; fullName: string };

export type InstallationDto = {
  id: string;
  applicationId: string;
  kind: InstallationKind;
  /** The organization: the names as the installation was made (or last changed) with. */
  organization: { id: string; name: string; shortName: string };
  transferDate: string;
  /** The responsible person: the name as the installation was made (or last changed) with. */
  supervisor: Person;
  workDays: number;
  /** The transfer date + the days for the works. */
  dueDate: string;
  /** Calendar days past the term (Kyiv today), 0 within it; 0 for a cancelled one. */
  overdueDays: number;
  cancellation: { reason: string; at: string; by: Person } | null;
  createdBy: Person;
  createdAt: string;
  version: number;
};
