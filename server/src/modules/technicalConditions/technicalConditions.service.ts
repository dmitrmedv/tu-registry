import type {
  CancelDocumentInput,
  SetTuPriceData,
  ConnectionPoint,
  ResponsibleParty,
  ConnectionType,
  CreateTechnicalConditionsData,
  GasPressure,
  TechnicalConditionsDto,
  UpdateTechnicalConditionsData,
} from '@tu-registry/shared';
import {
  fullAddress,
  missingConnectionDetails,
  numberingProblem,
  setsTuPrice,
} from '@tu-registry/shared';
import { ApiError } from '../../utils/ApiError';
import { isDuplicateKey } from '../../utils/db';
import { fromIsoDate, toIsoDate } from '../../utils/kyivDate';
import type { Actor } from '../applications/application.access';
import type { ApplicationDocument } from '../applications/application.dto';
import { loadApplication, loadEditableApplication } from '../applications/application.edit.service';
import { recordAccessDenied, type RequestContext } from '../audit/audit.service';
import { loadExceptions } from '../calendar/calendar.service';
import { countWorkingDays } from '../calendar/workingDays';
import { type DocumentRecord, documentDtoParts, documentFileIds } from '../documents/document.dto';
import { assertDocumentDate, fieldError, resolveEngineer } from '../documents/document.rules';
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
import { overdueReasonFor } from '../processing/overdue';
import { deleteScanFile, deleteStoredFile } from '../scans/scan.storage';
import { paymentDtos, paymentFiles } from '../tuPayments/tuPayment.dto';
import { TuPayment } from '../tuPayments/tuPayment.model';
import { findUserSummaries } from '../users/user.service';
import type { ScanRecord } from '../documents/document.dto';
import { TechnicalConditions } from './technicalConditions.model';
import {
  priceDateOf,
  priceFromProtocol,
  samePrice,
  shownPrice,
  tuPriceDto,
  type TuPriceRecord,
} from './technicalConditions.price';
import {
  assertTuNumberFree,
  isTuNumberTaken,
  nextTuNumber,
  tuNumberTaken,
  tuYearOf,
} from './technicalConditions.numbering';

export type TechnicalConditionsRecord = DocumentRecord & {
  tuNumber: string | null;
  preparedDate: Date | null;
  gasFlow: number;
  connectionType: ConnectionType;
  gasPressure: GasPressure;
  connectionPoint: ConnectionPoint;
  customer: string;
  address: string;
  objectName?: string | null;
  functionalPurpose?: string | null;
  capacityLocation?: string | null;
  objectConnectionPoint?: string | null;
  meteringPoint?: string | null;
  /** The conditions as a Word document (2026-12-19). */
  document?: ScanRecord | null;
  projectDeveloper?: ResponsibleParty | null;
  meterInstaller?: ResponsibleParty | null;
  comment?: string | null;
  /** The work of the price protocol and its price (2026-12-21). */
  price?: TuPriceRecord | null;
};

const ALREADY_VALID =
  'У заяви вже є чинні технічні умови. Нові можна внести лише після скасування попередніх.';

export const TECHNICAL_CONDITIONS: DocumentKind<TechnicalConditionsRecord> = {
  model: TechnicalConditions,
  entityType: 'TechnicalConditions',
  actions: { updated: 'TU_UPDATED', cancelled: 'TU_CANCELLED', restored: 'TU_RESTORED' },
  auditDetails: (tu) => ({ tuNumber: tu.tuNumber }),
  // Not numbered yet (2026-12-19): a dash.
  history: { kind: 'TECHNICAL_CONDITIONS', number: (tu) => tu.tuNumber ?? '—' },
  messages: {
    notFound: 'Технічні умови не знайдено',
    conflict:
      'Технічні умови щойно змінив інший користувач. Завантажте актуальні дані й повторіть зміни.',
    cancelled: 'Технічні умови скасовано: їх не можна змінювати',
    notCancelled: 'Технічні умови не скасовано',
    restoreTaken: 'У заяви вже є інші чинні технічні умови: спершу скасуйте їх.',
  },
  onCancel: { active: false },
  onRestore: { active: true },
  // Free text about the customer's case: its values stay out of the audit, as the application's.
  customerFields: ['comment'],
};

