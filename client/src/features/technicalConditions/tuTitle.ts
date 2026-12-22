import type { TechnicalConditionsDto } from '@tu-registry/shared';
import { formatCalendarDate } from '@/shared/lib/format';

/**
 * «№ 32 від 20.03.2026»; numbered and dated once agreed (2026-12-19), so either may be
 * missing — «(не зареєстровані)» without both.
 */
export function tuTitle(tu: Pick<TechnicalConditionsDto, 'tuNumber' | 'preparedDate'>) {
  const parts = [
    tu.tuNumber ? `№ ${tu.tuNumber}` : null,
    tu.preparedDate ? `від ${formatCalendarDate(tu.preparedDate)}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : '(не зареєстровані)';
}
