import {
  type AuditAction,
  calendarDaysBetween,
  type CancelDocumentInput,
  type CreateInstallationData,
  INSTALLATION_KIND_LABELS,
  type InstallationDto,
  type InstallationKind,
  installationDueDate,
  installationKindsFor,
  kindExcludesSubcontract,
  type UpdateInstallationData,
} from '@tu-registry/shared';
import mongoose, { type ClientSession, Types } from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { clock } from '../../utils/clock';
import { isDuplicateKey } from '../../utils/db';
import { fromIsoDate, kyivToday, toIsoDate } from '../../utils/kyivDate';
import type { Actor } from '../applications/application.access';
import type { ApplicationDocument } from '../applications/application.dto';
import { loadApplication, loadEditableApplication } from '../applications/application.edit.service';
import { type FieldChange, recordDocumentChange } from '../applications/applicationChange.service';
import { type RequestContext, recordAudit } from '../audit/audit.service';
import {
  agreementText,
  assertAgreement,
  calculationAgreementText,
} from '../agreements/agreement.rules';
import { Contract } from '../contracts/contract.model';
import { changeDocuments } from '../documents/document.service';
import { assertDocumentDate, regNumberOf } from '../documents/document.rules';
import { Subcontract } from '../subcontracts/subcontract.model';
import {
  findInstallationOrganization,
  findSupervisor,
  listInstallationOrganizations,
} from '../supervisors/supervisor.service';
import { TechnicalConditions } from '../technicalConditions/technicalConditions.model';
import { findUserSummaries } from '../users/user.service';
import { Installation } from './installation.model';

export type InstallationRecord = {
  _id: Types.ObjectId;
  applicationId: Types.ObjectId;
  kind: InstallationKind;
  invoiceId?: Types.ObjectId | null;
  organizationId: Types.ObjectId;
  organizationName: string;
  organizationShortName: string;
  transferDate: Date;
  workDays: number;
  supervisorId: Types.ObjectId;
  supervisorName: string;
  active: boolean;
  cancellation?: { reason: string; at: Date; by: Types.ObjectId } | null;
  createdBy: Types.ObjectId;
  createdAt: Date;
  version: number;
};

const conflict = () =>
  new ApiError(
    409,
    'VERSION_CONFLICT',
    'Монтаж щойно змінив інший користувач. Завантажте актуальні дані й повторіть зміни.',
  );
const notFound = () => ApiError.notFound('Монтаж не знайдено');
/**
 * One valid installation of each kind (2026-12-02): the external and the internal networks; the
 * external ones per calculation (2026-12-13).
 */
const alreadyValid = (kind: InstallationKind, invoiceId: unknown) =>
  new ApiError(
    409,
    'DOCUMENT_TAKEN',
    `${invoiceId ? 'До цієї додаткової угоди' : 'У заяви'} вже є чинний монтаж виду «${INSTALLATION_KIND_LABELS[kind]}». Новий такого виду можна внести лише після скасування попереднього.`,
  );
/** A valid installation of the kind for the calculation (none: the application's), not `exceptId`. */
const validInstallation = (
  applicationId: Types.ObjectId,
  kind: InstallationKind,
  invoiceId: string | Types.ObjectId | null,
  exceptId?: Types.ObjectId,
) =>
  Installation.exists({
    applicationId,
    active: true,
    kind,
    invoiceId: invoiceId ?? null,
    ...(exceptId && { _id: mongoose.trusted({ $ne: exceptId }) }),
  });
/** A valid subcontract for the calculation (none: one without, as before 2026-12-13). */
const subcontractFor = (applicationId: Types.ObjectId, invoiceId: string | Types.ObjectId | null) =>
  Subcontract.exists({ applicationId, active: true, invoiceId: invoiceId ?? null });
/**
 * The external networks (or a reconstruction): own fitters or a subcontractor, not both
 * (2026-12-02). The internal ones go with a subcontract.
 */