const alreadyValid = () => new ApiError(409, 'DOCUMENT_TAKEN', ALREADY_VALID);

/**
 * Who the conditions are written to (2026-12-19): the application's executor, kept even when
 * deactivated since. `requested` counts only for an application nobody is assigned to (older
 * clients); without either the conditions wait for the assignment.
 */
async function executorOf(app: ApplicationDocument, requested: string | undefined) {
  const assigned = app.assignment?.engineerId ? String(app.assignment.engineerId) : null;
  if (assigned) return resolveEngineer(app, assigned, assigned);
  if (requested) return resolveEngineer(app, requested);
  throw new ApiError(
    409,
    'NOT_ASSIGNED',
    'Виконавця заяви не призначено: ТУ записуються на виконавця, тож спершу призначте його в картці заяви.',
  );
}

/** Technical conditions with their working days from the registration (current calendar). */
async function toDtos(
  app: ApplicationDocument,
  rows: TechnicalConditionsRecord[],
): Promise<TechnicalConditionsDto[]> {
  const regDate = toIsoDate(app.regDate);
  const [exceptions, common, payments, uploaders] = await Promise.all([
    loadExceptions(regDate),
    documentDtoParts(rows),
    paymentDtos(app, rows),
    findUserSummaries(rows.map((row) => (row.document ? String(row.document.uploadedBy) : null))),
  ]);
  return rows.map((row) => ({
    ...common(row),
    tuNumber: row.tuNumber,
    preparedDate: row.preparedDate ? toIsoDate(row.preparedDate) : null,
    gasFlow: row.gasFlow,
    connectionType: row.connectionType,
    gasPressure: row.gasPressure,
    connectionPoint: row.connectionPoint,
    customer: row.customer,
    address: row.address,
    objectName: row.objectName ?? null,
    functionalPurpose: row.functionalPurpose ?? null,
    capacityLocation: row.capacityLocation ?? null,
    objectConnectionPoint: row.objectConnectionPoint ?? null,
    meteringPoint: row.meteringPoint ?? null,
    document: row.document
      ? {
          name: row.document.name,
          size: row.document.size,
          uploadedAt: row.document.uploadedAt.toISOString(),
          uploadedBy: {
            id: String(row.document.uploadedBy),
            fullName: uploaders.get(String(row.document.uploadedBy))?.fullName ?? '—',
          },
        }
      : null,
    projectDeveloper: row.projectDeveloper ?? null,
    meterInstaller: row.meterInstaller ?? null,
    comment: row.comment ?? null,
    price: tuPriceDto(row.price),
    workingDays: row.preparedDate
      ? countWorkingDays(regDate, toIsoDate(row.preparedDate), exceptions)
      : null,
    payment: payments.get(String(row._id)) ?? null,
  }));
}

export async function technicalConditionsDto(app: ApplicationDocument, id: string) {
  return (await toDtos(app, [await loadDocument(TECHNICAL_CONDITIONS, app, id)]))[0]!;
}

/** Every set of a visible application, cancelled ones too, in the order prepared. */
export async function listTechnicalConditions(applicationId: string, actor: Actor) {
  const app = await loadApplication(applicationId, actor);
  const rows = await TechnicalConditions.find({ applicationId: app._id })
    .sort({ createdAt: 1 })
    .lean<TechnicalConditionsRecord[]>();
  // By the date prepared; one not dated yet (2026-12-19) by when it was made.
  const at = (row: TechnicalConditionsRecord) => (row.preparedDate ?? row.createdAt).getTime();
  return toDtos(
    app,
    rows.sort((a, b) => at(a) - at(b)),
  );
}

