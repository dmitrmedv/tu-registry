import {
  type AuditAction,
  type CancelDocumentInput,
  type ConnectionType,
  type CreateTieInData,
  NO_TIE_IN,
  type TieInDto,
  tieInOptional,
  type UpdateTieInData,
} from '@tu-registry/shared';
import type { ClientSession, Types } from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { clock } from '../../utils/clock';
import { isDuplicateKey } from '../../utils/db';
import { fromIsoDate, kyivToday, toIsoDate } from '../../utils/kyivDate';
import type { Actor } from '../applications/application.access';
import type { ApplicationDocument } from '../applications/application.dto';
import { loadApplication, loadEditableApplication } from '../applications/application.edit.service';
import { type FieldChange, recordDocumentChange } from '../applications/applicationChange.service';
import { type RequestContext, recordAudit } from '../audit/audit.service';
import { Contract } from '../contracts/contract.model';
import type { ScanRecord } from '../documents/document.dto';
import { changeDocuments } from '../documents/document.service';
import { assertDocumentDate, regNumberOf } from '../documents/document.rules';
import { deleteStoredFile } from '../scans/scan.storage';
import { findInstallationOrganization } from '../supervisors/supervisor.service';
import { TechnicalConditions } from '../technicalConditions/technicalConditions.model';
import { findUserSummaries } from '../users/user.service';
import { TieIn } from './tieIn.model';

export type TieInRecord = {
  _id: Types.ObjectId;
  applicationId: Types.ObjectId;
  organizationId: Types.ObjectId | null;
  organizationName: string | null;
  organizationShortName: string | null;
  tieInDate: Date | null;
  enteredDate: Date;
  scheme?: ScanRecord | null;
  formN?: ScanRecord | null;
  act?: ScanRecord | null;
  active: boolean;
  cancellation?: { reason: string; at: Date; by: Types.ObjectId } | null;
  createdBy: Types.ObjectId;
  createdAt: Date;
  version: number;
};

export const tieInConflict = () =>
  new ApiError(
    409,
    'VERSION_CONFLICT',
    'Врізку щойно змінив інший користувач. Завантажте актуальні дані й повторіть зміни.',
  );
const notFound = () => ApiError.notFound('Врізку не знайдено');
const alreadyValid = () =>
  new ApiError(
    409,
    'DOCUMENT_TAKEN',
    'У заяви вже є чинна врізка. Нову можна внести лише після скасування попередньої.',
  );
const invalidField = (field: string, message: string) =>
  new ApiError(400, 'VALIDATION_ERROR', message, {
    formErrors: [],
    fieldErrors: { [field]: [message] },
  });
const inactiveOrganization = () =>
  invalidField('organizationId', 'Відділ не знайдено або його деактивовано');
const tieInRequired = () =>
  invalidField(
    'organizationId',
    'Без врізання — лише для нестандартного приєднання (збільшення потужності)',
  );
const noDateWithoutTieIn = () =>
  invalidField('tieInDate', 'Без врізання дати фактичного врізання немає');
const actNeedsDate = () =>
  invalidField('tieInDate', 'Є скан акта надання послуги з приєднання: спершу видаліть його');

/** The tie-in's stored files: for deleting them with it or its application. */
export const tieInFiles = (rows: Pick<TieInRecord, 'scheme' | 'formN' | 'act'>[]) =>
  rows.flatMap((row) =>
    [row.scheme, row.formN, row.act]
      .filter((file): file is ScanRecord => !!file)
      .map((file) => ({ fileId: file.fileId, type: 'pdf' as const })),
  );

/** The fields that hold a tie-in's files: for loading only them. */
export const TIE_IN_FILE_FIELDS = 'scheme formN act';

/** «СВП» or «без врізання»: names the tie-in in the history and the audit. */
const titleOf = (tieIn: { organizationShortName?: string | null }) =>
  tieIn.organizationShortName ?? 'без врізання';

/**
 * Journals a change of a tie-in in the application's «Історія змін» and in the audit. It holds
 * no customer data: the values go to both.
 */
export async function auditTieIn(
  action: AuditAction,
  actor: Actor,
  app: ApplicationDocument,
  tieIn: { _id: Types.ObjectId; organizationShortName?: string | null },
  context: RequestContext,
  { changes, ...extra }: { changes?: FieldChange[] } & Record<string, unknown> = {},
  session?: ClientSession,
) {
  await recordDocumentChange(
    {
      applicationId: app._id,
      actorId: actor.id,
      action,
      document: { kind: 'TIE_IN', id: tieIn._id, number: titleOf(tieIn) },
      changes,
    },
    session,
  );
  await recordAudit(
    {
      action,
      actor: actor.id,
      entityType: 'TieIn',
      entityId: tieIn._id,
      details: {
        applicationId: String(app._id),
        regNumber: await regNumberOf(app),
        organization: titleOf(tieIn),
        ...extra,
        ...(changes && { changes }),
      },
    },
    context,
    session,
  );
}

