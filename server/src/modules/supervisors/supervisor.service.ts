import type {
  CreateInstallationOrganizationData,
  CreateSupervisorData,
  InstallationOrganizationDto,
  SupervisorDto,
  UpdateInstallationOrganizationData,
  UpdateSupervisorData,
} from '@tu-registry/shared';
import type { Types } from 'mongoose';
import type { AuthUser } from '../../types/express';
import { ApiError } from '../../utils/ApiError';
import { isDuplicateKey } from '../../utils/db';
import { type RequestContext, recordAudit } from '../audit/audit.service';
import { InstallationOrganization } from './installationOrganization.model';
import { Supervisor } from './supervisor.model';

type Actor = Pick<AuthUser, 'id'>;
type SupervisorDoc = {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  fullName: string;
  isActive: boolean;
};
type OrganizationDoc = { _id: Types.ObjectId; name: string; shortName: string; isActive: boolean };

const BY_NAME = { locale: 'uk', strength: 2 } as const;

const toDto = (row: SupervisorDoc): SupervisorDto => ({
  id: String(row._id),
  organizationId: String(row.organizationId),
  fullName: row.fullName,
  isActive: row.isActive,
});

const toOrganizationDto = (row: OrganizationDoc): InstallationOrganizationDto => ({
  id: String(row._id),
  name: row.name,
  shortName: row.shortName,
  isActive: row.isActive,
});

const duplicateName = () =>
  new ApiError(409, 'CONFLICT', 'В організації вже є відповідальна особа з таким ПІБ', {
    formErrors: [],
    fieldErrors: { fullName: ['В організації вже є відповідальна особа з таким ПІБ'] },
  });

/** Which of the two names is taken: each is unique in the register. */
async function duplicateOrganization(input: { name?: string; shortName?: string }, id?: string) {
  const fieldErrors: Record<string, string[]> = {};
  for (const field of ['name', 'shortName'] as const) {
    const value = input[field];
    if (value === undefined) continue;
    const taken = await InstallationOrganization.findOne({ [field]: value })
      .collation(BY_NAME)
      .select('_id')
      .lean();
    if (taken && String(taken._id) !== id) {
      fieldErrors[field] = [
        field === 'name' ? 'Організація з такою назвою вже є' : 'Така скорочена назва вже є',
      ];
    }
  }
  const message = Object.values(fieldErrors)[0]?.[0] ?? 'Така організація вже є';
  return new ApiError(409, 'CONFLICT', message, { formErrors: [], fieldErrors });
}

/** The whole register of organizations, by the short name. */
export async function listInstallationOrganizations() {
  const rows = await InstallationOrganization.find()
    .collation(BY_NAME)
    .sort({ shortName: 1 })
    .lean<OrganizationDoc[]>();
  return rows.map(toOrganizationDto);
}

/** One of the register, for a choice in an installation. */
export async function findInstallationOrganization(id: string) {
  return InstallationOrganization.findById(id).lean<OrganizationDoc>();
}

export async function createInstallationOrganization(
  input: CreateInstallationOrganizationData,
  actor: Actor,
  context: RequestContext,
) {
  let created;
  try {
    created = await InstallationOrganization.create({ ...input, createdBy: actor.id });
  } catch (error) {
    if (isDuplicateKey(error)) throw await duplicateOrganization(input);
    throw error;
  }
  await recordAudit(
    {
      action: 'INSTALLATION_ORGANIZATION_CREATED',
      actor: actor.id,
      entityType: 'InstallationOrganization',
      entityId: created._id,
      details: { name: created.shortName },
    },
    context,
  );
  return toOrganizationDto(created.toObject() as unknown as OrganizationDoc);
}

/** The names or the status. Installations already made keep the names they were made with. */
export async function updateInstallationOrganization(
  id: string,
  input: UpdateInstallationOrganizationData,
  actor: Actor,
  context: RequestContext,
) {
  const row = await InstallationOrganization.findById(id);
  if (!row) throw ApiError.notFound('Монтажну організацію не знайдено');
  const fields = ['name', 'shortName', 'isActive'] as const;
  const changes = fields
    .filter((field) => input[field] !== undefined && input[field] !== row[field])
    .map((field) => ({ field, from: row[field], to: input[field] }));
  if (changes.length === 0) return toOrganizationDto(row.toObject() as unknown as OrganizationDoc);

  row.set({ ...Object.fromEntries(changes.map((c) => [c.field, c.to])), updatedBy: actor.id });
  try {
    await row.save();
  } catch (error) {
    if (isDuplicateKey(error)) throw await duplicateOrganization(input, id);
    throw error;
  }
  const deactivated = changes.some((c) => c.field === 'isActive' && c.to === false);
  await recordAudit(
    {
      action: deactivated
        ? 'INSTALLATION_ORGANIZATION_DEACTIVATED'
        : 'INSTALLATION_ORGANIZATION_UPDATED',
      actor: actor.id,
      entityType: 'InstallationOrganization',
      entityId: row._id,
      details: { name: row.shortName, changes },
    },
    context,
  );
  return toOrganizationDto(row.toObject() as unknown as OrganizationDoc);
}

