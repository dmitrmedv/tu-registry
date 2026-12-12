import {
  type AgreementDto,
  type AgreementKind,
  type AgreementSigner,
  SIGNER_FIELDS,
  type AuditAction,
  type CancelDocumentInput,
  type CreateAgreementData,
  formatHryvnias,
  fromKopecks,
  toKopecks,
} from '@tu-registry/shared';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { clock } from '../../utils/clock';
import { inTransaction, isDuplicateKey } from '../../utils/db';
import { fromIsoDate, toIsoDate } from '../../utils/kyivDate';
import type { Actor } from '../applications/application.access';
import type { ApplicationDocument } from '../applications/application.dto';
import { loadApplication, loadEditableApplication } from '../applications/application.edit.service';
import { type FieldChange, recordDocumentChange } from '../applications/applicationChange.service';
import { type RequestContext, recordAudit } from '../audit/audit.service';
import { Bill } from '../bills/bill.model';
import { Contract } from '../contracts/contract.model';
import { defaultSigner, signerFields as signerOf } from '../signers/signer.service';
import { assertDocumentDate, fieldError, regNumberOf } from '../documents/document.rules';
import { Invoice } from '../invoices/invoice.model';
import { findUserSummaries } from '../users/user.service';
import { Agreement } from './agreement.model';

export type AgreementRecord = {
  _id: Types.ObjectId;
  applicationId: Types.ObjectId;
  contractId: Types.ObjectId;
  invoiceId: Types.ObjectId;
  /** None in the agreements made before the kinds (2026-11-29): ordinary ones. */
  kind?: AgreementKind | null;
  agreementNumber: number;
  agreementDate: Date;
  amountKopecks: number;
  term?: Date | null;
  customerParty?: string | null;
  customerDetails?: string | null;
  payer?: string | null;
  payerParty?: string | null;
  payerDetails?: string | null;
  signer?: Partial<AgreementSigner> | null;
  active: boolean;
  cancellation?: { reason: string; at: Date; by: Types.ObjectId } | null;
  createdBy: Types.ObjectId;
  createdAt: Date;
  version: number;
};

const agreementConflict = () =>
  new ApiError(
    409,
    'VERSION_CONFLICT',
    'Додаткову угоду щойно змінив інший користувач. Завантажте актуальні дані й повторіть зміни.',
  );
const agreementNotFound = () => ApiError.notFound('Додаткову угоду не знайдено');
/** One valid agreement of each kind per calculation (2026-11-29). */
const invoiceTaken = (kind: AgreementKind) => {
  const taken =
    kind === 'TRIPARTITE'
      ? 'На цей розрахунок уже є чинна тристороння додаткова угода'
      : 'На цей розрахунок уже є чинна додаткова угода';
  return new ApiError(
    409,
    'DOCUMENT_TAKEN',
    `${taken}. Нову можна внести лише після скасування попередньої.`,
    { formErrors: [], fieldErrors: { invoiceId: [taken] } },
  );
};
/** The fields of an agreement as typed: its kind is its own (chosen when it was made). */
type AgreementInput = Omit<CreateAgreementData, 'kind'>;
const kindOf = (agreement: Pick<AgreementRecord, 'kind'>): AgreementKind =>
  agreement.kind ?? 'REGULAR';
const numberTaken = (agreementNumber: number) => {
  const message = `Додаткова угода № ${agreementNumber} до цього договору вже є`;
  return new ApiError(409, 'CONFLICT', message, {
    formErrors: [],
    fieldErrors: { agreementNumber: [message] },
  });
};

/** Customer and payer data: the values go to the application's history, never to the audit. */
const CUSTOMER_FIELDS = new Set([
  'customerParty',
  'customerDetails',
  'payer',
  'payerParty',
  'payerDetails',
]);

/**
 * Journals a change of an agreement in the application's «Історія змін» (with the values) and
 * in the audit (our own numbers only).
 */
