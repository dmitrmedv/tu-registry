import {
  type CancelDocumentInput,
  canCreateResponses,
  type ClarificationDto,
  type ClarificationMethod,
  type CreateResponseInput,
  marksResponseDelivery,
  type ResponseDto,
  type UpdateResponseInput,
} from '@tu-registry/shared';
import mongoose, { type ClientSession } from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { clock } from '../../utils/clock';
import { fromIsoDate, kyivToday, toIsoDate } from '../../utils/kyivDate';
import type { Actor } from '../applications/application.access';
import type { ApplicationDocument } from '../applications/application.dto';
import { loadApplication, loadEditableApplication } from '../applications/application.edit.service';
import { type RequestContext, recordAccessDenied } from '../audit/audit.service';
import { loadExceptions } from '../calendar/calendar.service';
import { countWorkingDays } from '../calendar/workingDays';
import {
  type DocumentRecord,
  documentDtoParts,
  documentFileIds,
  type WithWordDocument,
  wordDocumentDtos,
  wordDocumentFiles,
} from '../documents/document.dto';
import {
  assertDocumentDate,
  executorOf,
  fieldError,
  resolveEngineer,
} from '../documents/document.rules';
import {
  auditDocument,
  cancelDocument,
  type DocumentKind,
  loadChangeable,
  loadDocument,
  changeDocuments,
  restoreDocument,
  updateSeen,
  versionConflict,
} from '../documents/document.service';
import { findUserSummaries } from '../users/user.service';
import { overdueReasonFor, tuDueIfClarified } from '../processing/overdue';
import { deleteScanFile, deleteStoredFile } from '../scans/scan.storage';
import { yearOf } from '../documents/yearNumbering';
import { ApplicationResponse } from './response.model';
import { isWholeNumber, responseNumbering } from './response.numbering';

type ClarificationRecord = {
  method?: ClarificationMethod | null;
  incomingNumber?: string | null;
  date: Date;
  note?: string | null;
  enteredAt?: Date | null;
};

export type ResponseRecord = DocumentRecord &
  WithWordDocument & {
    description?: string | null;
    outgoingNumber: string;
    responseDate: Date;
    documentsReceivedAt?: Date | null;
    clarificationMethod?: ClarificationMethod | null;
    incomingNumber?: string | null;
    clarificationNote?: string | null;
    clarificationEnteredAt?: Date | null;
    cancelledClarifications?: (ClarificationRecord & {
      cancellation: { reason: string; at: Date; by: mongoose.Types.ObjectId };
    })[];
    emailSentAt?: Date | null;
    emailSentTo?: string | null;
    handedOverAt?: Date | null;
  };

const isoOrNull = (date: Date | null | undefined) => (date ? toIsoDate(date) : null);

/** The dates of a response's own events: none before the response, none in the future. */
const RESPONSE_DATES = {
  documentsReceivedAt: {
    // Its name in the clarification (2026-12-27).
    input: 'date',
    future: 'Дата уточнення не може бути в майбутньому',
    early: 'Уточнення не може бути раніше дати відповіді',
  },
  emailSentAt: {
    input: 'emailSentAt',
    future: 'Дата надсилання не може бути в майбутньому',
    early: 'Відповідь не можна надіслати раніше її дати',
  },
  handedOverAt: {
    input: 'handedOverAt',
    future: 'Дата отримання не може бути в майбутньому',
    early: 'Відповідь не можна отримати раніше її дати',
  },
} as const;

/**
 * One valid response per application (2026-12-26): the request to the customer lists every
 * remark at once. A wrong one is cancelled first. Applications from before may have several:
 * they stay. Inside a transaction it also holds for simultaneous ones: each change of a document
 * writes the application's summary, so the later is retried and sees the earlier.
 */
async function assertNoValidResponse(app: ApplicationDocument, session?: ClientSession) {
  const taken = await ApplicationResponse.exists({
    applicationId: app._id,
    cancellation: mongoose.trusted({ $exists: false }),
  }).session(session ?? null);
  if (taken) {
    throw new ApiError(
      409,
      'DOCUMENT_TAKEN',
      'На заяву вже надано відповідь: спершу скасуйте її, якщо вона помилкова',
    );
  }
}

