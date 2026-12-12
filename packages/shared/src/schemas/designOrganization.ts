import { z } from 'zod';
import { PROJECT_ORGANIZATION_MAX } from './project';

/**
 * The register of design organizations (agreed 2026-12-12): who makes the connection projects,
 * with the date their license runs to. Changed by an admin only. One whose license ran out
 * before today (Kyiv) cannot be chosen anew; a project keeps the name it was entered with.
 */
const fields = {
  name: z
    .string('Вкажіть назву')
    .trim()
    .min(1, 'Вкажіть назву')
    .max(PROJECT_ORGANIZATION_MAX, `Назва: не більше ${PROJECT_ORGANIZATION_MAX} символів`),
  /** The last day the license is valid, a calendar date. */
  licenseValidUntil: z.iso.date('Вкажіть строк дії ліцензії'),
};

export const createDesignOrganizationSchema = z.object(fields).strict();
export const updateDesignOrganizationSchema = z
  .object(fields)
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, 'Немає змін для збереження');

export type CreateDesignOrganizationInput = z.input<typeof createDesignOrganizationSchema>;
export type CreateDesignOrganizationData = z.output<typeof createDesignOrganizationSchema>;
export type UpdateDesignOrganizationInput = z.input<typeof updateDesignOrganizationSchema>;
export type UpdateDesignOrganizationData = z.output<typeof updateDesignOrganizationSchema>;

export type DesignOrganizationDto = { id: string; name: string; licenseValidUntil: string };

/** The license ran out: its last day is before `today` (both "YYYY-MM-DD", Kyiv). */
export const isLicenseExpired = (licenseValidUntil: string, today: string) =>
  licenseValidUntil < today;

/** The license date put in for the organizations taken from the projects (2026-12-12). */
export const INITIAL_LICENSE_VALID_UNTIL = '2030-12-31';
