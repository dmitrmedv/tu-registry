import {
  type AgreementSigner,
  type CreateSignerData,
  EMPTY_SIGNER,
  SIGNER_FIELDS,
  type SignerDocument,
  type SignerDto,
  type UpdateSignerData,
} from '@tu-registry/shared';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import type { AuthUser } from '../../types/express';
import { ApiError } from '../../utils/ApiError';
import { inTransaction } from '../../utils/db';
import { type RequestContext, recordAudit } from '../audit/audit.service';
import { assertUsableDepartment } from '../departments/department.service';
import { Signer } from './signer.model';

type Actor = Pick<AuthUser, 'id' | 'role' | 'department'>;
type SignerDoc = AgreementSigner & {
  _id: Types.ObjectId;
  department: string;
  documents: SignerDocument[];
  defaultFor: SignerDocument[];
  isActive: boolean;
};

const isAdmin = (actor: Actor) => actor.role === 'ADMIN';

const toDto = (row: SignerDoc): SignerDto => ({
  id: String(row._id),
  department: row.department,
  ...signerFields(row),
  documents: row.documents,
  defaultFor: row.defaultFor,
  isActive: row.isActive,
});

/** The fields a document copies: every one present, null when not set. */
export const signerFields = (row?: Partial<AgreementSigner> | null): AgreementSigner =>
  Object.fromEntries(
    SIGNER_FIELDS.map((field) => [field, row?.[field] ?? EMPTY_SIGNER[field]]),
  ) as AgreementSigner;

const notFound = () => ApiError.notFound('Підписанта не знайдено');
const otherDepartment = () =>
  new ApiError(403, 'FORBIDDEN', 'Підписантів іншого управління змінює лише адміністратор', {
    formErrors: [],
    fieldErrors: { department: ['Підписантів іншого управління змінює лише адміністратор'] },
  });

/**
 * The signers an actor sees: an admin's of any department (or all), a user's of their own
 * department only — the documents they make are of it.
 */
export async function listSigners(
  query: { department?: string; document?: SignerDocument },
  actor: Actor,
) {
  const department = isAdmin(actor) ? query.department : actor.department;
  const rows = await Signer.find({
    ...(department && { department }),
    ...(query.document && { documents: query.document }),
  })
    .sort({ department: 1, isActive: -1, name: 1 })
    .lean<SignerDoc[]>();
  return rows.map(toDto);
}

/** The default signer of `department` for `document`; every field null when there is none. */
export async function defaultSigner(department: string, document: SignerDocument) {
  const row = await Signer.findOne({ department, isActive: true, defaultFor: document }).lean<
    Partial<AgreementSigner>
  >();
  return signerFields(row);
}

/**
 * The signer a document is signed by (2026-12-02): the one chosen from the register (active, of
 * the department, signing that kind of document) or, none chosen, the department's default one.
 * The document keeps a copy of its fields and the register's id.
 */
export async function chosenSigner(
  department: string,
  document: SignerDocument,
  id?: string,
): Promise<{ id: Types.ObjectId; fields: AgreementSigner }> {
  const row = await Signer.findOne({
    department,
    isActive: true,
    documents: document,
    ...(id ? { _id: id } : { defaultFor: document }),
  }).lean<SignerDoc>();
  if (row) return { id: row._id, fields: signerFields(row) };
  if (id) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Підписанта немає серед чинних підписантів управління',
      {
        formErrors: [],
        fieldErrors: { signerId: ['Оберіть чинного підписанта управління'] },
      },
    );
  }
  throw new ApiError(
    409,
    'NO_SIGNER',
    'Для управління не задано підписанта цього документа за замовчуванням: додайте його на сторінці «Підписанти».',
  );
}

/** One default per department and kind of document: the others give theirs up. */
async function takeDefaults(
  department: string,
  id: Types.ObjectId,
  kinds: SignerDocument[],
  session: ClientSession,
) {
  if (kinds.length === 0) return;
  await Signer.updateMany(
    { department, _id: mongoose.trusted({ $ne: id }) },
    { $pull: { defaultFor: mongoose.trusted({ $in: kinds }) } },
    { session },
  );
}

async function audit(
  action: 'SIGNER_CREATED' | 'SIGNER_UPDATED' | 'SIGNER_DEACTIVATED',
  actor: Actor,
  row: { _id: Types.ObjectId; department: string; name?: string | null },
  context: RequestContext,
  changes?: { field: string; from: unknown; to: unknown }[],
) {
  await recordAudit(
    {
      action,
      actor: actor.id,
      entityType: 'Signer',
      entityId: row._id,
      details: { name: row.name ?? '', department: row.department, ...(changes && { changes }) },
    },
    context,
  );
}

export async function createSigner(input: CreateSignerData, actor: Actor, context: RequestContext) {
  if (!isAdmin(actor) && input.department !== actor.department) throw otherDepartment();
  await assertUsableDepartment(input.department);
  const created = await inTransaction(async (session) => {
    const [row] = await Signer.create([{ ...input, createdBy: actor.id }], { session });
    await takeDefaults(input.department, row!._id, input.defaultFor, session);
    return row!;
  });
  await audit('SIGNER_CREATED', actor, created, context);
  return toDto(created.toObject() as unknown as SignerDoc);
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  [...a].sort().join() === [...b].sort().join();

export async function updateSigner(
  id: string,
  input: UpdateSignerData,
  actor: Actor,
  context: RequestContext,
) {
  const current = await Signer.findById(id).lean<SignerDoc>();
  // Another department's signer is not there for a user (like another department's application).
  if (!current || (!isAdmin(actor) && current.department !== actor.department)) throw notFound();
  const department = input.department ?? current.department;
  if (department !== current.department) {
    if (!isAdmin(actor)) throw otherDepartment();
    await assertUsableDepartment(department);
  }
  const documents = input.documents ?? current.documents;
  const isActive = input.isActive ?? current.isActive;
  // A deactivated signer is nobody's default; a kind no longer signed is no default either.
  const defaultFor = isActive
    ? (input.defaultFor ?? current.defaultFor).filter((kind) => documents.includes(kind))
    : [];
  const next = {
    department,
    ...signerFields({ ...current, ...input }),
    documents,
    defaultFor,
    isActive,
  };
  const changes = (Object.keys(next) as (keyof typeof next)[])
    .filter((field) => {
      const from = current[field] ?? null;
      const to = next[field];
      return Array.isArray(to) ? !sameList(from as string[], to) : from !== to;
    })
    .map((field) => ({ field, from: current[field] ?? null, to: next[field] }));
  if (changes.length === 0) return toDto(current);

  await inTransaction(async (session) => {
    await Signer.updateOne(
      { _id: current._id },
      { $set: { ...next, updatedBy: actor.id } },
      {
        session,
      },
    );
    await takeDefaults(department, current._id, defaultFor, session);
  });
  const deactivated = current.isActive && !isActive;
  await audit(
    deactivated ? 'SIGNER_DEACTIVATED' : 'SIGNER_UPDATED',
    actor,
    { _id: current._id, department, name: next.name },
    context,
    changes,
  );
  return toDto({ ...current, ...next });
}
