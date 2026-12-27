import {
  type AgreementSigner,
  type AuditAction,
  type CancelDocumentInput,
  type ConnectionType,
  type ContractDraftDto,
  formatContractNumber,
  isNonStandardContract,
  type MarkHandoverInput,
  marksResponseDelivery,
  missingContractTerms,
  NON_STANDARD_CONTRACT_FIELDS,
  parseContractNumber,
  type SaveContractData,
} from '@tu-registry/shared';
import mongoose, { type ClientSession } from 'mongoose';
import { ApiError } from '../../utils/ApiError';
import { clock } from '../../utils/clock';
import { inTransaction, isDuplicateKey } from '../../utils/db';
import { Agreement } from '../agreements/agreement.model';
import { handoverState } from '../processing/handover';
import { recomputeProcessing } from '../processing/processing.summary';
import { fromIsoDate, toIsoDate } from '../../utils/kyivDate';
import type { Actor } from '../applications/application.access';
import type { ApplicationDocument } from '../applications/application.dto';
import { loadApplication, loadEditableApplication } from '../applications/application.edit.service';
import { type FieldChange, recordDocumentChange } from '../applications/applicationChange.service';
import { type RequestContext, recordAccessDenied, recordAudit } from '../audit/audit.service';
import { assertUsableDepartment } from '../departments/department.service';
import { assertDocumentDate, fieldError, regNumberOf } from '../documents/document.rules';
import { deleteStoredFile } from '../scans/scan.storage';
import { defaultSigner, signerFields } from '../signers/signer.service';
import type { TechnicalConditionsRecord } from '../technicalConditions/technicalConditions.service';
import { TechnicalConditions } from '../technicalConditions/technicalConditions.model';
import type { TuPaymentRecord } from '../tuPayments/tuPayment.dto';
import { TuPayment } from '../tuPayments/tuPayment.model';
import { type ContractRecord, contractDtos, contractFiles } from './contract.dto';
import { Contract } from './contract.model';

export const contractConflict = () =>
  new ApiError(
    409,
    'VERSION_CONFLICT',
    'Договір щойно змінив інший користувач. Завантажте актуальні дані й повторіть зміни.',
  );
export const contractNotFound = () => ApiError.notFound('Договір не знайдено');
const noTechnicalConditions = () =>
  new ApiError(
    409,
    'NO_TECHNICAL_CONDITIONS',
    'Договір складається за чинними технічними умовами: спершу внесіть ТУ.',
  );
const numberTaken = (contractNumber: string) => {
  const message = `Договір № ${contractNumber} уже є в цьому управлінні`;
  return new ApiError(409, 'CONFLICT', message, {
    formErrors: [],
    fieldErrors: { contractNumber: [message] },
  });
};

/** Customer data: its values go to the application's history, never to the audit. */
const CUSTOMER_FIELDS = new Set([
  'customer',
  'address',
  'representative',
  'comment',
  'customerPerson',
  'customerBasis',
  'handoverEmail',
]);

/**
 * Journals a change of a contract in the application's «Історія змін» (with the values) and in
 * the audit (our own numbers only).
 */
