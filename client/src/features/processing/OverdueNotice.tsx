import type { UseFormRegisterReturn } from 'react-hook-form';
import { useCurrentUser } from '@/features/auth';
import { formatCalendarDate } from '@/shared/lib/format';
import { Alert, TextAreaField } from '@/shared/ui';

import type { OverdueKind } from './useOverdue';

type Props = {
  kind: OverdueKind;
  /** Known ahead (useOverdueDue). */
  dueDate: string | null;
  /** The server's refusal of an engineer's save (409 DEADLINE_EXPIRED). */
  refusal: string | null;
  /** The server asked for the reason (its message). */
  reasonError?: string;
  reason: UseFormRegisterReturn<'overdueReason'>;
};

/**
 * Past the term: a ВТВ engineer is told the save is not possible; the head of the ВТВ (and
 * others) gives the reason, kept with the document.
 */
export function OverdueNotice({ kind, dueDate, refusal, reasonError, reason }: Props) {
  const user = useCurrentUser();
  if (!dueDate && !refusal && !reasonError) return null;
  const what = kind === 'response' ? 'надання відповіді' : 'видачі ТУ';
  const missed = dueDate ? `Строк ${what} минув ${formatCalendarDate(dueDate)}.` : null;
  if (user.role === 'ENGINEER') {
    return (
      <Alert variant="error">
        {refusal ?? `${missed} Зберегти може лише начальник ВТВ із зазначенням причини.`}
      </Alert>
    );
  }
  return (
    <>
      {missed && <Alert variant="warning">{missed} Вкажіть причину прострочення.</Alert>}
      <TextAreaField
        label="Причина прострочення"
        autoGrow
        rows={2}
        error={reasonError}
        {...reason}
      />
    </>
  );
}
