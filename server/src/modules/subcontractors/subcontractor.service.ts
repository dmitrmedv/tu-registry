import {
  type CreateSubcontractorData,
  SUBCONTRACTOR_FIELDS,
  type SubcontractorDetails,
  type SubcontractorDto,
  type UpdateSubcontractorData,
} from '@tu-registry/shared';
import type { Types } from 'mongoose';
import type { AuthUser } from '../../types/express';
import { ApiError } from '../../utils/ApiError';
import { isDuplicateKey } from '../../utils/db';
import { type RequestContext, recordAudit } from '../audit/audit.service';
import { Subcontractor } from './subcontractor.model';

type Actor = Pick<AuthUser, 'id'>;
type SubcontractorDoc = SubcontractorDetails & { _id: Types.ObjectId; isActive: boolean };

const BY_NAME = { locale: 'uk', strength: 2 } as const;

/** The details as a subcontract keeps them. */
export const detailsOf = (row: SubcontractorDetails): SubcontractorDetails =>
  Object.fromEntries(
    SUBCONTRACTOR_FIELDS.map((field) => [field, row[field] ?? null]),
  ) as SubcontractorDetails;

const toDto = (row: SubcontractorDoc): SubcontractorDto => ({
  id: String(row._id),
  ...detailsOf(row),
  isActive: row.isActive,
});

const duplicateName = () =>
  new ApiError(409, 'CONFLICT', 'Субпідрядник з такою назвою вже є', {
    formErrors: [],
    fieldErrors: { name: ['Субпідрядник з такою назвою вже є'] },
  });

/** The whole register, by name; `active` narrows it (the subcontract's choice). */
export async function listSubcontractors(query: { active?: 'true' | 'false' }) {
  const rows = await Subcontractor.find(query.active ? { isActive: query.active === 'true' } : {})
    .collation(BY_NAME)
    .sort({ name: 1 })
    .lean<SubcontractorDoc[]>();
  return rows.map(toDto);
}

/** An active subcontractor, for a new choice in a subcontract. */
export async function findSubcontractor(id: string) {
  return Subcontractor.findById(id).lean<SubcontractorDoc>();
}

export async function createSubcontractor(
  input: CreateSubcontractorData,
  actor: Actor,
  context: RequestContext,
) {
  let created;
  try {
    created = await Subcontractor.create({ ...input, createdBy: actor.id });
  } catch (error) {
    if (isDuplicateKey(error)) throw duplicateName();
    throw error;
  }
  await recordAudit(
    {
      action: 'SUBCONTRACTOR_CREATED',
      actor: actor.id,
      entityType: 'Subcontractor',
      entityId: created._id,
      details: { name: created.name },
    },
    context,
  );
  return toDto(created.toObject() as unknown as SubcontractorDoc);
}

/** Details or the status. Subcontracts already made keep the details they were made with. */
export async function updateSubcontractor(
  id: string,
  input: UpdateSubcontractorData,
  actor: Actor,
  context: RequestContext,
) {
  const row = await Subcontractor.findById(id);
  if (!row) throw ApiError.notFound('Субпідрядника не знайдено');
  const fields = [...SUBCONTRACTOR_FIELDS, 'isActive'] as const;
  const changes = fields
    .filter((field) => input[field] !== undefined && input[field] !== (row[field] ?? null))
    .map((field) => ({ field, from: row[field] ?? null, to: input[field] ?? null }));
  if (changes.length === 0) return toDto(row.toObject() as unknown as SubcontractorDoc);

  row.set({ ...Object.fromEntries(changes.map((c) => [c.field, c.to])), updatedBy: actor.id });
  try {
    await row.save();
  } catch (error) {
    if (isDuplicateKey(error)) throw duplicateName();
    throw error;
  }
  const deactivated = changes.some((c) => c.field === 'isActive' && c.to === false);
  await recordAudit(
    {
      action: deactivated ? 'SUBCONTRACTOR_DEACTIVATED' : 'SUBCONTRACTOR_UPDATED',
      actor: actor.id,
      entityType: 'Subcontractor',
      entityId: row._id,
      details: { name: row.name, changes },
    },
    context,
  );
  return toDto(row.toObject() as unknown as SubcontractorDoc);
}