async function toDtos(rows: TieInRecord[]): Promise<TieInDto[]> {
  const names = await findUserSummaries(
    rows.flatMap((row) => [
      String(row.createdBy),
      row.cancellation ? String(row.cancellation.by) : null,
      ...[row.scheme, row.formN, row.act].map((file) => (file ? String(file.uploadedBy) : null)),
    ]),
  );
  const person = (id: Types.ObjectId) => ({
    id: String(id),
    fullName: names.get(String(id))?.fullName ?? '—',
  });
  const file = (stored: ScanRecord | null | undefined) =>
    stored
      ? {
          name: stored.name,
          size: stored.size,
          uploadedAt: stored.uploadedAt.toISOString(),
          uploadedBy: person(stored.uploadedBy),
        }
      : null;
  return rows.map((row) => ({
    id: String(row._id),
    applicationId: String(row.applicationId),
    organization: row.organizationId
      ? {
          id: String(row.organizationId),
          name: row.organizationName ?? '',
          shortName: row.organizationShortName ?? '',
        }
      : null,
    tieInDate: row.tieInDate ? toIsoDate(row.tieInDate) : null,
    enteredDate: toIsoDate(row.enteredDate),
    scheme: file(row.scheme),
    formN: file(row.formN),
    act: file(row.act),
    cancellation: row.cancellation
      ? {
          reason: row.cancellation.reason,
          at: row.cancellation.at.toISOString(),
          by: person(row.cancellation.by),
        }
      : null,
    createdBy: person(row.createdBy),
    createdAt: row.createdAt.toISOString(),
    version: row.version,
  }));
}

/** A tie-in of this application (another application's is "not found"). */
export async function loadTieIn(app: ApplicationDocument, id: string) {
  const row = await TieIn.findOne({ _id: id, applicationId: app._id }).lean<TieInRecord>();
  if (!row) throw notFound();
  return row;
}

export async function tieInDto(app: ApplicationDocument, id: string) {
  return (await toDtos([await loadTieIn(app, id)]))[0]!;
}

/** The valid TU's connection: a tie-in is entered after them. */
async function validConnectionType(app: ApplicationDocument) {
  const tu = await TechnicalConditions.findOne({ applicationId: app._id, active: true })
    .select('connectionType')
    .lean<{ connectionType: ConnectionType }>();
  if (!tu) {
    throw new ApiError(
      409,
      'NO_TECHNICAL_CONDITIONS',
      'Врізку вносять за чинними технічними умовами: спершу внесіть ТУ.',
    );
  }
  return tu.connectionType;
}

/**
 * Who does the tie-in: an active organization of the register (the names are copied), or
 * nobody — only for a non-standard connection with more capacity, and then with no date.
 */
async function chosenPerformer(
  app: ApplicationDocument,
  input: Pick<CreateTieInData, 'organizationId' | 'tieInDate'>,
) {
  if (input.organizationId === NO_TIE_IN) {
    if (!tieInOptional(await validConnectionType(app))) throw tieInRequired();
    if (input.tieInDate) throw noDateWithoutTieIn();
    return { organizationId: null, organizationName: null, organizationShortName: null };
  }
  const row = await findInstallationOrganization(input.organizationId);
  if (!row || !row.isActive) throw inactiveOrganization();
  return {
    organizationId: row._id,
    organizationName: row.name,
    organizationShortName: row.shortName,
  };
}

const assertTieInDate = (app: ApplicationDocument, date: string) =>
  assertDocumentDate(app, 'tieInDate', date, 'Дата фактичного врізання');

/** Every tie-in of a visible application, cancelled ones too, in the order made. */
export async function listTieIns(applicationId: string, actor: Actor) {
  const app = await loadApplication(applicationId, actor);
  const rows = await TieIn.find({ applicationId: app._id })
    .sort({ createdAt: 1 })
    .lean<TieInRecord[]>();
  return toDtos(rows);
}

export async function createTieIn(
  applicationId: string,
  input: CreateTieInData,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  await validConnectionType(app);
  if (!(await Contract.exists({ applicationId: app._id, cancellation: null }))) {
    throw new ApiError(
      409,
      'NO_CONTRACT',
      'Врізку вносять після договору на приєднання: спершу внесіть договір.',
    );
  }
  if (await TieIn.exists({ applicationId: app._id, active: true })) throw alreadyValid();
  const performer = await chosenPerformer(app, input);
  if (input.tieInDate) await assertTieInDate(app, input.tieInDate);
  let created;
  try {
    [created] = await changeDocuments(app, (session) =>
      TieIn.create(
        [
          {
            applicationId: app._id,
            ...performer,
            tieInDate: input.tieInDate ? fromIsoDate(input.tieInDate) : null,
            enteredDate: fromIsoDate(kyivToday().iso),
            createdBy: actor.id,
          },
        ],
        { session },
      ),
    );
  } catch (error) {
    // Two users adding at once: the index lets one through.
    if (isDuplicateKey(error)) throw alreadyValid();
    throw error;
  }
  await auditTieIn('TIE_IN_CREATED', actor, app, created!, context, {
    ...(input.tieInDate && { tieInDate: input.tieInDate }),
  });
  return tieInDto(app, String(created!._id));
}