async function auditAgreement(
  action: AuditAction,
  actor: Actor,
  app: ApplicationDocument,
  agreement: Pick<AgreementRecord, '_id' | 'agreementNumber'>,
  context: RequestContext,
  { changes }: { changes?: FieldChange[] } = {},
  session?: ClientSession,
) {
  await recordDocumentChange(
    {
      applicationId: app._id,
      actorId: actor.id,
      action,
      document: { kind: 'AGREEMENT', id: agreement._id, number: String(agreement.agreementNumber) },
      changes,
    },
    session,
  );
  await recordAudit(
    {
      action,
      actor: actor.id,
      entityType: 'Agreement',
      entityId: agreement._id,
      details: {
        applicationId: String(app._id),
        regNumber: await regNumberOf(app),
        agreement: `дод. угода № ${agreement.agreementNumber}`,
        ...(changes && {
          changes: changes.map((change) =>
            CUSTOMER_FIELDS.has(change.field) ? { field: change.field } : change,
          ),
        }),
      },
    },
    context,
    session,
  );
}

async function toDtos(rows: AgreementRecord[]): Promise<AgreementDto[]> {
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
  return rows.map((row) => ({
    id: String(row._id),
    applicationId: String(row.applicationId),
    contractId: String(row.contractId),
    invoiceId: String(row.invoiceId),
    kind: kindOf(row),
    agreementNumber: row.agreementNumber,
    agreementDate: toIsoDate(row.agreementDate),
    amount: fromKopecks(row.amountKopecks),
    term: row.term ? toIsoDate(row.term) : null,
    customerParty: row.customerParty ?? null,
    customerDetails: row.customerDetails ?? null,
    payer: row.payer ?? null,
    payerParty: row.payerParty ?? null,
    payerDetails: row.payerDetails ?? null,
    signer: signerOf(row.signer),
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

async function loadAgreement(app: ApplicationDocument, id: string) {
  const agreement = await Agreement.findOne({
    _id: id,
    applicationId: app._id,
  }).lean<AgreementRecord>();
  if (!agreement) throw agreementNotFound();
  return agreement;
}

async function loadChangeableAgreement(applicationId: string, id: string, actor: Actor) {
  const app = await loadEditableApplication(applicationId, actor);
  const agreement = await loadAgreement(app, id);
  if (agreement.cancellation) {
    throw new ApiError(
      409,
      'DOCUMENT_CANCELLED',
      'Додаткову угоду скасовано: її не можна змінювати',
    );
  }
  return { app, agreement };
}

async function agreementDto(app: ApplicationDocument, id: string) {
  return (await toDtos([await loadAgreement(app, id)]))[0]!;
}

/** Every agreement of a visible application, cancelled ones too, by number. */
export async function listAgreements(applicationId: string, actor: Actor) {
  const app = await loadApplication(applicationId, actor);
  const rows = await Agreement.find({ applicationId: app._id })
    .sort({ agreementNumber: 1, createdAt: 1 })
    .lean<AgreementRecord[]>();
  return toDtos(rows);
}

/** The contract and the calculation of this application; a new choice must be valid. */
async function loadSources(
  app: ApplicationDocument,
  input: AgreementInput,
  previous?: AgreementRecord,
) {
  const [contract, invoice] = await Promise.all([
    Contract.findOne({ _id: input.contractId, applicationId: app._id })
      .select('contractNumber department connectionType cancellation')
      .lean<{
        _id: Types.ObjectId;
        contractNumber: string;
        department: string;
        connectionType: string;
        cancellation?: unknown;
      }>(),
    Invoice.findOne({ _id: input.invoiceId, applicationId: app._id })
      .select('cancellation')
      .lean<{ _id: Types.ObjectId; cancellation?: unknown }>(),
  ]);
  const changed = (key: 'contractId' | 'invoiceId') =>
    !previous || input[key] !== String(previous[key]);
  if (!contract || (changed('contractId') && contract.cancellation)) {
    throw fieldError('contractId', 'Договір не знайдено або його анульовано: оберіть чинний');
  }
  // A standard connection's cost is fixed in its contract: no additional agreement (2026-12-01).
  if (contract.connectionType === 'STANDARD') {
    throw new ApiError(
      409,
      'STANDARD_CONNECTION',
      'До договору на стандартне приєднання додаткова угода не укладається: вартість приєднання вказано в договорі.',
    );
  }
  if (!invoice || (changed('invoiceId') && invoice.cancellation)) {
    throw fieldError('invoiceId', 'Розрахунок не знайдено або його скасовано: оберіть чинний');
  }
  // An agreement is drawn up on the calculation's bill to this contract (2026-12-12).
  if (changed('invoiceId') || changed('contractId')) {
    const billed = await Bill.exists({
      applicationId: app._id,
      invoiceId: invoice._id,
      contractId: contract._id,
      active: true,
    });
    if (!billed) {
      throw fieldError(
        'invoiceId',
        'До цього розрахунку за цим договором ще немає рахунку: додаткова угода складається на основі рахунку',
      );
    }
  }
  return { contract, invoice };
}

/**
 * One valid agreement of each kind per calculation, numbers unique in the contract whatever the
 * kind (clear messages first).
 */
async function assertFree(input: AgreementInput, kind: AgreementKind, self?: Types.ObjectId) {
  const others = { active: true, ...(self && { _id: mongoose.trusted({ $ne: self }) }) };
  const [invoiceUsed, numberUsed] = await Promise.all([
    Agreement.exists({
      ...others,
      invoiceId: input.invoiceId,
      kind: kind === 'TRIPARTITE' ? kind : mongoose.trusted({ $ne: 'TRIPARTITE' }),
    }),
    Agreement.exists({
      ...others,
      contractId: input.contractId,
      agreementNumber: input.agreementNumber,
    }),
  ]);
  if (invoiceUsed) throw invoiceTaken(kind);
  if (numberUsed) throw numberTaken(input.agreementNumber);
}

/** A tripartite agreement names its payer; an ordinary one has none (2026-11-29). */
function assertPayer(input: AgreementInput, kind: AgreementKind) {
  if (kind === 'TRIPARTITE' && !input.payer) {
    throw fieldError('payer', 'Вкажіть платника за тристоронньою угодою');
  }
}

const valuesOf = (input: AgreementInput, kind: AgreementKind) => ({
  contractId: input.contractId,
  invoiceId: input.invoiceId,
  agreementNumber: input.agreementNumber,
  agreementDate: fromIsoDate(input.agreementDate),
  amountKopecks: toKopecks(input.amount),
  term: input.term ? fromIsoDate(input.term) : null,
  customerParty: input.customerParty,
  customerDetails: input.customerDetails,
  payer: kind === 'TRIPARTITE' ? input.payer : null,
  payerParty: kind === 'TRIPARTITE' ? input.payerParty : null,
  payerDetails: kind === 'TRIPARTITE' ? input.payerDetails : null,
  signer: input.signer,
});

const duplicate = (error: unknown, input: AgreementInput, kind: AgreementKind) => {
  if (!isDuplicateKey(error)) return error;
  const index = String((error as { message?: string }).message ?? '');
  return index.includes('number_per_contract')
    ? numberTaken(input.agreementNumber)
    : invoiceTaken(kind);
};

export async function createAgreement(
  applicationId: string,
  input: CreateAgreementData,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const { contract } = await loadSources(app, input);
  // No signer given: the default one of the contract's department (2026-12-01: from the
  // register of signers), as it stands.
  if (SIGNER_FIELDS.every((field) => !input.signer[field])) {
    input = { ...input, signer: await defaultSigner(contract.department, 'AGREEMENT') };
  }
  assertPayer(input, input.kind);
  await assertDocumentDate(app, 'agreementDate', input.agreementDate, 'Дата додаткової угоди');
  await assertFree(input, input.kind);
  let created;
  try {
    created = await Agreement.create({
      applicationId: app._id,
      kind: input.kind,
      ...valuesOf(input, input.kind),
      createdBy: actor.id,
    });
  } catch (error) {
    throw duplicate(error, input, input.kind);
  }
  await auditAgreement('AGREEMENT_CREATED', actor, app, created, context);
  return agreementDto(app, String(created._id));
}

const dateText = (date?: Date | null) =>
  date ? toIsoDate(date).split('-').reverse().join('.') : null;

/** The fields as the history shows them. */
async function shownOf(row: ReturnType<typeof valuesOf>) {
  const [contract, invoice] = await Promise.all([
    Contract.findById(row.contractId).select('contractNumber').lean(),
    Invoice.findById(row.invoiceId).select('invoiceDate').lean(),
  ]);
  return {
    contract: contract?.contractNumber ?? null,
    invoice: invoice ? `від ${dateText(invoice.invoiceDate)}` : null,
    agreementNumber: String(row.agreementNumber),
    agreementDate: dateText(row.agreementDate),
    amount: formatHryvnias(fromKopecks(row.amountKopecks)),
    term: dateText(row.term),
    customerParty: row.customerParty ?? null,
    customerDetails: row.customerDetails ?? null,
    payer: row.payer ?? null,
    payerParty: row.payerParty ?? null,
    payerDetails: row.payerDetails ?? null,
    // Our own signer, by its fields (2026-11-27).
    ...Object.fromEntries(
      SIGNER_FIELDS.map((field) => [`signer.${field}`, row.signer[field] ?? null]),
    ),
  } as Record<string, string | null>;
}

/** Changes the agreement the user saw (`version`). */
export async function updateAgreement(
  applicationId: string,
  id: string,
  input: AgreementInput & { version: number },
  actor: Actor,
  context: RequestContext,
) {
  const { app, agreement } = await loadChangeableAgreement(applicationId, id, actor);
  if (input.version !== agreement.version) throw agreementConflict();
  const kind = kindOf(agreement);
  assertPayer(input, kind);
  await loadSources(app, input, agreement);
  if (input.agreementDate !== toIsoDate(agreement.agreementDate)) {
    await assertDocumentDate(app, 'agreementDate', input.agreementDate, 'Дата додаткової угоди');
  }
  await assertFree(input, kind, agreement._id);
  const values = valuesOf(input, kind);
  const before = await shownOf({
    contractId: String(agreement.contractId),
    invoiceId: String(agreement.invoiceId),
    agreementNumber: agreement.agreementNumber,
    agreementDate: agreement.agreementDate,
    amountKopecks: agreement.amountKopecks,
    term: agreement.term ?? null,
    customerParty: agreement.customerParty ?? null,
    customerDetails: agreement.customerDetails ?? null,
    payer: agreement.payer ?? null,
    payerParty: agreement.payerParty ?? null,
    payerDetails: agreement.payerDetails ?? null,
    signer: signerOf(agreement.signer),
  });
  const after = await shownOf(values);
  const changes = Object.keys(after)
    .filter((field) => before[field] !== after[field])
    .map((field) => ({ field, from: before[field], to: after[field] }));
  if (changes.length === 0) return agreementDto(app, id);

  try {
    const { matchedCount } = await Agreement.updateOne(
      { _id: agreement._id, version: agreement.version },
      { $set: { ...values, updatedBy: actor.id }, $inc: { version: 1 } },
    );
    if (matchedCount === 0) throw agreementConflict();
  } catch (error) {
    throw duplicate(error, input, kind);
  }
  await auditAgreement(
    'AGREEMENT_UPDATED',
    actor,
    app,
    { _id: agreement._id, agreementNumber: input.agreementNumber },
    context,
    { changes },
  );
  return agreementDto(app, id);
}

/** A cancelled agreement stays in the card (red frame) with its reason; a new one may be made. */
export async function cancelAgreement(
  applicationId: string,
  id: string,
  input: CancelDocumentInput,
  actor: Actor,
  context: RequestContext,
) {
  const { app, agreement } = await loadChangeableAgreement(applicationId, id, actor);
  if (input.version !== agreement.version) throw agreementConflict();
  const { matchedCount } = await Agreement.updateOne(
    { _id: agreement._id, version: agreement.version },
    {
      $set: {
        active: false,
        cancellation: { reason: input.reason, at: clock.now(), by: actor.id },
        updatedBy: actor.id,
      },
      $inc: { version: 1 },
    },
  );
  if (matchedCount === 0) throw agreementConflict();
  await auditAgreement('AGREEMENT_CANCELLED', actor, app, agreement, context);
  return agreementDto(app, id);
}

/** Admin only (enforced by the route): for good. */
export async function deleteAgreement(
  applicationId: string,
  id: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const agreement = await loadAgreement(app, id);
  if (version !== agreement.version) throw agreementConflict();
  await inTransaction(async (session) => {
    const { deletedCount } = await Agreement.deleteOne(
      { _id: agreement._id, version },
      { session },
    );
    if (deletedCount === 0) throw agreementConflict();
    await auditAgreement('AGREEMENT_DELETED', actor, app, agreement, context, {}, session);
  });
}
