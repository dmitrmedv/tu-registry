import { dayOffMessage, formatRegNumber, isWorkingDate } from '@tu-registry/shared';
import { ApiError } from '../../utils/ApiError';
import { kyivToday, toIsoDate } from '../../utils/kyivDate';
import type { ApplicationDocument } from '../applications/application.dto';
import { CalendarDay } from '../calendar/calendarDay.model';
import { departmentCode } from '../departments/department.service';
import { Engineer } from '../engineers/engineer.model';

/** A 400 against one form field, in the shape the forms read. */
export function fieldError(field: string, message: string) {
  return new ApiError(400, 'VALIDATION_ERROR', message, {
    formErrors: [],
    fieldErrors: { [field]: [message] },
  });
}

export async function regNumberOf(app: ApplicationDocument) {
  return formatRegNumber(app.regYear, app.regSeq, await departmentCode(app.department));
}

/** A date the user picks: on a working day by the administrator's calendar (2026-11-22). */
export async function assertWorkingDate(field: string, isoDate: string) {
  const exception = await CalendarDay.findById(isoDate).select('kind').lean();
  if (!isWorkingDate(isoDate, exception?.kind)) throw fieldError(field, dayOffMessage(isoDate));
}

/**
 * Documents are dated between the registration and today (Kyiv), on a working day unless
 * `anyDay` — a customer's payment may be made on a day off (2026-11-26).
 */
export async function assertDocumentDate(
  app: ApplicationDocument,
  field: string,
  isoDate: string,
  label: string,
  { anyDay = false }: { anyDay?: boolean } = {},
) {
  const regDate = toIsoDate(app.regDate);
  if (isoDate < regDate) {
    throw fieldError(
      field,
      `${label} не може бути раніше дати реєстрації заяви (${regDate.split('-').reverse().join('.')})`,
    );
  }
  if (isoDate > kyivToday().iso) throw fieldError(field, `${label} не може бути в майбутньому`);
  if (!anyDay) await assertWorkingDate(field, isoDate);
}

/**
 * An active engineer of the application's department. `keep`: the engineer already chosen,
 * who stays valid after deactivation (editing other fields must not force a change).
 */
export async function resolveEngineer(app: ApplicationDocument, id: string, keep?: string) {
  const engineer = await Engineer.findById(id).lean();
  if (!engineer || engineer.department !== app.department) {
    throw fieldError('engineer', 'Оберіть інженера управління заяви');
  }
  if (!engineer.isActive && String(engineer._id) !== keep) {
    throw fieldError('engineer', 'Інженера деактивовано: оберіть іншого');
  }
  return engineer;
}

/**
 * Who a response or the TU are written to (2026-12-19, responses 2026-12-26): the application's
 * executor, kept even when deactivated since. `requested` counts only for an application nobody
 * is assigned to (older clients); without either the document waits for the assignment.
 * `written` — «ТУ записуються», the message's subject.
 */
export async function executorOf(
  app: ApplicationDocument,
  requested: string | undefined,
  written: string,
) {
  const assigned = app.assignment?.engineerId ? String(app.assignment.engineerId) : null;
  if (assigned) return resolveEngineer(app, assigned, assigned);
  if (requested) return resolveEngineer(app, requested);
  throw new ApiError(
    409,
    'NOT_ASSIGNED',
    `Виконавця заяви не призначено: ${written} на виконавця, тож спершу призначте його в картці заяви.`,
  );
}
