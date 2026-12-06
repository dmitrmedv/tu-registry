import { z } from 'zod';

/**
 * The register «Відповідальні за монтаж» (2026-12-02): the installation organizations of
 * Odesagaz (МД, СВП, …) and the people responsible for the works in each («СВП — Людковський
 * В.О.»). One for all departments, changed by an admin; deactivated, never deleted — an
 * installation keeps the names it was made with.
 */
export const SUPERVISOR_NAME_MAX = 150;
export const ORGANIZATION_NAME_MAX = 150;
export const ORGANIZATION_SHORT_NAME_MAX = 20;

const objectId = (message: string) => z.string(message).regex(/^[a-f\d]{24}$/i, message);

const organizationFields = {
  name: z
    .string('Вкажіть назву')
    .trim()
    .min(1, 'Вкажіть назву')
    .max(ORGANIZATION_NAME_MAX, `Назва: не більше ${ORGANIZATION_NAME_MAX} символів`),
  /** «СВП»: where the full name does not fit. */
  shortName: z
    .string('Вкажіть скорочену назву')
    .trim()
    .min(1, 'Вкажіть скорочену назву')
    .max(
      ORGANIZATION_SHORT_NAME_MAX,
      `Скорочена назва: не більше ${ORGANIZATION_SHORT_NAME_MAX} символів`,
    ),
};

export const createInstallationOrganizationSchema = z.object(organizationFields).strict();
/** The names or the status. */
export const updateInstallationOrganizationSchema = z
  .object({ ...organizationFields, isActive: z.boolean() })
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, 'Немає змін для збереження');

export type CreateInstallationOrganizationInput = z.input<
  typeof createInstallationOrganizationSchema
>;
export type CreateInstallationOrganizationData = z.output<
  typeof createInstallationOrganizationSchema
>;
export type UpdateInstallationOrganizationInput = z.input<
  typeof updateInstallationOrganizationSchema
>;
export type UpdateInstallationOrganizationData = z.output<
  typeof updateInstallationOrganizationSchema
>;

export type InstallationOrganizationDto = {
  id: string;
  name: string;
  shortName: string;
  isActive: boolean;
};

const fullName = z
  .string('Вкажіть ПІБ')
  .trim()
  .min(1, 'Вкажіть ПІБ')
  .max(SUPERVISOR_NAME_MAX, `ПІБ: не більше ${SUPERVISOR_NAME_MAX} символів`);

/** A person of an organization of the register. */
export const createSupervisorSchema = z
  .object({ organizationId: objectId('Оберіть монтажну організацію'), fullName })
  .strict();
/** The name or the status. */
export const updateSupervisorSchema = z
  .object({ fullName, isActive: z.boolean() })
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, 'Немає змін для збереження');

export type CreateSupervisorInput = z.input<typeof createSupervisorSchema>;
export type CreateSupervisorData = z.output<typeof createSupervisorSchema>;
export type UpdateSupervisorInput = z.input<typeof updateSupervisorSchema>;
export type UpdateSupervisorData = z.output<typeof updateSupervisorSchema>;

export type SupervisorDto = {
  id: string;
  organizationId: string;
  fullName: string;
  isActive: boolean;
};
