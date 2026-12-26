import type { ApplicationDto } from '@tu-registry/shared';
import { useCurrentUser } from '@/features/auth';
import { useProcessing } from './queries';

export type OverdueKind = 'response' | 'tu';

/**
 * The last day of the term a document dated `date` would miss, as far as the card knows it
 * (decision 104, stage 3, 2026-12-19): the TU's clock unless it is paused; the response's term
 * for a first response only. The server judges every save; this warns before it. `savedDate`:
 * the document's own date when editing — unchanged, it is not judged again.
 */
export function useOverdueDue(
  app: ApplicationDto,
  kind: OverdueKind,
  date: string,
  savedDate?: string,
) {
  const { data } = useProcessing(app.id);
  if (!data?.deadlines.tracked || !date || date === savedDate) return null;
  const term = kind === 'tu' ? data.deadlines.tu : data.deadlines.response;
  if (!term?.dueDate || term.paused) return null;
  // A later response is judged by the TU clock on the server: no warning ahead.
  if (kind === 'response' && (savedDate !== undefined || term.done)) return null;
  return date > term.dueDate ? term.dueDate : null;
}

/**
 * The last day for the application's first response, 5 working days from the registration
 * (shown in its window, 2026-12-26); null once one is given, or without a tracked term. A later
 * response is judged by the TU's clock, so it has no day of its own to show.
 */
export function useResponseDueDate(app: ApplicationDto) {
  const { data } = useProcessing(app.id);
  const term = data?.deadlines.response;
  return data?.deadlines.tracked && term && !term.done ? term.dueDate : null;
}

/** A ВТВ engineer cannot save past the term: the button waits for another date. */
export function useOverdueBlocked(dueDate: string | null, refusal: string | null) {
  const user = useCurrentUser();
  return user.role === 'ENGINEER' && (dueDate !== null || refusal !== null);
}
