import { RESPONSE_DEADLINE_DAYS, TU_DEADLINE_DAYS } from '@tu-registry/shared';
import mongoose from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { fromIsoDate, kyivToday, toIsoDate } from '../../utils/kyivDate';
import type { Actor } from '../applications/application.access';
import type { ApplicationDocument } from '../applications/application.dto';
import { loadExceptions } from '../calendar/calendar.service';
import { addWorkingDays, clockPauses, countWorkingDays, tuClock } from '../calendar/workingDays';
import { fieldError } from '../documents/document.rules';
import { ApplicationResponse } from '../responses/response.model';
import { TechnicalConditions } from '../technicalConditions/technicalConditions.model';
import { deadlinesTracked } from './deadlinesTracked';

const formatDate = (iso: string) => iso.split('-').reverse().join('.');

/**
 * Whether a response or TU dated `date` is past its term (decision 104, stage 3, 2026-12-19),
 * judged by the document's date. The first response in force has 5 working days from the
 * registration; a later one and the TU — the TU clock with its pauses. `excludeId`: the
 * document being changed. Returns the last day of the term when overdue, else null.
 */
async function overdueSince(
  app: ApplicationDocument,
  kind: 'response' | 'tu',
  date: string,
  excludeId?: string,
) {
  if (!deadlinesTracked(app.regDate)) return null;
  const regDate = toIsoDate(app.regDate);
  const responses = await ApplicationResponse.find(
    {
      applicationId: app._id,
      cancellation: mongoose.trusted({ $exists: false }),
      ...(excludeId && { _id: mongoose.trusted({ $ne: new mongoose.Types.ObjectId(excludeId) }) }),
    },
    { responseDate: 1, documentsReceivedAt: 1 },
  ).lean();
  const exceptions = await loadExceptions(regDate);
  const first = kind === 'response' && !responses.some((r) => toIsoDate(r.responseDate) <= date);
  if (first) {
    if (countWorkingDays(regDate, date, exceptions) <= RESPONSE_DEADLINE_DAYS) return null;
    return addWorkingDays(regDate, RESPONSE_DEADLINE_DAYS, exceptions);
  }
  // Only what came before the document's day can pause it.
  const clock = tuClock(
    {
      regDate,
      responses: clockPauses(responses.filter((r) => toIsoDate(r.responseDate) < date)),
      doneOn: date,
      norm: TU_DEADLINE_DAYS,
      today: kyivToday().iso,
    },
    exceptions,
  );
  return clock.overdueBy > 0 ? clock.dueDate : null;
}

/**
 * The last day of the TU term if the customer clarified the data of this response on `date`
 * (2026-12-27); null when it is not counted: TU prepared, an application from before the terms,
 * another response still waiting.
 */
export async function tuDueIfClarified(app: ApplicationDocument, responseId: string, date: string) {
  if (!deadlinesTracked(app.regDate)) return null;
  const inForce = {
    applicationId: app._id,
    cancellation: mongoose.trusted({ $exists: false }),
  };
  const prepared = { ...inForce, preparedDate: mongoose.trusted({ $ne: null }) };
  if (await TechnicalConditions.exists(prepared)) return null;
  const responses = await ApplicationResponse.find(inForce, {
    responseDate: 1,
    documentsReceivedAt: 1,
  }).lean();
  const regDate = toIsoDate(app.regDate);
  return tuClock(
    {
      regDate,
      responses: clockPauses(
        responses.map((r) =>
          String(r._id) === responseId ? { ...r, documentsReceivedAt: fromIsoDate(date) } : r,
        ),
      ),
      doneOn: null,
      norm: TU_DEADLINE_DAYS,
      today: kyivToday().iso,
    },
    await loadExceptions(regDate),
  ).dueDate;
}

/**
 * A document past its term: a ВТВ engineer cannot save it (409 DEADLINE_EXPIRED); anyone else —
 * the head of the ВТВ, an administrator — only with the reason, which is returned to be kept.
 * In time: null (a reason given anyway is not kept).
 */
export async function overdueReasonFor(
  app: ApplicationDocument,
  kind: 'response' | 'tu',
  date: string,
  reason: string | null | undefined,
  actor: Pick<Actor, 'role'>,
  excludeId?: string,
): Promise<string | null> {
  const due = await overdueSince(app, kind, date, excludeId);
  if (!due) return null;
  const what = kind === 'response' ? 'надання відповіді' : 'видачі ТУ';
  if (actor.role === 'ENGINEER') {
    throw new ApiError(
      409,
      'DEADLINE_EXPIRED',
      `Строк ${what} минув ${formatDate(due)}: зберегти може лише начальник ВТВ із зазначенням причини`,
      { dueDate: due },
    );
  }
  if (!reason) {
    throw fieldError(
      'overdueReason',
      `Строк ${what} минув ${formatDate(due)}: вкажіть причину прострочення`,
    );
  }
  return reason;
}