/** A tie-in open to changes: of an editable application, not cancelled. */
export async function loadChangeableTieIn(applicationId: string, id: string, actor: Actor) {
  const app = await loadEditableApplication(applicationId, actor);
  const tieIn = await loadTieIn(app, id);
  if (tieIn.cancellation) {
    throw new ApiError(409, 'DOCUMENT_CANCELLED', 'Скасована врізка не змінюється');
  }
  return { app, tieIn };
}

/** Writes `update` to the version the user saw, with the application's stage. */
async function updateSeen(
  app: ApplicationDocument,
  tieIn: TieInRecord,
  update: Record<string, unknown>,
) {
  await changeDocuments(app, async (session) => {
    const { matchedCount } = await TieIn.updateOne(
      { _id: tieIn._id, version: tieIn.version },
      update,
      { session },
    );
    if (matchedCount === 0) throw tieInConflict();
  });
}

/** Changes the tie-in the user saw (`version`). */
export async function updateTieIn(
  applicationId: string,
  id: string,
  input: UpdateTieInData,
  actor: Actor,
  context: RequestContext,
) {
  const { app, tieIn } = await loadChangeableTieIn(applicationId, id, actor);
  if (input.version !== tieIn.version) throw tieInConflict();
  const changes: FieldChange[] = [];
  const $set: Record<string, unknown> = { updatedBy: actor.id };

  const currentOrganization = tieIn.organizationId ? String(tieIn.organizationId) : NO_TIE_IN;
  let shortName = tieIn.organizationShortName;
  if (input.organizationId !== currentOrganization) {
    const performer = await chosenPerformer(app, input);
    shortName = performer.organizationShortName;
    changes.push({ field: 'organization', from: titleOf(tieIn), to: titleOf(performer) });
    Object.assign($set, performer);
  } else if (input.organizationId === NO_TIE_IN && input.tieInDate) {
    throw noDateWithoutTieIn();
  }

  const tieInDate = tieIn.tieInDate ? toIsoDate(tieIn.tieInDate) : null;
  if (input.tieInDate !== tieInDate) {
    if (input.tieInDate) await assertTieInDate(app, input.tieInDate);
    // The act is of a tie-in done: it goes first.
    else if (tieIn.act) throw actNeedsDate();
    changes.push({ field: 'tieInDate', from: tieInDate, to: input.tieInDate });
    $set.tieInDate = input.tieInDate ? fromIsoDate(input.tieInDate) : null;
  }
  if (changes.length === 0) return tieInDto(app, id);

  await updateSeen(app, tieIn, { $set, $inc: { version: 1 } });
  await auditTieIn(
    'TIE_IN_UPDATED',
    actor,
    app,
    { _id: tieIn._id, organizationShortName: shortName },
    context,
    { changes },
  );
  return tieInDto(app, id);
}

export async function cancelTieIn(
  applicationId: string,
  id: string,
  input: Required<CancelDocumentInput>,
  actor: Actor,
  context: RequestContext,
) {
  const { app, tieIn } = await loadChangeableTieIn(applicationId, id, actor);
  if (input.version !== tieIn.version) throw tieInConflict();
  await updateSeen(app, tieIn, {
    $set: {
      cancellation: { reason: input.reason, at: clock.now(), by: actor.id },
      active: false,
      updatedBy: actor.id,
    },
    $inc: { version: 1 },
  });
  // The reason is free text: it stays with the document only.
  await auditTieIn('TIE_IN_CANCELLED', actor, app, tieIn, context);
  return tieInDto(app, id);
}

/** Admins only (enforced by the route): when no other one is valid. */
export async function restoreTieIn(
  applicationId: string,
  id: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const tieIn = await loadTieIn(app, id);
  if (!tieIn.cancellation) throw new ApiError(409, 'NOT_CANCELLED', 'Врізку не скасовано');
  if (version !== tieIn.version) throw tieInConflict();
  try {
    await updateSeen(app, tieIn, {
      $unset: { cancellation: 1 },
      $set: { active: true, updatedBy: actor.id },
      $inc: { version: 1 },
    });
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw new ApiError(
        409,
        'DOCUMENT_TAKEN',
        'У заяви вже є інша чинна врізка: спершу скасуйте її.',
      );
    }
    throw error;
  }
  await auditTieIn('TIE_IN_RESTORED', actor, app, tieIn, context);
  return tieInDto(app, id);
}

/** Admins only (enforced by the route): for good, with its files. */
export async function deleteTieIn(
  applicationId: string,
  id: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const tieIn = await loadTieIn(app, id);
  if (version !== tieIn.version) throw tieInConflict();
  await changeDocuments(app, async (session) => {
    const { deletedCount } = await TieIn.deleteOne({ _id: tieIn._id, version }, { session });
    if (deletedCount === 0) throw tieInConflict();
    await auditTieIn('TIE_IN_DELETED', actor, app, tieIn, context, {}, session);
  });
  // After the commit: a failed deletion must not lose the files of a tie-in still in place.
  await Promise.all(tieInFiles([tieIn]).map(({ fileId, type }) => deleteStoredFile(fileId, type)));
}