export async function createTechnicalConditions(
  applicationId: string,
  input: CreateTechnicalConditionsData,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  if (await TechnicalConditions.exists({ applicationId: app._id, active: true })) {
    throw alreadyValid();
  }
  const engineer = await executorOf(app, input.engineer);
  // Number and date together (the schema), the number free in the date's year (2026-12-19).
  const tuYear = input.tuNumber && input.preparedDate ? tuYearOf(input.preparedDate) : undefined;
  if (tuYear) await assertTuNumberFree(app.department, tuYear, input.tuNumber!);
  // Dated once agreed (2026-12-19): the date and its term are checked only when given.
  let overdueReason: string | null = null;
  if (input.preparedDate) {
    await assertDocumentDate(app, 'preparedDate', input.preparedDate, 'Дата підготовки ТУ');
    // Past its term (the TU clock, with pauses): not by an engineer (2026-12-19).
    overdueReason = await overdueReasonFor(
      app,
      'tu',
      input.preparedDate,
      input.overdueReason,
      actor,
    );
  }
  let created;
  try {
    [created] = await changeDocuments(app, (session) =>
      TechnicalConditions.create(
        [
          {
            ...input,
            gasFlow: input.gasFlow ?? null,
            gasPressure: input.gasPressure ?? null,
            connectionPoint: input.connectionPoint ?? null,
            customer: input.customer ?? app.customer,
            address: input.address ?? fullAddress(app.settlement ?? null, app.objectAddress),
            projectDeveloper: input.projectDeveloper ?? app.projectDeveloper ?? null,
            meterInstaller: input.meterInstaller ?? app.meterInstaller ?? null,
            comment: input.comment ?? null,
            overdueReason: overdueReason ?? undefined,
            applicationId: app._id,
            tuNumber: input.tuNumber ?? null,
            preparedDate: input.preparedDate ? fromIsoDate(input.preparedDate) : null,
            department: app.department,
            tuYear,
            engineer: engineer._id,
            engineerName: engineer.fullName,
            createdBy: actor.id,
          },
        ],
        { session },
      ),
    );
  } catch (error) {
    // Two users adding at once: the index lets one through.
    if (isTuNumberTaken(error)) throw tuNumberTaken(input.tuNumber!, tuYear!);
    if (isDuplicateKey(error)) throw alreadyValid();
    throw error;
  }
  const record = created!.toObject() as unknown as TechnicalConditionsRecord;
  await auditDocument(TECHNICAL_CONDITIONS, 'TU_CREATED', actor, app, record, context, {
    preparedDate: input.preparedDate ?? null,
  });
  return technicalConditionsDto(app, String(created!._id));
}

const PLAIN_FIELDS = [
  'tuNumber',
  'gasFlow',
  'connectionType',
  'gasPressure',
  'connectionPoint',
  'objectName',
  'functionalPurpose',
  'capacityLocation',
  'objectConnectionPoint',
  'meteringPoint',
  'projectDeveloper',
  'meterInstaller',
  'comment',
] as const;

/**
 * The object's name and purpose of the set as it will be: required since 2026-12-16; where the
 * capacity is provided, the connection and metering points since 2026-12-19.
 */
function assertObjectDescription(
  set: Pick<
    TechnicalConditionsRecord,
    | 'objectName'
    | 'functionalPurpose'
    | 'capacityLocation'
    | 'objectConnectionPoint'
    | 'meteringPoint'
  >,
) {
  const missing = (
    [
      ['objectName', 'Вкажіть: назва'],
      ['functionalPurpose', 'Вкажіть: функціональне призначення'],
      ['capacityLocation', 'Вкажіть: місце забезпечення потужності'],
      ['objectConnectionPoint', 'Вкажіть: точка приєднання обʼєкта'],
      ['meteringPoint', 'Вкажіть: прогнозована точка вимірювання'],
    ] as const
  ).filter(([field]) => !set[field]);
  if (missing.length === 0) return;
  throw new ApiError(400, 'VALIDATION_ERROR', missing[0]![1], {
    formErrors: [],
    fieldErrors: Object.fromEntries(missing.map(([field, message]) => [field, [message]])),
  });
}

/**
 * Gas flow, pressure and point of the set as it will be: required, except for a reconstruction
 * (2026-11-26). A change of the type alone may need them, so the whole set is checked.
 */
function assertConnectionDetails(set: Parameters<typeof missingConnectionDetails>[0]) {
  const missing = missingConnectionDetails(set);
  if (missing.length === 0) return;
  throw new ApiError(400, 'VALIDATION_ERROR', missing[0]![1], {
    formErrors: [],
    fieldErrors: Object.fromEntries(missing.map(([field, message]) => [field, [message]])),
  });
}