export async function auditContract(
  action: AuditAction,
  actor: Actor,
  app: ApplicationDocument,
  contract: Pick<ContractRecord, '_id' | 'contractNumber'>,
  context: RequestContext,
  { changes, ...extra }: { changes?: FieldChange[] } & Record<string, unknown> = {},
  session?: ClientSession,
) {
  await recordDocumentChange(
    {
      applicationId: app._id,
      actorId: actor.id,
      action,
      document: { kind: 'CONTRACT', id: contract._id, number: contract.contractNumber },
      changes,
    },
    session,
  );
  await recordAudit(
    {
      action,
      actor: actor.id,
      entityType: 'Contract',
      entityId: contract._id,
      details: {
        applicationId: String(app._id),
        regNumber: await regNumberOf(app),
        contractNumber: contract.contractNumber,
        ...extra,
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

/** A contract of this application (another application's is "not found"). */
export async function loadContract(app: ApplicationDocument, id: string) {
  const contract = await Contract.findOne({
    _id: id,
    applicationId: app._id,
  }).lean<ContractRecord>();
  if (!contract) throw contractNotFound();
  return contract;
}

/** A contract open to changes: of an editable application, not cancelled. */
export async function loadChangeableContract(applicationId: string, id: string, actor: Actor) {
  const app = await loadEditableApplication(applicationId, actor);
  const contract = await loadContract(app, id);
  if (contract.cancellation) {
    throw new ApiError(409, 'DOCUMENT_CANCELLED', 'Скасований договір не змінюється');
  }
  return { app, contract };
}

export async function contractDto(app: ApplicationDocument, id: string) {
  return (await contractDtos([await loadContract(app, id)]))[0]!;
}

function validTechnicalConditions(app: ApplicationDocument) {
  return TechnicalConditions.findOne({
    applicationId: app._id,
    active: true,
  }).lean<TechnicalConditionsRecord>();
}

/** The department's largest number + 1, cancelled contracts included (agreed 2026-11-20). */
async function nextSequence(department: string) {
  const last = await Contract.findOne({
    department,
    // The index's own condition, so the query can use it.
    sequence: mongoose.trusted({ $gte: 1 }),
  })
    .sort({ sequence: -1 })
    .select('sequence')
    .lean<{ sequence: number }>();
  return (last?.sequence ?? 0) + 1;
}

/**
 * The place of the number in the sequence of its contract's department, when it is written our
 * way («125», «126-Р»; without the department code since 2026-11-26).
 */
function sequenceOf(contractNumber: string) {
  return parseContractNumber(contractNumber)?.sequence ?? null;
}

/** Every contract of a visible application, cancelled ones too, in the order made. */
export async function listContracts(applicationId: string, actor: Actor) {
  const app = await loadApplication(applicationId, actor);
  const rows = await Contract.find({ applicationId: app._id })
    .sort({ contractDate: 1, createdAt: 1 })
    .lean<ContractRecord[]>();
  return contractDtos(rows);
}

/**
 * What the new contract's form starts with: the valid TU's date, customer and address, and the
 * next number of `department` (the application's by default). When the application already has
 * a valid contract, another one is numbered and dated by hand (agreed 2026-11-20).
 */
export async function contractDraft(
  applicationId: string,
  department: string | undefined,
  actor: Actor,
): Promise<ContractDraftDto> {
  const app = await loadEditableApplication(applicationId, actor);
  const tu = await validTechnicalConditions(app);
  if (!tu) throw noTechnicalConditions();
  const chosen = department ?? app.department;
  const another = await Contract.exists({ applicationId: app._id, cancellation: null });
  return {
    connectionType: tu.connectionType,
    contractNumber: another
      ? null
      : formatContractNumber(await nextSequence(chosen), tu.connectionType === 'RECONSTRUCTION'),
    contractDate: another || !tu.preparedDate ? null : toIsoDate(tu.preparedDate),
    department: chosen,
    customer: tu.customer,
    address: tu.address,
    // Who does what: the TU's, the application's in sets made before the TU had them.
    projectDeveloper: isNonStandardContract(tu.connectionType)
      ? (tu.projectDeveloper ?? app.projectDeveloper ?? null)
      : null,
    meterInstaller: isNonStandardContract(tu.connectionType)
      ? (tu.meterInstaller ?? app.meterInstaller ?? null)
      : null,
  };
}

/**
 * A non-standard contract's own fields (2026-12-16): required, and the operator's signer kept as
 * it is (a new department's default one when there is none or the department changed); the other
 * types have none of them.
 */
async function termsOf(
  connectionType: ConnectionType,
  input: SaveContractData,
  saved?: Pick<ContractRecord, 'department' | 'signer'>,
) {
  if (!isNonStandardContract(connectionType)) {
    return {
      ...Object.fromEntries(NON_STANDARD_CONTRACT_FIELDS.map((field) => [field, null])),
      signer: null,
    };
  }
  const missing = missingContractTerms(connectionType, input);
  if (missing.length > 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', missing[0]![1], {
      formErrors: [],
      fieldErrors: Object.fromEntries(missing.map(([field, message]) => [field, [message]])),
    });
  }
  // The department's one signer of its contracts: the register's for additional agreements.
  const signer: AgreementSigner =
    saved?.signer && saved.department === input.department
      ? signerFields(saved.signer)
      : await defaultSigner(input.department, 'AGREEMENT');
  return {
    ...Object.fromEntries(NON_STANDARD_CONTRACT_FIELDS.map((field) => [field, input[field]])),
    signer,
  };
}

async function assertDates(app: ApplicationDocument, input: SaveContractData) {
  await assertDocumentDate(app, 'contractDate', input.contractDate, 'Дата договору');
  if (input.signedDate) {
    await assertDocumentDate(app, 'signedDate', input.signedDate, 'Дата укладання договору');
  }
}

const valuesOf = async (input: SaveContractData) => ({
  contractNumber: input.contractNumber,
  sequence: sequenceOf(input.contractNumber),
  contractDate: fromIsoDate(input.contractDate),
  department: input.department,
  customer: input.customer,
  address: input.address,
  signedDate: input.signedDate ? fromIsoDate(input.signedDate) : null,
  representative: input.representative,
  comment: input.comment,
});

/** Adds a contract after the valid technical conditions (`version` is ignored). */
export async function createContract(
  applicationId: string,
  input: SaveContractData,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const tu = await validTechnicalConditions(app);
  if (!tu) throw noTechnicalConditions();
  await assertUsableDepartment(input.department);
  await assertDates(app, input);
  const terms = await termsOf(tu.connectionType, input);
  let created;
  try {
    created = await Contract.create({
      ...(await valuesOf(input)),
      ...terms,
      applicationId: app._id,
      technicalConditionsId: tu._id,
      connectionType: tu.connectionType,
      createdBy: actor.id,
    });
  } catch (error) {
    // The same number twice in a department, or two users taking the next one at once.
    if (isDuplicateKey(error)) throw numberTaken(input.contractNumber);
    throw error;
  }
  await auditContract('CONTRACT_CREATED', actor, app, created, context, {
    contractDate: input.contractDate,
  });
  // Its number goes into the search (2026-11-22).
  await recomputeProcessing(app._id);
  return contractDto(app, String(created._id));
}

/** Changes the contract the user saw (`version`). */
export async function updateContract(
  applicationId: string,
  id: string,
  input: SaveContractData & { version: number },
  actor: Actor,
  context: RequestContext,
) {
  const { app, contract } = await loadChangeableContract(applicationId, id, actor);
  if (input.version !== contract.version) throw contractConflict();
  if (input.department !== contract.department) await assertUsableDepartment(input.department);
  await assertDates(app, input);
  const terms = await termsOf(contract.connectionType, input, contract);
  const shown = {
    contractNumber: contract.contractNumber,
    contractDate: toIsoDate(contract.contractDate),
    department: contract.department,
    customer: contract.customer,
    address: contract.address,
    signedDate: contract.signedDate ? toIsoDate(contract.signedDate) : null,
    representative: contract.representative,
    comment: contract.comment,
    ...Object.fromEntries(
      NON_STANDARD_CONTRACT_FIELDS.map((field) => [field, contract[field] ?? null]),
    ),
  } as Record<string, string | null>;
  const next = { ...input, ...terms } as unknown as Record<string, string | null>;
  const changes = Object.keys(shown)
    .filter((field) => shown[field] !== next[field])
    .map((field) => ({ field, from: shown[field] ?? null, to: next[field] ?? null }));
  if (changes.length === 0) return contractDto(app, id);

  try {
    const { matchedCount } = await Contract.updateOne(
      { _id: contract._id, version: contract.version },
      {
        $set: { ...(await valuesOf(input)), ...terms, updatedBy: actor.id },
        $inc: { version: 1 },
      },
    );
    if (matchedCount === 0) throw contractConflict();
  } catch (error) {
    if (isDuplicateKey(error)) throw numberTaken(input.contractNumber);
    throw error;
  }
  await auditContract(
    'CONTRACT_UPDATED',
    actor,
    app,
    { _id: contract._id, contractNumber: input.contractNumber },
    context,
    { changes },
  );
  // Its number, customer and address are searched (2026-11-22, 2026-11-27); its signing date
  // makes the contract concluded (2026-12-27).
  if (
    input.signedDate !== shown.signedDate ||
    input.contractNumber !== contract.contractNumber ||
    input.customer !== contract.customer ||
    input.address !== contract.address
  ) {
    await recomputeProcessing(app._id);
  }
  return contractDto(app, id);
}

/**
 * «Передано замовнику на ознайомлення» (2026-12-27): marked by the registrar once the contract
 * and the invoice for the TU are ready, corrected or taken away (null) until it is concluded.
 */
export async function markHandover(
  applicationId: string,
  id: string,
  { version, handover }: MarkHandoverInput,
  actor: Actor,
  context: RequestContext,
) {
  const { app, contract } = await loadChangeableContract(applicationId, id, actor);
  if (!marksResponseDelivery(actor.role)) {
    await recordAccessDenied(actor.id, { applicationId, required: 'USER' }, context);
    throw ApiError.forbidden('Передачу документів замовнику відмічає реєстратор');
  }
  if (version !== contract.version) throw contractConflict();
  const [contracts, payments, tu] = await Promise.all([
    Contract.find({ applicationId: app._id }).lean<ContractRecord[]>(),
    TuPayment.find({ applicationId: app._id }).lean<TuPaymentRecord[]>(),
    validTechnicalConditions(app),
  ]);
  const state = handoverState(contracts, payments, tu);
  if (state?.dto.contractId !== id) {
    throw new ApiError(
      409,
      'NOTHING_TO_HAND_OVER',
      'Передачу відмічають, коли сформовано рахунок за ТУ і договір, який ще не укладено.',
    );
  }
  if (handover) {
    await assertDocumentDate(app, 'date', handover.date, 'Дата передачі');
    if (handover.date < state.dto.earliest) {
      throw fieldError('date', 'Дата передачі не може бути раніше дати договору чи рахунку');
    }
    // Only to an address the application has at the time.
    const addresses = [app.email, ...(app.extraEmails ?? [])].filter(Boolean);
    if (
      handover.email &&
      handover.email !== contract.handover?.email &&
      !addresses.includes(handover.email)
    ) {
      throw fieldError('email', 'Цієї адреси немає в заяві');
    }
  }
  const { matchedCount } = await Contract.updateOne(
    { _id: contract._id, version },
    {
      ...(handover
        ? {
            $set: {
              handover: {
                date: fromIsoDate(handover.date),
                email: handover.email,
                ...state.invoice,
              },
              updatedBy: actor.id,
            },
          }
        : { $set: { updatedBy: actor.id }, $unset: { handover: 1 } }),
      $inc: { version: 1 },
    },
  );
  if (matchedCount === 0) throw contractConflict();
  const was = contract.handover;
  const changes = [
    {
      field: 'handoverDate',
      from: was ? toIsoDate(was.date) : null,
      to: handover?.date ?? null,
    },
    { field: 'handoverEmail', from: was?.email ?? null, to: handover?.email ?? null },
  ].filter((change) => change.from !== change.to);
  // The same mark for a remade invoice changes no value: the date is told again.
  await auditContract('CONTRACT_UPDATED', actor, app, contract, context, {
    changes:
      changes.length > 0
        ? changes
        : [{ field: 'handoverDate', from: null, to: handover?.date ?? null }],
  });
  return contractDto(app, id);
}

/** A cancelled contract stays in the card (red frame); its number stays taken. */
export async function cancelContract(
  applicationId: string,
  id: string,
  input: Required<CancelDocumentInput>,
  actor: Actor,
  context: RequestContext,
) {
  const { app, contract } = await loadChangeableContract(applicationId, id, actor);
  if (input.version !== contract.version) throw contractConflict();
  const { matchedCount } = await Contract.updateOne(
    { _id: contract._id, version: contract.version },
    {
      $set: { cancellation: { reason: input.reason, at: clock.now(), by: actor.id } },
      $inc: { version: 1 },
    },
  );
  if (matchedCount === 0) throw contractConflict();
  await auditContract('CONTRACT_CANCELLED', actor, app, contract, context);
  // A cancelled contract is not found by its number, like the other documents.
  await recomputeProcessing(app._id);
  return contractDto(app, id);
}

/**
 * Admin only (enforced by the route): removes the contract with its files for good, cancelled
 * or not (a mistake is a mistake). The audit keeps the number.
 */
export async function deleteContract(
  applicationId: string,
  id: string,
  version: number,
  actor: Actor,
  context: RequestContext,
) {
  const app = await loadEditableApplication(applicationId, actor);
  const contract = await loadContract(app, id);
  if (version !== contract.version) throw contractConflict();
  await inTransaction(async (session) => {
    const { deletedCount } = await Contract.deleteOne({ _id: contract._id, version }, { session });
    if (deletedCount === 0) throw contractConflict();
    await auditContract('CONTRACT_DELETED', actor, app, contract, context, {}, session);
    // Its additional agreements go with it (2026-11-27).
    await Agreement.deleteMany({ contractId: contract._id }, { session });
    await recomputeProcessing(app._id, session);
  });
  // After the commit: a failed deletion must not lose the files of a contract still in place.
  await Promise.all(
    contractFiles([contract]).map(({ fileId, type }) => deleteStoredFile(fileId, type)),
  );
}