/** The people of every organization, by name. */
export async function listSupervisors() {
  const rows = await Supervisor.find()
    .collation(BY_NAME)
    .sort({ fullName: 1 })
    .lean<SupervisorDoc[]>();
  return rows.map(toDto);
}

/** One of the register, for a choice in an installation. */
export async function findSupervisor(id: string) {
  return Supervisor.findById(id).lean<SupervisorDoc>();
}

export async function createSupervisor(
  input: CreateSupervisorData,
  actor: Actor,
  context: RequestContext,
) {
  const organization = await findInstallationOrganization(input.organizationId);
  if (!organization) {
    const message = 'Монтажну організацію не знайдено';
    throw new ApiError(400, 'VALIDATION_ERROR', message, {
      formErrors: [],
      fieldErrors: { organizationId: [message] },
    });
  }
  let created;
  try {
    created = await Supervisor.create({ ...input, createdBy: actor.id });
  } catch (error) {
    if (isDuplicateKey(error)) throw duplicateName();
    throw error;
  }
  await recordAudit(
    {
      action: 'SUPERVISOR_CREATED',
      actor: actor.id,
      entityType: 'Supervisor',
      entityId: created._id,
      details: { name: `${organization.shortName} — ${created.fullName}` },
    },
    context,
  );
  return toDto(created.toObject() as unknown as SupervisorDoc);
}

/** The name or the status. Installations already made keep the name they were made with. */
export async function updateSupervisor(
  id: string,
  input: UpdateSupervisorData,
  actor: Actor,
  context: RequestContext,
) {
  const row = await Supervisor.findById(id);
  if (!row) throw ApiError.notFound('Відповідальну особу не знайдено');
  const fields = ['fullName', 'isActive'] as const;
  const changes = fields
    .filter((field) => input[field] !== undefined && input[field] !== row[field])
    .map((field) => ({ field, from: row[field], to: input[field] }));
  if (changes.length === 0) return toDto(row.toObject() as unknown as SupervisorDoc);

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
      action: deactivated ? 'SUPERVISOR_DEACTIVATED' : 'SUPERVISOR_UPDATED',
      actor: actor.id,
      entityType: 'Supervisor',
      entityId: row._id,
      details: { name: row.fullName, changes },
    },
    context,
  );
  return toDto(row.toObject() as unknown as SupervisorDoc);
}

/**
 * The first ones, as agreed (2026-12-02): МД and СВП into an empty register of organizations,
 * «Тімофєєв С.О.» of МД and «Людковський В.О.» of СВП into an empty register of people. The
 * people put in before the organizations (2026-12-02, the same day) get theirs: by the same
 * pairs, else МД.
 */
export const INITIAL_ORGANIZATIONS = [
  { name: 'Монтажна дільниця', shortName: 'МД', people: ['Тімофєєв С.О.'] },
  { name: 'Служба врізок та підключень', shortName: 'СВП', people: ['Людковський В.О.'] },
];

export async function ensureInitialSupervisors() {
  let organizations = 0;
  let people = 0;
  if (!(await InstallationOrganization.exists({}))) {
    await InstallationOrganization.insertMany(
      INITIAL_ORGANIZATIONS.map(({ name, shortName }) => ({ name, shortName })),
    );
    organizations = INITIAL_ORGANIZATIONS.length;
  }
  const ids = new Map(
    (await InstallationOrganization.find().lean<OrganizationDoc[]>()).map((row) => [
      row.shortName,
      row._id,
    ]),
  );
  const organizationOf = (fullName: string) =>
    ids.get(
      INITIAL_ORGANIZATIONS.find((row) => row.people.includes(fullName))?.shortName ?? 'МД',
    ) ?? [...ids.values()][0];
  if (!(await Supervisor.exists({}))) {
    const rows = INITIAL_ORGANIZATIONS.flatMap((row) =>
      row.people.map((fullName) => ({ fullName, organizationId: organizationOf(fullName) })),
    );
    await Supervisor.insertMany(rows);
    people = rows.length;
  }
  const orphans = await Supervisor.collection
    .find({ organizationId: { $exists: false } })
    .toArray();
  for (const orphan of orphans) {
    await Supervisor.collection.updateOne(
      { _id: orphan._id },
      { $set: { organizationId: organizationOf(String(orphan.fullName)) } },
    );
  }
  return { organizations, people, linked: orphans.length };
}