export const subcontractInForce = () =>
  new ApiError(
    409,
    'SUBCONTRACT_IN_FORCE',
    'Зовнішні мережі цієї черги вже доручено субпідряднику: власними силами — лише внутрішні мережі, інакше спершу скасуйте договір субпідряду.',
  );
const invalidField = (field: string, message: string) =>
  new ApiError(400, 'VALIDATION_ERROR', message, {
    formErrors: [],
    fieldErrors: { [field]: [message] },
  });
const inactiveSupervisor = () =>
  invalidField('supervisorId', 'Відповідальну особу не знайдено або її деактивовано');
const otherOrganization = () =>
  invalidField('supervisorId', 'Відповідальна особа не з обраної монтажної організації');
const inactiveOrganization = () =>
  invalidField('organizationId', 'Монтажну організацію не знайдено або її деактивовано');
const kindNotForConnection = () =>
  invalidField('kind', 'Такий вид монтажу не відповідає типу приєднання за чинними ТУ');

/** «Монтаж (зовнішні мережі, СВП)»: the kind and the organization name it in the history. */
const titleOf = (installation: Pick<InstallationRecord, 'kind' | 'organizationShortName'>) =>
  `${INSTALLATION_KIND_LABELS[installation.kind].toLowerCase()}, ${installation.organizationShortName}`;

/**
 * Journals a change of an installation in the application's «Історія змін» and in the audit.
 * It holds no customer data: the values go to both.
 */
async function auditInstallation(
  action: AuditAction,
  actor: Actor,
  app: ApplicationDocument,
  installation: Pick<InstallationRecord, '_id' | 'kind' | 'organizationShortName'>,
  context: RequestContext,
  { changes, ...extra }: { changes?: FieldChange[] } & Record<string, unknown> = {},
  session?: ClientSession,
) {
  await recordDocumentChange(
    {
      applicationId: app._id,
      actorId: actor.id,
      action,
      document: {
        kind: 'INSTALLATION',
        id: installation._id,
        number: titleOf(installation),
      },
      changes,
    },
    session,
  );
  await recordAudit(
    {
      action,
      actor: actor.id,
      entityType: 'Installation',
      entityId: installation._id,
      details: {
        applicationId: String(app._id),
        regNumber: await regNumberOf(app),
        organization: installation.organizationShortName,
        ...extra,
        ...(changes && { changes }),
      },
    },
    context,
    session,
  );
}