export const RESPONSE: DocumentKind<ResponseRecord> = {
  model: ApplicationResponse,
  entityType: 'ApplicationResponse',
  actions: {
    updated: 'RESPONSE_UPDATED',
    cancelled: 'RESPONSE_CANCELLED',
    restored: 'RESPONSE_RESTORED',
  },
  auditDetails: (response) => ({ outgoingNumber: response.outgoingNumber }),
  // May well name the customer or their papers: its text stays out of the audit.
  customerFields: ['description', 'clarificationNote'],
  assertRestorable: assertNoValidResponse,
  history: { kind: 'RESPONSE', number: (response) => response.outgoingNumber },
  messages: {
    notFound: 'Відповідь не знайдено',
    noWordDocument: 'Документ відповіді не знайдено',
    conflict:
      'Відповідь щойно змінив інший користувач. Завантажте актуальні дані й повторіть зміни.',
    cancelled: 'Відповідь скасовано: її не можна змінювати',
    notCancelled: 'Відповідь не скасовано',
  },
};

/** The clarification in force, if any. */
const clarificationOf = (row: ResponseRecord): ClarificationRecord | null =>
  row.documentsReceivedAt
    ? {
        method: row.clarificationMethod,
        incomingNumber: row.incomingNumber,
        date: row.documentsReceivedAt,
        note: row.clarificationNote,
        enteredAt: row.clarificationEnteredAt,
      }
    : null;

const clarificationDto = (row: ClarificationRecord): ClarificationDto => ({
  method: row.method ?? null,
  incomingNumber: row.incomingNumber ?? null,
  date: toIsoDate(row.date),
  note: row.note ?? null,
  enteredAt: row.enteredAt?.toISOString() ?? null,
});

/** Responses with their working days from the registration, by the current calendar. */
async function toDtos(app: ApplicationDocument, rows: ResponseRecord[]): Promise<ResponseDto[]> {
  const regDate = toIsoDate(app.regDate);
  const [exceptions, common, wordDocument, names] = await Promise.all([
    loadExceptions(regDate),
    documentDtoParts(rows),
    wordDocumentDtos(rows),
    findUserSummaries(
      rows.flatMap((row) =>
        (row.cancelledClarifications ?? []).map((item) => String(item.cancellation.by)),
      ),
    ),
  ]);
  return rows.map((row) => ({
    ...common(row),
    outgoingNumber: row.outgoingNumber,
    responseDate: toIsoDate(row.responseDate),
    description: row.description ?? null,
    document: wordDocument(row),
    clarification: row.documentsReceivedAt ? clarificationDto(clarificationOf(row)!) : null,
    cancelledClarifications: (row.cancelledClarifications ?? []).map(
      ({ cancellation: { reason, at, by }, ...item }) => ({
        ...clarificationDto(item),
        cancellation: {
          reason,
          at: at.toISOString(),
          by: { id: String(by), fullName: names.get(String(by))?.fullName ?? '—' },
        },
      }),
    ),
    emailSentAt: isoOrNull(row.emailSentAt),
    emailSentTo: row.emailSentAt ? (row.emailSentTo ?? null) : null,
    handedOverAt: isoOrNull(row.handedOverAt),
    workingDays: countWorkingDays(regDate, toIsoDate(row.responseDate), exceptions),
  }));
}

export async function responseDto(app: ApplicationDocument, responseId: string) {
  return (await toDtos(app, [await loadDocument(RESPONSE, app, responseId)]))[0]!;
}

/** Every response of a visible application, cancelled ones too, in the order given. */
export async function listResponses(applicationId: string, actor: Actor) {
  const app = await loadApplication(applicationId, actor);
  const rows = await ApplicationResponse.find({ applicationId: app._id })
    .sort({ responseDate: 1, createdAt: 1 })
    .lean<ResponseRecord[]>();
  return toDtos(app, rows);
}

/** Simultaneous responses each take the next free number; more at once than this is an error. */
const NUMBER_ATTEMPTS = 20;

/** The number a response dated `date` would get now; reserves nothing. */
export async function nextResponseNumber(applicationId: string, date: string, actor: Actor) {
  const app = await loadEditableApplication(applicationId, actor);
  return { outgoingNumber: await responseNumbering.next(app.department, yearOf(date)) };
}

/** The old register (`importRegister`) does not know the remarks. */
type NewResponse = Omit<CreateResponseInput, 'description'> &
  Partial<Pick<CreateResponseInput, 'description'>>;

