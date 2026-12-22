import {
  type AgreementSigner,
  type AuditAction,
  type CancelDocumentInput,
  type ConnectionType,
  type CreateSubcontractData,
  SIGNER_FIELDS,
  fromKopecks,
  type SubcontractDraftDto,
  type SubcontractDto,
  type SubcontractorDetails,
  subcontractDueDate,
  subcontractSequence,
  toKopecks,
  type UpdateSubcontractData,
} from '@tu-registry/shared';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { clock } from '../../utils/clock';
import { inTransaction, isDuplicateKey } from '../../utils/db';
import { fromIsoDate, kyivToday, toIsoDate } from '../../utils/kyivDate';
import type { Actor } from '../applications/application.access';
import type { ApplicationDocument } from '../applications/application.dto';
import { loadApplication, loadEditableApplication } from '../applications/application.edit.service';
import { type FieldChange, recordDocumentChange } from '../applications/applicationChange.service';
import { type RequestContext, recordAudit } from '../audit/audit.service';
import { Contract } from '../contracts/contract.model';
import { chosenSigner, signerFields as signerOf } from '../signers/signer.service';
import type { ScanRecord } from '../documents/document.dto';
import {
  agreementText,
  assertAgreement,
  calculationAgreementText,
} from '../agreements/agreement.rules';
import { assertDocumentDate, regNumberOf } from '../documents/document.rules';
import { deleteStoredFile } from '../scans/scan.storage';
import { detailsOf, findSubcontractor } from '../subcontractors/subcontractor.service';
import { TechnicalConditions } from '../technicalConditions/technicalConditions.model';
import { findUserSummaries } from '../users/user.service';
import { Installation } from '../installations/installation.model';
import { Subcontract } from './subcontract.model';

export type SubcontractRecord = {
  _id: Types.ObjectId;
  applicationId: Types.ObjectId;
  technicalConditionsId: Types.ObjectId;
  connectionType: ConnectionType;
  invoiceId?: Types.ObjectId | null;
  department: string;
  contractNumber: string;
  sequence: number | null;
  contractDate: Date;
  amountKopecks: number;
  workDays: number;
  subcontractorId: Types.ObjectId;
  subcontractor: SubcontractorDetails;
  signer?: Partial<AgreementSigner> | null;
  signerId?: Types.ObjectId | null;
  scan?: ScanRecord | null;
  estimate?: ScanRecord | null;
  estimateScan?: ScanRecord | null;
  active: boolean;
  cancellation?: { reason: string; at: Date; by: Types.ObjectId } | null;
  createdBy: Types.ObjectId;
  createdAt: Date;
  version: number;
};

export const subcontractConflict = () =>
  new ApiError(
    409,
    'VERSION_CONFLICT',
    'Договір субпідряду щойно змінив інший користувач. Завантажте актуальні дані й повторіть зміни.',
  );
const notFound = () => ApiError.notFound('Договір субпідряду не знайдено');
const alreadyValid = (invoiceId: unknown) =>
  new ApiError(
    409,
    'DOCUMENT_TAKEN',
    invoiceId
      ? 'До цієї додаткової угоди вже є чинний договір субпідряду. Новий можна внести лише після скасування попереднього.'
      : 'У заяви вже є чинний договір субпідряду. Новий можна внести лише після скасування попереднього.',
  );
const validSubcontract = (
  applicationId: Types.ObjectId,
  invoiceId: string | Types.ObjectId | null,
  exceptId?: Types.ObjectId,
) =>
  Subcontract.exists({
    applicationId,
    // A null key also finds the ones without the field, as the index does.
    invoiceId: invoiceId ?? null,
    active: true,
    ...(exceptId && { _id: mongoose.trusted({ $ne: exceptId }) }),
  });

/**
 * The external networks (or a reconstruction): own fitters or a subcontractor, not both
 * (2026-12-02). The internal ones by own fitters go with a subcontract.
 */
const installationInForce = () =>
  new ApiError(
    409,
    'INSTALLATION_IN_FORCE',
    'Зовнішні мережі цієї черги вже передано на монтаж власними силами: договір субпідряду вносять лише після скасування монтажу.',
  );