export async function updateTechnicalConditions(
  applicationId: string,
  id: string,
  input: UpdateTechnicalConditionsData,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const current = await loadChangeable(TECHNICAL_CONDITIONS, app, id, input.version);
  const changes: { field: string; from?: unknown; to?: unknown }[] = [];
  const $set: Record<string, unknown> = { updatedBy: actor.id };

  // Customer data: `auditDocument` keeps its values for the history, out of the audit.
  for (const field of ['customer', 'address', ...PLAIN_FIELDS] as const) {
    const value = input[field];
    if (value !== undefined && value !== (current[field] ?? null)) {
      changes.push({ field, from: current[field] ?? null, to: value });
      $set[field] = value;
    }
  }
  const preparedDate = current.preparedDate ? toIsoDate(current.preparedDate) : null;
  // Given, changed or cleared (2026-12-19): cleared, the conditions are not prepared again.
  if (input.preparedDate !== undefined && input.preparedDate !== preparedDate) {
    if (input.preparedDate) {
      await assertDocumentDate(app, 'preparedDate', input.preparedDate, 'Дата підготовки ТУ');
    }
    changes.push({ field: 'preparedDate', from: preparedDate, to: input.preparedDate });
    $set.preparedDate = input.preparedDate ? fromIsoDate(input.preparedDate) : null;
    // A new date is judged again against the term (2026-12-19).
    const overdueReason = input.preparedDate
      ? await overdueReasonFor(app, 'tu', input.preparedDate, input.overdueReason, actor)
      : null;
    if (overdueReason !== (current.overdueReason ?? null)) {
      changes.push({
        field: 'overdueReason',
        from: current.overdueReason ?? null,
        to: overdueReason,
      });
      $set.overdueReason = overdueReason;
    }
  }
  if (input.engineer && input.engineer !== String(current.engineer)) {
    const engineer = await resolveEngineer(app, input.engineer, String(current.engineer));
    changes.push({ field: 'engineer', from: current.engineerName, to: engineer.fullName });
    $set.engineer = engineer._id;
    $set.engineerName = engineer.fullName;
  }
  if (changes.length === 0) return technicalConditionsDto(app, id);
  // Number and date of the set as it will be: both or neither, the number free (2026-12-19).
  const tuNumber = ('tuNumber' in $set ? $set.tuNumber : current.tuNumber) as string | null;
  const date = 'preparedDate' in $set ? (input.preparedDate ?? null) : preparedDate;
  const problem = numberingProblem({ tuNumber, preparedDate: date });
  if (problem) throw fieldError(problem[0], problem[1]);
  const tuYear = tuNumber && date ? tuYearOf(date) : undefined;
  if (tuYear) await assertTuNumberFree(app.department, tuYear, tuNumber!, id);
  $set.department = app.department;
  $set.tuYear = tuYear ?? null;
  assertConnectionDetails({ ...current, ...$set });
  // An older set gets them with its first change.
  assertObjectDescription({ ...current, ...$set });

  try {
    await changeDocuments(app, (session) =>
      updateSeen(TECHNICAL_CONDITIONS, current, { $set, $inc: { version: 1 } }, session),
    );
  } catch (error) {
    if (isTuNumberTaken(error)) throw tuNumberTaken(tuNumber!, tuYear!);
    throw error;
  }
  await auditDocument(
    TECHNICAL_CONDITIONS,
    'TU_UPDATED',
    actor,
    app,
    { ...current, tuNumber: input.tuNumber ?? current.tuNumber },
    context,
    { changes },
  );
  return technicalConditionsDto(app, id);
}

export async function cancelTechnicalConditions(
  applicationId: string,
  id: string,
  input: CancelDocumentInput,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  await cancelDocument(TECHNICAL_CONDITIONS, app, id, input, actor, context);
  return technicalConditionsDto(app, id);
}

export async function restoreTechnicalConditions(
  applicationId: string,
  id: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  await restoreDocument(TECHNICAL_CONDITIONS, app, id, version, actor, context);
  return technicalConditionsDto(app, id);
}