export async function createResponse(
  applicationId: string,
  input: NewResponse,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  if (!canCreateResponses(actor.role)) {
    await recordAccessDenied(actor.id, { applicationId, required: 'ENGINEER' }, context);
    throw ApiError.forbidden('Відповідь надає інженер, на якого розписано заяву');
  }
  await assertNoValidResponse(app);
  const { outgoingNumber: typed, responseDate, description } = input;
  const year = yearOf(responseDate);
  await assertDocumentDate(app, 'responseDate', responseDate, 'Дата відповіді');
  if (typed && isWholeNumber(typed)) {
    await responseNumbering.assertFree(app.department, year, typed);
  }
  const engineer = await executorOf(app, input.engineer, 'відповідь записується');
  // Past its term: not by an engineer, by the head with the reason (2026-12-19).
  const overdueReason = await overdueReasonFor(
    app,
    'response',
    responseDate,
    input.overdueReason as string | null | undefined,
    actor,
  );
  const save = (outgoingNumber: string) =>
    changeDocuments(app, async (session) => {
      await assertNoValidResponse(app, session);
      const [row] = await ApplicationResponse.create(
        [
          {
            applicationId: app._id,
            outgoingNumber,
            ...(isWholeNumber(outgoingNumber) && { department: app.department, numberYear: year }),
            responseDate: fromIsoDate(responseDate),
            engineer: engineer._id,
            engineerName: engineer.fullName,
            ...(description && { description }),
            ...(overdueReason && { overdueReason }),
            createdBy: actor.id,
          },
        ],
        { session },
      );
      return row!;
    });
  let created: Awaited<ReturnType<typeof save>> | undefined;
  for (let attempt = 1; !created; attempt += 1) {
    // Not typed: the smallest free one (2026-12-26).
    const number = typed ?? (await responseNumbering.next(app.department, year));
    try {
      created = await save(number);
    } catch (error) {
      if (!responseNumbering.isTaken(error)) throw error;
      // Taken a moment ago: a typed number is the user's to change, ours is taken anew.
      if (typed || attempt === NUMBER_ATTEMPTS) throw responseNumbering.takenError(number, year);
    }
  }
  const record = created.toObject() as unknown as ResponseRecord;
  await auditDocument(RESPONSE, 'RESPONSE_CREATED', actor, app, record, context, {
    responseDate,
  });
  return responseDto(app, String(created._id));
}