async function toDtos(rows: InstallationRecord[]): Promise<InstallationDto[]> {
  const names = await findUserSummaries(
    rows.flatMap((row) => [
      String(row.createdBy),
      row.cancellation ? String(row.cancellation.by) : null,
    ]),
  );
  const person = (id: Types.ObjectId) => ({
    id: String(id),
    fullName: names.get(String(id))?.fullName ?? '—',
  });
  const today = kyivToday().iso;
  return rows.map((row) => {
    const transferDate = toIsoDate(row.transferDate);
    const dueDate = installationDueDate(transferDate, row.workDays);
    return {
      id: String(row._id),
      applicationId: String(row.applicationId),
      kind: row.kind,
      invoiceId: row.invoiceId ? String(row.invoiceId) : null,
      organization: {
        id: String(row.organizationId),
        name: row.organizationName,
        shortName: row.organizationShortName,
      },
      transferDate,
      supervisor: { id: String(row.supervisorId), fullName: row.supervisorName },
      workDays: row.workDays,
      dueDate,
      // The term is the server's to count (Kyiv today), like every term of the processing.
      overdueDays: row.cancellation ? 0 : Math.max(0, calendarDaysBetween(dueDate, today)),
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

/** An installation of this application (another application's is "not found"). */
async function loadInstallation(app: ApplicationDocument, id: string) {
  const row = await Installation.findOne({
    _id: id,
    applicationId: app._id,
  }).lean<InstallationRecord>();
  if (!row) throw notFound();
  return row;
}

async function installationDto(app: ApplicationDocument, id: string) {
  return (await toDtos([await loadInstallation(app, id)]))[0]!;
}

/** An organization chosen anew must be active; the names are copied from the register. */
async function chosenOrganization(id: string) {
  const row = await findInstallationOrganization(id);
  if (!row || !row.isActive) throw inactiveOrganization();
  return row;
}

/** A person chosen anew must be active, of the organization; the name is copied. */
async function chosenSupervisor(id: string, organizationId: string) {
  const row = await findSupervisor(id);
  if (!row || !row.isActive) throw inactiveSupervisor();
  if (String(row.organizationId) !== organizationId) throw otherOrganization();
  return row;
}

/**
 * The kind fits the valid TU's connection (a reconstruction's is a reconstruction), and the
 * external networks are not a subcontractor's already (2026-12-02). Queues (2026-12-13): the
 * external networks are made to an additional agreement, and that queue's are checked; the
 * internal ones take none. Returns the agreement's number (for the journal) or null.
 */
async function assertKind(
  app: ApplicationDocument,
  kind: InstallationKind,
  invoiceId: string | null,
) {
  const tu = await TechnicalConditions.findOne({ applicationId: app._id, active: true })
    .select('connectionType')
    .lean<{ connectionType: Parameters<typeof installationKindsFor>[0] }>();
  if (!tu) {
    throw new ApiError(
      409,
      'NO_TECHNICAL_CONDITIONS',
      'Монтаж вносять за чинними технічними умовами: спершу внесіть ТУ.',
    );
  }
  if (!installationKindsFor(tu.connectionType, false).includes(kind)) throw kindNotForConnection();
  if (!kindExcludesSubcontract(kind)) {
    if (invoiceId) throw invalidField('invoiceId', 'Внутрішні мережі — без додаткової угоди');
    return null;
  }
  const agreementNumber = await assertAgreement(app, tu.connectionType, invoiceId);
  if (await subcontractFor(app._id, invoiceId)) throw subcontractInForce();
  return agreementNumber;
}

/** Every installation of a visible application, cancelled ones too, in the order made. */
export async function listInstallations(applicationId: string, actor: Actor) {
  const app = await loadApplication(applicationId, actor);
  const rows = await Installation.find({ applicationId: app._id })
    .sort({ transferDate: 1, createdAt: 1 })
    .lean<InstallationRecord[]>();
  return toDtos(rows);
}

export async function createInstallation(
  applicationId: string,
  input: CreateInstallationData,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const agreementNumber = await assertKind(app, input.kind, input.invoiceId);
  if (!(await Contract.exists({ applicationId: app._id, cancellation: null }))) {
    throw new ApiError(
      409,
      'NO_CONTRACT',
      'Монтаж вносять після договору на приєднання: спершу внесіть договір.',
    );
  }
  if (await validInstallation(app._id, input.kind, input.invoiceId)) {
    throw alreadyValid(input.kind, input.invoiceId);
  }
  await assertDocumentDate(
    app,
    'transferDate',
    input.transferDate,
    'Дата передачі проєктної документації',
  );
  const organization = await chosenOrganization(input.organizationId);
  const supervisor = await chosenSupervisor(input.supervisorId, input.organizationId);
  let created;
  try {
    [created] = await changeDocuments(app, (session) =>
      Installation.create(
        [
          {
            applicationId: app._id,
            kind: input.kind,
            invoiceId: input.invoiceId,
            organizationId: organization._id,
            organizationName: organization.name,
            organizationShortName: organization.shortName,
            transferDate: fromIsoDate(input.transferDate),
            workDays: input.workDays,
            supervisorId: supervisor._id,
            supervisorName: supervisor.fullName,
            createdBy: actor.id,
          },
        ],
        { session },
      ),
    );
  } catch (error) {
    // Two users adding at once: the index lets one through.
    if (isDuplicateKey(error)) throw alreadyValid(input.kind, input.invoiceId);
    throw error;
  }
  await auditInstallation('INSTALLATION_CREATED', actor, app, created!, context, {
    transferDate: input.transferDate,
    ...(agreementNumber !== null && { agreement: agreementText(agreementNumber) }),
  });
  return installationDto(app, String(created!._id));
}

/** An installation open to changes: of an editable application, not cancelled. */
async function loadChangeableInstallation(applicationId: string, id: string, actor: Actor) {
  const app = await loadEditableApplication(applicationId, actor);
  const installation = await loadInstallation(app, id);
  if (installation.cancellation) {
    throw new ApiError(409, 'DOCUMENT_CANCELLED', 'Скасований монтаж не змінюється');
  }
  return { app, installation };
}

/** Writes `update` to the version the user saw, with the application's stage. */
async function updateSeen(
  app: ApplicationDocument,
  installation: InstallationRecord,
  update: Record<string, unknown>,
) {
  await changeDocuments(app, async (session) => {
    const { matchedCount } = await Installation.updateOne(
      { _id: installation._id, version: installation.version },
      update,
      { session },
    );
    if (matchedCount === 0) throw conflict();
  });
}

/** Changes the installation the user saw (`version`). */
export async function updateInstallation(
  applicationId: string,
  id: string,
  input: UpdateInstallationData,
  actor: Actor,
  context: RequestContext,
) {
  const { app, installation } = await loadChangeableInstallation(applicationId, id, actor);
  if (input.version !== installation.version) throw conflict();
  const transferDate = toIsoDate(installation.transferDate);
  if (input.transferDate !== transferDate) {
    await assertDocumentDate(
      app,
      'transferDate',
      input.transferDate,
      'Дата передачі проєктної документації',
    );
  }
  const changes: FieldChange[] = [];
  const $set: Record<string, unknown> = { updatedBy: actor.id };
  const compare = (field: string, from: unknown, to: unknown, set: Record<string, unknown>) => {
    if (from === to) return;
    changes.push({ field, from, to });
    Object.assign($set, set);
  };
  // Checked on every save: the external networks made before 2026-12-13 get an agreement too.
  const agreementNumber = await assertKind(app, input.kind, input.invoiceId);
  const invoiceBefore = installation.invoiceId ? String(installation.invoiceId) : null;
  if (input.kind !== installation.kind || input.invoiceId !== invoiceBefore) {
    if (await validInstallation(app._id, input.kind, input.invoiceId, installation._id)) {
      throw alreadyValid(input.kind, input.invoiceId);
    }
  }
  compare('kind', installation.kind, input.kind, { kind: input.kind });
  compare(
    'agreement',
    await calculationAgreementText(invoiceBefore),
    agreementNumber === null ? null : agreementText(agreementNumber),
    { invoiceId: input.invoiceId },
  );
  const organizationChanged = input.organizationId !== String(installation.organizationId);
  let shortName = installation.organizationShortName;
  if (organizationChanged) {
    const organization = await chosenOrganization(input.organizationId);
    shortName = organization.shortName;
    compare('organization', installation.organizationShortName, organization.shortName, {
      organizationId: organization._id,
      organizationName: organization.name,
      organizationShortName: organization.shortName,
    });
  }
  compare('transferDate', transferDate, input.transferDate, {
    transferDate: fromIsoDate(input.transferDate),
  });
  compare('workDays', installation.workDays, input.workDays, { workDays: input.workDays });
  // The same person keeps the name they were chosen with.
  if (organizationChanged || input.supervisorId !== String(installation.supervisorId)) {
    const supervisor = await chosenSupervisor(input.supervisorId, input.organizationId);
    compare('supervisor', installation.supervisorName, supervisor.fullName, {
      supervisorId: supervisor._id,
      supervisorName: supervisor.fullName,
    });
  }
  if (changes.length === 0) return installationDto(app, id);

  await updateSeen(app, installation, { $set, $inc: { version: 1 } });
  await auditInstallation(
    'INSTALLATION_UPDATED',
    actor,
    app,
    { _id: installation._id, kind: input.kind, organizationShortName: shortName },
    context,
    { changes },
  );
  return installationDto(app, id);
}

export async function cancelInstallation(
  applicationId: string,
  id: string,
  input: Required<CancelDocumentInput>,
  actor: Actor,
  context: RequestContext,
) {
  const { app, installation } = await loadChangeableInstallation(applicationId, id, actor);
  if (input.version !== installation.version) throw conflict();
  await updateSeen(app, installation, {
    $set: {
      cancellation: { reason: input.reason, at: clock.now(), by: actor.id },
      active: false,
      updatedBy: actor.id,
    },
    $inc: { version: 1 },
  });
  // The reason is free text: it stays with the document only.
  await auditInstallation('INSTALLATION_CANCELLED', actor, app, installation, context);
  return installationDto(app, id);
}

/** Admins only (enforced by the route): when neither another one nor a subcontract is valid. */
export async function restoreInstallation(
  applicationId: string,
  id: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const installation = await loadInstallation(app, id);
  if (!installation.cancellation) {
    throw new ApiError(409, 'NOT_CANCELLED', 'Монтаж не скасовано');
  }
  if (version !== installation.version) throw conflict();
  if (
    kindExcludesSubcontract(installation.kind) &&
    (await subcontractFor(app._id, installation.invoiceId ?? null))
  ) {
    throw subcontractInForce();
  }
  try {
    await updateSeen(app, installation, {
      $unset: { cancellation: 1 },
      $set: { active: true, updatedBy: actor.id },
      $inc: { version: 1 },
    });
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw new ApiError(
        409,
        'DOCUMENT_TAKEN',
        `${installation.invoiceId ? 'До цієї додаткової угоди' : 'У заяви'} вже є інший чинний монтаж виду «${INSTALLATION_KIND_LABELS[installation.kind]}»: спершу скасуйте його.`,
      );
    }
    throw error;
  }
  await auditInstallation('INSTALLATION_RESTORED', actor, app, installation, context);
  return installationDto(app, id);
}

/** Admins only (enforced by the route): for good. */
export async function deleteInstallation(
  applicationId: string,
  id: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const installation = await loadInstallation(app, id);
  if (version !== installation.version) throw conflict();
  await changeDocuments(app, async (session) => {
    const { deletedCount } = await Installation.deleteOne(
      { _id: installation._id, version },
      { session },
    );
    if (deletedCount === 0) throw conflict();
    await auditInstallation('INSTALLATION_DELETED', actor, app, installation, context, {}, session);
  });
}

/**
 * `db:migrate`: installations of the first version (2026-12-02) named МД or СВП by a word and had
 * no kind. They get the register's organization by the short name and the kind of the works
 * they stood for: the external networks, a reconstruction for a reconstruction.
 */
export async function migrateInstallations() {
  const old = await Installation.collection.find({ kind: { $exists: false } }).toArray();
  if (old.length === 0) return 0;
  const organizations = await listInstallationOrganizations();
  const SHORT: Record<string, string> = { MD: 'МД', SVP: 'СВП' };
  for (const row of old) {
    const organization =
      organizations.find((o) => o.shortName === SHORT[String(row.organization)]) ??
      organizations[0];
    if (!organization) throw new Error('No installation organizations: run the register first');
    const tu = await TechnicalConditions.findOne({ applicationId: row.applicationId, active: true })
      .select('connectionType')
      .lean<{ connectionType: string }>();
    await Installation.collection.updateOne(
      { _id: row._id },
      {
        $set: {
          kind: tu?.connectionType === 'RECONSTRUCTION' ? 'RECONSTRUCTION' : 'EXTERNAL',
          organizationId: new Types.ObjectId(organization.id),
          organizationName: organization.name,
          organizationShortName: organization.shortName,
        },
        $unset: { organization: 1 },
      },
    );
  }
  return old.length;
}