/**
 * For good, by an admin only (agreed 2026-11-19), like a response: the conditions, their
 * payment and every scan of both. The payment goes with them — it cannot stand without them;
 * its invoice number stays in the audit entry.
 */
export async function deleteTechnicalConditions(
  applicationId: string,
  id: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const current = await loadDocument(TECHNICAL_CONDITIONS, app, id);
  if (version !== current.version) throw versionConflict(TECHNICAL_CONDITIONS);
  const payment = await TuPayment.findOne({ technicalConditionsId: current._id }).lean();
  await changeDocuments(app, async (session) => {
    const { deletedCount } = await TechnicalConditions.deleteOne(
      { _id: current._id, version },
      { session },
    );
    if (deletedCount === 0) throw versionConflict(TECHNICAL_CONDITIONS);
    if (payment) await TuPayment.deleteOne({ _id: payment._id }, { session });
    await auditDocument(
      TECHNICAL_CONDITIONS,
      'TU_DELETED',
      actor,
      app,
      current,
      context,
      payment ? { paymentInvoiceNumber: payment.invoiceNumber } : {},
      session,
    );
  });
  // After the commit: a failed deletion must not lose the files of conditions still in place.
  await Promise.all([
    ...documentFileIds([current]).map(deleteScanFile),
    ...(current.document ? [deleteStoredFile(current.document.fileId, 'docx')] : []),
    ...paymentFiles(payment ? [payment] : []).map(({ fileId, type }) =>
      deleteStoredFile(fileId, type),
    ),
  ]);
}

/** «Реєстрація ТУ» (2026-12-19): the smallest free number in the date's year. */
export async function nextTechnicalConditionsNumber(
  applicationId: string,
  date: string,
  tuId: string | undefined,
  actor: Actor,
) {
  const app = await loadEditableApplication(applicationId, actor);
  return { tuNumber: await nextTuNumber(app.department, tuYearOf(date), tuId) };
}

/**
 * «Вартість ТУ» (2026-12-21): the item of the price protocol in force on the set's date (today's,
 * not dated yet), chosen in its own window. Its price is the sum of the payment for the
 * conditions: an entered payment follows it. Set by the ВТВ or an admin (2026-12-22). Not once the payment is made, nor for a standard
 * connection, whose conditions are not paid for.
 */
export async function setTechnicalConditionsPrice(
  applicationId: string,
  id: string,
  input: SetTuPriceData,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  if (!setsTuPrice(actor.role)) {
    await recordAccessDenied(actor.id, { applicationId, required: 'TU_PRICE' }, context);
    throw ApiError.forbidden('Вартість ТУ визначає інженер');
  }
  const current = await loadChangeable(TECHNICAL_CONDITIONS, app, id, input.version);
  if (current.connectionType === 'STANDARD') {
    throw new ApiError(
      409,
      'STANDARD_CONNECTION',
      'Для стандартного приєднання вартість ТУ не визначається: оплата за ТУ не вноситься.',
    );
  }
  const payment = await TuPayment.findOne({ technicalConditionsId: current._id }).lean();
  if (payment?.paidDate) {
    throw new ApiError(409, 'TU_PAID', 'Вартість ТУ вже сплачено: її не змінюють.');
  }
  const price = await priceFromProtocol(input.priceItem, priceDateOf(current.preparedDate));
  if (samePrice(current.price, price)) return technicalConditionsDto(app, id);
  await changeDocuments(app, async (session) => {
    await updateSeen(
      TECHNICAL_CONDITIONS,
      current,
      { $set: { price, updatedBy: actor.id }, $inc: { version: 1 } },
      session,
    );
    // The sum of the payment entered: a bill made of it then shows as made of other data.
    if (payment && payment.amountKopecks !== price.amountKopecks) {
      await TuPayment.updateOne(
        { _id: payment._id },
        { $set: { amountKopecks: price.amountKopecks, updatedBy: actor.id }, $inc: { version: 1 } },
        { session },
      );
    }
  });
  await auditDocument(TECHNICAL_CONDITIONS, 'TU_UPDATED', actor, app, current, context, {
    changes: [{ field: 'price', from: shownPrice(current.price), to: shownPrice(price) }],
  });
  return technicalConditionsDto(app, id);
}