export async function updateResponse(
  applicationId: string,
  responseId: string,
  input: UpdateResponseInput,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const delivery = [input.emailSentAt, input.emailSentTo, input.handedOverAt];
  if (delivery.some((value) => value !== undefined) && !marksResponseDelivery(actor.role)) {
    await recordAccessDenied(actor.id, { applicationId, required: 'USER' }, context);
    throw ApiError.forbidden('Статус відповіді вносить реєстратор: він повідомляє замовника');
  }
  // Deleted for good by an admin only, as the documents are; others cancel it.
  if (input.clarification === null && actor.role !== 'ADMIN') {
    await recordAccessDenied(actor.id, { applicationId, required: 'ADMIN' }, context);
    throw ApiError.forbidden('Видалити уточнення може лише адміністратор: скасуйте його');
  }
  const current = await loadChangeable(RESPONSE, app, responseId, input.version);
  const was = {
    outgoingNumber: current.outgoingNumber,
    responseDate: toIsoDate(current.responseDate),
    engineer: current.engineerName,
    description: current.description ?? null,
    documentsReceivedAt: isoOrNull(current.documentsReceivedAt),
    clarificationMethod: current.clarificationMethod ?? null,
    incomingNumber: current.incomingNumber ?? null,
    clarificationNote: current.clarificationNote ?? null,
    emailSentAt: isoOrNull(current.emailSentAt),
    emailSentTo: current.emailSentAt ? (current.emailSentTo ?? null) : null,
    handedOverAt: isoOrNull(current.handedOverAt),
    overdueReason: current.overdueReason ?? null,
  };
  const given = <T>(value: T | undefined, before: T) => (value === undefined ? before : value);
  // Entered, corrected or deleted as a whole (2026-12-27).
  const clarified = input.clarification;
  const next = {
    outgoingNumber: input.outgoingNumber ?? was.outgoingNumber,
    responseDate: input.responseDate ?? was.responseDate,
    engineer: was.engineer,
    description: input.description ?? was.description,
    documentsReceivedAt:
      clarified === undefined ? was.documentsReceivedAt : (clarified?.date ?? null),
    clarificationMethod:
      clarified === undefined ? was.clarificationMethod : (clarified?.method ?? null),
    incomingNumber:
      clarified === undefined ? was.incomingNumber : (clarified?.incomingNumber ?? null),
    clarificationNote: clarified === undefined ? was.clarificationNote : (clarified?.note ?? null),
    emailSentAt: given(input.emailSentAt, was.emailSentAt),
    // Cleared with its date; a new date comes with its address (the schema asks for both).
    emailSentTo:
      input.emailSentAt === null ? null : given(input.emailSentTo ?? undefined, was.emailSentTo),
    handedOverAt: given(input.handedOverAt, was.handedOverAt),
    overdueReason: was.overdueReason,
  };

  if (next.responseDate !== was.responseDate) {
    await assertDocumentDate(app, 'responseDate', next.responseDate, 'Дата відповіді');
  }
  for (const field of Object.keys(RESPONSE_DATES) as (keyof typeof RESPONSE_DATES)[]) {
    const date = next[field];
    if (!date) continue;
    if (date !== was[field] && date > kyivToday().iso) {
      throw fieldError(RESPONSE_DATES[field].input, RESPONSE_DATES[field].future);
    }
    if (date < next.responseDate) {
      const sent = field === 'documentsReceivedAt' ? clarified : input[field];
      throw fieldError(
        sent ? RESPONSE_DATES[field].input : 'responseDate',
        RESPONSE_DATES[field].early,
      );
    }
  }
  if (next.responseDate !== was.responseDate) {
    // A new date is judged again against the term (2026-12-19).
    next.overdueReason = await overdueReasonFor(
      app,
      'response',
      next.responseDate,
      input.overdueReason as string | null | undefined,
      actor,
      responseId,
    );
  }
  // Only to an address the application has (the main or the other one) at the time.
  if (next.emailSentTo && next.emailSentTo !== was.emailSentTo) {
    const addresses = [app.email, ...(app.extraEmails ?? [])].filter(Boolean);
    if (!addresses.includes(next.emailSentTo)) {
      throw fieldError('emailSentTo', 'Цієї адреси немає в заяві');
    }
  }

  const $set: Record<string, unknown> = { updatedBy: actor.id };
  if (input.engineer && input.engineer !== String(current.engineer)) {
    const engineer = await resolveEngineer(app, input.engineer, String(current.engineer));
    next.engineer = engineer.fullName;
    $set.engineer = engineer._id;
    $set.engineerName = engineer.fullName;
  }
  const changes = (Object.keys(was) as (keyof typeof was)[])
    .filter((field) => was[field] !== next[field] || (field === 'engineer' && $set.engineer))
    .map((field) => ({ field, from: was[field], to: next[field] }));
  if (changes.length === 0) return responseDto(app, responseId);

  $set.outgoingNumber = next.outgoingNumber;
  $set.responseDate = fromIsoDate(next.responseDate);
  const $unset: Record<string, 1> = {};
  for (const field of Object.keys(RESPONSE_DATES) as (keyof typeof RESPONSE_DATES)[]) {
    const date = next[field];
    if (date) $set[field] = fromIsoDate(date);
    else $unset[field] = 1;
  }
  for (const field of ['clarificationMethod', 'incomingNumber', 'clarificationNote'] as const) {
    if (next[field]) $set[field] = next[field];
    else $unset[field] = 1;
  }
  // When this day was entered: a late entry is seen beside it.
  if (!next.documentsReceivedAt) $unset.clarificationEnteredAt = 1;
  else if (next.documentsReceivedAt !== was.documentsReceivedAt) {
    $set.clarificationEnteredAt = clock.now();
  }
  if (next.emailSentTo) $set.emailSentTo = next.emailSentTo;
  else $unset.emailSentTo = 1;
  if (next.description) $set.description = next.description;
  if (next.overdueReason) $set.overdueReason = next.overdueReason;
  else $unset.overdueReason = 1;
  // A new number, or a date in another year: free there (2026-12-26). An older number is no part
  // of the numbering.
  const year = yearOf(next.responseDate);
  if (next.outgoingNumber !== was.outgoingNumber || year !== yearOf(was.responseDate)) {
    if (isWholeNumber(next.outgoingNumber)) {
      await responseNumbering.assertFree(app.department, year, next.outgoingNumber, responseId);
      $set.department = app.department;
      $set.numberYear = year;
    } else {
      $unset.numberYear = 1;
    }
  }
  const update: Record<string, unknown> = { $set, $inc: { version: 1 } };
  if (Object.keys($unset).length > 0) update.$unset = $unset;

  try {
    await changeDocuments(app, (session) => updateSeen(RESPONSE, current, update, session));
  } catch (error) {
    if (responseNumbering.isTaken(error)) {
      throw responseNumbering.takenError(next.outgoingNumber, year);
    }
    throw error;
  }
  await auditDocument(
    RESPONSE,
    'RESPONSE_UPDATED',
    actor,
    app,
    { ...current, outgoingNumber: next.outgoingNumber },
    context,
    { changes },
  );
  return responseDto(app, responseId);
}

