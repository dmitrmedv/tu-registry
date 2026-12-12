import { type DesignOrganizationDto, isLicenseExpired } from '@tu-registry/shared';
import { formatCalendarDate } from '@/shared/lib/format';

export const licenseExpiredText = (row: DesignOrganizationDto) =>
  `ліцензія закінчилась ${formatCalendarDate(row.licenseValidUntil)}`;

/**
 * The project's choice (2026-12-12): every organization of the register; one whose license ran
 * out before `today` (Kyiv) is shown but cannot be chosen, unless it is the project's own.
 */
export function designOrganizationOptions(
  rows: DesignOrganizationDto[],
  today: string,
  currentId: string | null,
) {
  return rows.map((row) => {
    const expired = isLicenseExpired(row.licenseValidUntil, today);
    return {
      value: row.id,
      label: expired ? `${row.name} (${licenseExpiredText(row)})` : row.name,
      disabled: expired && row.id !== currentId,
    };
  });
}