/**
 * Per calculation (2026-12-13): each queue has its own contractor of the external networks. A
 * standard connection's (no calculation) are the application's, as before.
 */
const externalInstallationInForce = (
  applicationId: Types.ObjectId,
  invoiceId: string | Types.ObjectId | null,
) =>
  Installation.exists({
    applicationId,
    active: true,
    kind: mongoose.trusted({ $ne: 'INTERNAL' }),
    invoiceId: invoiceId ?? null,
  });
const numberTaken = (contractNumber: string) => {
  const message = `Договір субпідряду № ${contractNumber} уже є в цьому управлінні`;
  return new ApiError(409, 'CONFLICT', message, {
    formErrors: [],
    fieldErrors: { contractNumber: [message] },
  });
};
const inactiveSubcontractor = () => {
  const message = 'Субпідрядника не знайдено або його деактивовано';
  return new ApiError(400, 'VALIDATION_ERROR', message, {
    formErrors: [],
    fieldErrors: { subcontractorId: [message] },
  });
};

/** The stored files of `rows`: for deleting them with the subcontract or its application. */
export const subcontractFiles = (
  rows: Pick<SubcontractRecord, 'scan' | 'estimate' | 'estimateScan'>[],
) =>
  rows.flatMap((row) => [
    ...(row.scan ? [{ fileId: row.scan.fileId, type: 'pdf' as const }] : []),
    ...(row.estimate ? [{ fileId: row.estimate.fileId, type: 'imd' as const }] : []),
    ...(row.estimateScan ? [{ fileId: row.estimateScan.fileId, type: 'pdf' as const }] : []),
  ]);

/** The fields that hold a subcontract's files: for loading only them. */
export const SUBCONTRACT_FILE_FIELDS = 'scan estimate estimateScan';

/**
 * Journals a change of a subcontract in the application's «Історія змін» and in the audit.
 * It holds no customer data: the values go to both.
 */
export async function auditSubcontract(
  action: AuditAction,
  actor: Actor,
  app: ApplicationDocument,
  subcontract: Pick<SubcontractRecord, '_id' | 'contractNumber'>,
  context: RequestContext,
  { changes, ...extra }: { changes?: FieldChange[] } & Record<string, unknown> = {},
  session?: ClientSession,
) {
  await recordDocumentChange(
    {
      applicationId: app._id,
      actorId: actor.id,
      action,
      document: { kind: 'SUBCONTRACT', id: subcontract._id, number: subcontract.contractNumber },
      changes,
    },
    session,
  );
  await recordAudit(
    {
      action,
      actor: actor.id,
      entityType: 'Subcontract',
      entityId: subcontract._id,
      details: {
        applicationId: String(app._id),
        regNumber: await regNumberOf(app),
        contractNumber: subcontract.contractNumber,
        ...extra,
        ...(changes && { changes }),
      },
    },
    context,
    session,
  );
}

