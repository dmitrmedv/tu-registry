import {
  type CreateDesignOrganizationData,
  type DesignOrganizationDto,
  isLicenseExpired,
  type UpdateDesignOrganizationData,
} from '@tu-registry/shared';
import type { Types } from 'mongoose';
import type { AuthUser } from '../../types/express';
import { ApiError } from '../../utils/ApiError';
import { isDuplicateKey } from '../../utils/db';
import { fromIsoDate, kyivToday, toIsoDate } from '../../utils/kyivDate';
import { type RequestContext, recordAudit } from '../audit/audit.service';
import { DesignOrganization } from './designOrganization.model';

type Actor = Pick<AuthUser, 'id'>;
type DesignOrganizationDoc = { _id: Types.ObjectId; name: string; licenseValidUntil: Date };

const BY_NAME = { locale: 'uk', strength: 2 } as const;

const toDto = (row: DesignOrganizationDoc): DesignOrganizationDto => ({
  id: String(row._id),
  name: row.name,
  licenseValidUntil: toIsoDate(row.licenseValidUntil),
});

const duplicateName = () =>
  new ApiError(409, 'CONFLICT', 'Проєктна організація з такою назвою вже є', {
    formErrors: [],
    fieldErrors: { name: ['Проєктна організація з такою назвою вже є'] },
  });

/** The whole register, by name: the project's form shows the expired ones as unavailable. */
export async function listDesignOrganizations() {
  const rows = await DesignOrganization.find()
    .collation(BY_NAME)
    .sort({ name: 1 })
    .lean<DesignOrganizationDoc[]>();
  return rows.map(toDto);
}

/**
 * The organization chosen anew in a project (2026-12-12): it must be in the register and its
 * license not run out before today (Kyiv). The refusal is next to the field.
 */
export async function chosenDesignOrganization(id: string) {
  const row = await DesignOrganization.findById(id).lean<DesignOrganizationDoc>();
  const refuse = (message: string) =>
    new ApiError(400, 'VALIDATION_ERROR', message, {
      formErrors: [],
      fieldErrors: { designOrganizationId: [message] },
    });
  if (!row) throw refuse('Проєктну організацію не знайдено');
  const until = toIsoDate(row.licenseValidUntil);
  if (isLicenseExpired(until, kyivToday().iso)) {
    const [year, month, day] = until.split('-');
    throw refuse(`Ліцензія проєктної організації закінчилась ${day}.${month}.${year}`);
  }
  return row;
}

export async function createDesignOrganization(
  input: CreateDesignOrganizationData,
  actor: Actor,
  context: RequestContext,
) {
  let created;
  try {
    created = await DesignOrganization.create({
      name: input.name,
      licenseValidUntil: fromIsoDate(input.licenseValidUntil),
      createdBy: actor.id,
    });
  } catch (error) {
    if (isDuplicateKey(error)) throw duplicateName();
    throw error;
  }
  await recordAudit(
    {
      action: 'DESIGN_ORGANIZATION_CREATED',
      actor: actor.id,
      entityType: 'DesignOrganization',
      entityId: created._id,
      details: { name: created.name, licenseValidUntil: input.licenseValidUntil },
    },
    context,
  );
  return toDto(created.toObject());
}

/** The name or the license date. Projects already entered keep the name they were made with. */
export async function updateDesignOrganization(
  id: string,
  input: UpdateDesignOrganizationData,
  actor: Actor,
  context: RequestContext,
) {
  const row = await DesignOrganization.findById(id);
  if (!row) throw ApiError.notFound('Проєктну організацію не знайдено');
  const current = { name: row.name, licenseValidUntil: toIsoDate(row.licenseValidUntil) };
  const changes = (['name', 'licenseValidUntil'] as const)
    .filter((field) => input[field] !== undefined && input[field] !== current[field])
    .map((field) => ({ field, from: current[field], to: input[field]! }));
  if (changes.length === 0) return toDto(row.toObject());

  row.set({
    ...Object.fromEntries(
      changes.map(({ field, to }) => [field, field === 'name' ? to : fromIsoDate(to)]),
    ),
    updatedBy: actor.id,
  });
  try {
    await row.save();
  } catch (error) {
    if (isDuplicateKey(error)) throw duplicateName();
    throw error;
  }
  await recordAudit(
    {
      action: 'DESIGN_ORGANIZATION_UPDATED',
      actor: actor.id,
      entityType: 'DesignOrganization',
      entityId: row._id,
      details: { name: row.name, changes },
    },
    context,
  );
  return toDto(row.toObject());
}