/**
 * A clarification entered by mistake is cancelled with a reason (2026-12-27): it stays with the
 * response, the TU term is paused again until another is entered.
 */
export async function cancelClarification(
  applicationId: string,
  responseId: string,
  input: CancelDocumentInput,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const current = await loadChangeable(RESPONSE, app, responseId, input.version);
  const clarification = clarificationOf(current);
  if (!clarification) throw new ApiError(409, 'NO_CLARIFICATION', 'Уточнення не внесено');
  const cancellation = { reason: input.reason, at: clock.now(), by: actor.id };
  await changeDocuments(app, (session) =>
    updateSeen(
      RESPONSE,
      current,
      {
        $push: { cancelledClarifications: { ...clarification, cancellation } },
        $unset: {
          documentsReceivedAt: 1,
          clarificationMethod: 1,
          incomingNumber: 1,
          clarificationNote: 1,
          clarificationEnteredAt: 1,
        },
        $set: { updatedBy: actor.id },
        $inc: { version: 1 },
      },
      session,
    ),
  );
  // The reason is free text and may name the customer: it stays with the response only.
  const { method, incomingNumber, date, note } = clarificationDto(clarification);
  const was = {
    documentsReceivedAt: date,
    clarificationMethod: method,
    incomingNumber,
    clarificationNote: note,
  };
  await auditDocument(RESPONSE, 'RESPONSE_UPDATED', actor, app, current, context, {
    changes: Object.entries(was)
      .filter(([, value]) => value !== null)
      .map(([field, value]) => ({ field, from: value, to: null })),
  });
  return responseDto(app, responseId);
}

/** The end of the TU term if the customer clarified the data on `date`; changes nothing. */
export async function clarificationDue(
  applicationId: string,
  responseId: string,
  date: string,
  actor: Actor,
) {
  const app = await loadEditableApplication(applicationId, actor);
  await loadDocument(RESPONSE, app, responseId);
  return { dueDate: await tuDueIfClarified(app, responseId, date) };
}

export async function cancelResponse(
  applicationId: string,
  responseId: string,
  input: CancelDocumentInput,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  await cancelDocument(RESPONSE, app, responseId, input, actor, context);
  return responseDto(app, responseId);
}

export async function restoreResponse(
  applicationId: string,
  responseId: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  await restoreDocument(RESPONSE, app, responseId, version, actor, context);
  return responseDto(app, responseId);
}

/**
 * Admin only (enforced by the route): removes a response entered by mistake, valid or
 * cancelled, with every scan it had. The application's stage and timeline are recomputed in
 * the same transaction; the audit entry keeps the outgoing number only.
 */
export async function deleteResponse(
  applicationId: string,
  responseId: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const current = await loadDocument(RESPONSE, app, responseId);
  if (version !== current.version) throw versionConflict(RESPONSE);
  await changeDocuments(app, async (session) => {
    const { deletedCount } = await ApplicationResponse.deleteOne(
      { _id: current._id, version },
      { session },
    );
    if (deletedCount === 0) throw versionConflict(RESPONSE);
    await auditDocument(RESPONSE, 'RESPONSE_DELETED', actor, app, current, context, {}, session);
  });
  // After the commit: a failed deletion must not lose the files of a still existing response.
  await Promise.all([
    ...documentFileIds([current]).map(deleteScanFile),
    ...wordDocumentFiles([current]).map(({ fileId, type }) => deleteStoredFile(fileId, type)),
  ]);
}