async function toDtos(rows: SubcontractRecord[]): Promise<SubcontractDto[]> {
  const names = await findUserSummaries(
    rows.flatMap((row) => [
      String(row.createdBy),
      row.cancellation ? String(row.cancellation.by) : null,
      ...[row.scan, row.estimate, row.estimateScan].map((file) =>
        file ? String(file.uploadedBy) : null,
      ),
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
  return rows.map((row) => {
    const contractDate = toIsoDate(row.contractDate);
    return {
      id: String(row._id),
      applicationId: String(row.applicationId),
      technicalConditionsId: String(row.technicalConditionsId),
      connectionType: row.connectionType,
      invoiceId: row.invoiceId ? String(row.invoiceId) : null,
      contractNumber: row.contractNumber,
      contractDate,
      amount: fromKopecks(row.amountKopecks),
      workDays: row.workDays,
      dueDate: subcontractDueDate(contractDate, row.workDays),
      subcontractorId: String(row.subcontractorId),
      subcontractor: detailsOf(row.subcontractor),
      signerId: row.signerId ? String(row.signerId) : null,
      signer: signerOf(row.signer),
      scan: file(row.scan),
      estimate: file(row.estimate),
      estimateScan: file(row.estimateScan),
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
    };
  });
}

/** A subcontract of this application (another application's is "not found"). */
export async function loadSubcontract(app: ApplicationDocument, id: string) {
  const row = await Subcontract.findOne({
    _id: id,
    applicationId: app._id,
  }).lean<SubcontractRecord>();
  if (!row) throw notFound();
  return row;
}

/** A subcontract open to changes: of an editable application, not cancelled. */
export async function loadChangeableSubcontract(applicationId: string, id: string, actor: Actor) {
  const app = await loadEditableApplication(applicationId, actor);
  const subcontract = await loadSubcontract(app, id);
  if (subcontract.cancellation) {
    throw new ApiError(409, 'DOCUMENT_CANCELLED', 'Скасований договір субпідряду не змінюється');
  }
  return { app, subcontract };
}

export async function subcontractDto(app: ApplicationDocument, id: string) {
  return (await toDtos([await loadSubcontract(app, id)]))[0]!;
}

/**
 * The department's largest number + 1, cancelled subcontracts and numbers typed by hand
 * included: from 1, and after a typed 3526 comes 3527 (agreed 2026-12-01).
 */
async function nextSequence(department: string) {
  const last = await Subcontract.findOne({
    department,
    // The index's own condition, so the query can use it.
    sequence: mongoose.trusted({ $gte: 1 }),
  })
    .sort({ sequence: -1 })
    .select('sequence')
    .lean<{ sequence: number }>();
  return (last?.sequence ?? 0) + 1;
}

/** Every subcontract of a visible application, cancelled ones too, in the order made. */
export async function listSubcontracts(applicationId: string, actor: Actor) {
  const app = await loadApplication(applicationId, actor);
  const rows = await Subcontract.find({ applicationId: app._id })
    .sort({ contractDate: 1, createdAt: 1 })
    .lean<SubcontractRecord[]>();
  return toDtos(rows);
}

/** What the new subcontract's form starts with: the next number and today (Kyiv). */
export async function subcontractDraft(
  applicationId: string,
  actor: Actor,
): Promise<SubcontractDraftDto> {
  const app = await loadEditableApplication(applicationId, actor);
  return {
    contractNumber: String(await nextSequence(app.department)),
    contractDate: kyivToday().iso,
  };
}

/** A subcontractor chosen anew must be active; the details are copied from the register. */
async function chosenSubcontractor(id: string) {
  const row = await findSubcontractor(id);
  if (!row || !row.isActive) throw inactiveSubcontractor();
  return detailsOf(row);
}

export async function createSubcontract(
  applicationId: string,
  input: CreateSubcontractData,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const tu = await TechnicalConditions.findOne({ applicationId: app._id, active: true }).lean();
  if (!tu) {
    throw new ApiError(
      409,
      'NO_TECHNICAL_CONDITIONS',
      'Договір субпідряду вносять за чинними технічними умовами: спершу внесіть ТУ.',
    );
  }
  if (!(await Contract.exists({ applicationId: app._id, cancellation: null }))) {
    throw new ApiError(
      409,
      'NO_CONTRACT',
      'Договір субпідряду вносять після договору на приєднання: спершу внесіть договір.',
    );
  }
  const agreementNumber = await assertAgreement(app, tu.connectionType, input.invoiceId);
  if (await validSubcontract(app._id, input.invoiceId)) throw alreadyValid(input.invoiceId);
  if (await externalInstallationInForce(app._id, input.invoiceId)) {
    throw installationInForce();
  }
  await assertDocumentDate(app, 'contractDate', input.contractDate, 'Дата договору');
  const subcontractor = await chosenSubcontractor(input.subcontractorId);
  // The chosen signer, or the department's default one for subcontracts, as it stands.
  const signer = await chosenSigner(app.department, 'SUBCONTRACT', input.signerId);
  let created;
  try {
    created = await Subcontract.create({
      applicationId: app._id,
      technicalConditionsId: tu._id,
      connectionType: tu.connectionType,
      invoiceId: input.invoiceId,
      department: app.department,
      contractNumber: input.contractNumber,
      sequence: subcontractSequence(input.contractNumber),
      contractDate: fromIsoDate(input.contractDate),
      amountKopecks: toKopecks(input.amount),
      workDays: input.workDays,
      subcontractorId: input.subcontractorId,
      subcontractor,
      signerId: signer.id,
      signer: signer.fields,
      createdBy: actor.id,
    });
  } catch (error) {
    if (isDuplicateKey(error)) {
      // Two users adding at once, or a number already taken in the department.
      if (await validSubcontract(app._id, input.invoiceId)) throw alreadyValid(input.invoiceId);
      throw numberTaken(input.contractNumber);
    }
    throw error;
  }
  await auditSubcontract('SUBCONTRACT_CREATED', actor, app, created, context, {
    contractDate: input.contractDate,
    ...(agreementNumber !== null && { agreement: agreementText(agreementNumber) }),
  });
  return subcontractDto(app, String(created._id));
}

/** Changes the subcontract the user saw (`version`). */
export async function updateSubcontract(
  applicationId: string,
  id: string,
  input: UpdateSubcontractData,
  actor: Actor,
  context: RequestContext,
) {
  const { app, subcontract } = await loadChangeableSubcontract(applicationId, id, actor);
  if (input.version !== subcontract.version) throw subcontractConflict();
  const contractDate = toIsoDate(subcontract.contractDate);
  if (input.contractDate !== contractDate) {
    await assertDocumentDate(app, 'contractDate', input.contractDate, 'Дата договору');
  }
  const changes: FieldChange[] = [];
  const $set: Record<string, unknown> = { updatedBy: actor.id };
  const compare = (field: string, from: unknown, to: unknown, set: Record<string, unknown>) => {
    if (from === to) return;
    changes.push({ field, from, to });
    Object.assign($set, set);
  };
  // The agreement is checked on every save: one made before 2026-12-13 gets one too.
  const agreementNumber = await assertAgreement(app, subcontract.connectionType, input.invoiceId);
  const invoiceBefore = subcontract.invoiceId ? String(subcontract.invoiceId) : null;
  if (input.invoiceId !== invoiceBefore) {
    if (await validSubcontract(app._id, input.invoiceId, subcontract._id)) {
      throw alreadyValid(input.invoiceId);
    }
    if (await externalInstallationInForce(app._id, input.invoiceId)) {
      throw installationInForce();
    }
    compare(
      'agreement',
      await calculationAgreementText(invoiceBefore),
      agreementNumber === null ? null : agreementText(agreementNumber),
      { invoiceId: input.invoiceId },
    );
  }
  compare('contractNumber', subcontract.contractNumber, input.contractNumber, {
    contractNumber: input.contractNumber,
    sequence: subcontractSequence(input.contractNumber),
  });
  compare('contractDate', contractDate, input.contractDate, {
    contractDate: fromIsoDate(input.contractDate),
  });
  compare('amount', fromKopecks(subcontract.amountKopecks), input.amount, {
    amountKopecks: toKopecks(input.amount),
  });
  compare('workDays', subcontract.workDays, input.workDays, { workDays: input.workDays });
  // The same subcontractor keeps the details it was chosen with.
  if (input.subcontractorId !== String(subcontract.subcontractorId)) {
    const details = await chosenSubcontractor(input.subcontractorId);
    compare('subcontractor', subcontract.subcontractor.name, details.name, {
      subcontractorId: input.subcontractorId,
      subcontractor: details,
    });
  }
  // Another signer from the register: a copy of theirs, in the history by its fields. The same
  // one keeps the copy it was chosen with (another power of attorney comes with choosing anew).
  if (input.signerId && input.signerId !== String(subcontract.signerId ?? '')) {
    const chosen = await chosenSigner(app.department, 'SUBCONTRACT', input.signerId);
    const signer = signerOf(subcontract.signer);
    $set.signerId = chosen.id;
    for (const field of SIGNER_FIELDS) {
      compare(`signer.${field}`, signer[field], chosen.fields[field], {
        [`signer.${field}`]: chosen.fields[field],
      });
    }
  }
  if (changes.length === 0) return subcontractDto(app, id);

  try {
    const { matchedCount } = await Subcontract.updateOne(
      { _id: subcontract._id, version: subcontract.version },
      { $set, $inc: { version: 1 } },
    );
    if (matchedCount === 0) throw subcontractConflict();
  } catch (error) {
    if (isDuplicateKey(error)) {
      if (await validSubcontract(app._id, input.invoiceId, subcontract._id)) {
        throw alreadyValid(input.invoiceId);
      }
      throw numberTaken(input.contractNumber);
    }
    throw error;
  }
  await auditSubcontract(
    'SUBCONTRACT_UPDATED',
    actor,
    app,
    { _id: subcontract._id, contractNumber: input.contractNumber },
    context,
    { changes },
  );
  return subcontractDto(app, id);
}

/** A cancelled subcontract stays in the card; its number stays taken. */
export async function cancelSubcontract(
  applicationId: string,
  id: string,
  input: Required<CancelDocumentInput>,
  actor: Actor,
  context: RequestContext,
) {
  const { app, subcontract } = await loadChangeableSubcontract(applicationId, id, actor);
  if (input.version !== subcontract.version) throw subcontractConflict();
  const { matchedCount } = await Subcontract.updateOne(
    { _id: subcontract._id, version: subcontract.version },
    {
      $set: {
        cancellation: { reason: input.reason, at: clock.now(), by: actor.id },
        active: false,
        updatedBy: actor.id,
      },
      $inc: { version: 1 },
    },
  );
  if (matchedCount === 0) throw subcontractConflict();
  await auditSubcontract('SUBCONTRACT_CANCELLED', actor, app, subcontract, context);
  return subcontractDto(app, id);
}

/** Admins only (enforced by the route): when no other subcontract is valid. */
export async function restoreSubcontract(
  applicationId: string,
  id: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const subcontract = await loadSubcontract(app, id);
  if (!subcontract.cancellation) {
    throw new ApiError(409, 'NOT_CANCELLED', 'Договір субпідряду не скасовано');
  }
  if (version !== subcontract.version) throw subcontractConflict();
  if (await externalInstallationInForce(app._id, subcontract.invoiceId ?? null)) {
    throw installationInForce();
  }
  try {
    const { matchedCount } = await Subcontract.updateOne(
      { _id: subcontract._id, version },
      {
        $unset: { cancellation: 1 },
        $set: { active: true, updatedBy: actor.id },
        $inc: { version: 1 },
      },
    );
    if (matchedCount === 0) throw subcontractConflict();
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw new ApiError(
        409,
        'DOCUMENT_TAKEN',
        subcontract.invoiceId
          ? 'До цієї додаткової угоди вже є інший чинний договір субпідряду: спершу скасуйте його.'
          : 'У заяви вже є інший чинний договір субпідряду: спершу скасуйте його.',
      );
    }
    throw error;
  }
  await auditSubcontract('SUBCONTRACT_RESTORED', actor, app, subcontract, context);
  return subcontractDto(app, id);
}

/** Admins only (enforced by the route): the subcontract and its files, for good. */
export async function deleteSubcontract(
  applicationId: string,
  id: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const subcontract = await loadSubcontract(app, id);
  if (version !== subcontract.version) throw subcontractConflict();
  await inTransaction(async (session) => {
    const { deletedCount } = await Subcontract.deleteOne(
      { _id: subcontract._id, version },
      { session },
    );
    if (deletedCount === 0) throw subcontractConflict();
    await auditSubcontract('SUBCONTRACT_DELETED', actor, app, subcontract, context, {}, session);
  });
  // After the commit: a failed deletion must not lose the files of a subcontract still in place.
  await Promise.all(
    subcontractFiles([subcontract]).map(({ fileId, type }) => deleteStoredFile(fileId, type)),
  );
}
