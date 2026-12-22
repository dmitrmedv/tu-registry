import type { DeadlineDto } from '@tu-registry/shared';
import { formatCalendarDate } from '@/shared/lib/format';

/**
 * The warning before the end of the TU's term (decision 104, stage 5, 2026-12-19), as people
 * read it: «Залишилось 2 роб. дн. …», or the last day.
 */
export function tuWarningText(tu: Pick<DeadlineDto, 'remaining' | 'dueDate'>) {
  const due = tu.dueDate ? ` (до ${formatCalendarDate(tu.dueDate)})` : '';
  return tu.remaining === 0
    ? `Сьогодні останній день строку видачі ТУ${due}`
    : `До кінця строку видачі ТУ ${tu.remaining} роб. дн.${due}`;
}
