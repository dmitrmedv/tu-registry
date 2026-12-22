import {
  type CreateEngineerInput,
  type Department,
  type EngineerDto,
  type LinkableUserDto,
  seesAllDepartments,
  type UpdateEngineerInput,
} from '@tu-registry/shared';
import mongoose, { type Types } from 'mongoose';
import type { AuthUser } from '../../types/express';
import { ApiError } from '../../utils/ApiError';
import { isDuplicateKey } from '../../utils/db';
import { type RequestContext, recordAudit } from '../audit/audit.service';
import { assertUsableDepartment } from '../departments/department.service';
import { User } from '../users/user.model';
import { Engineer } from './engineer.model';

type Actor = Pick<AuthUser, 'id' | 'role' | 'department'>;
type EngineerDoc = {
  _id: unknown;
  fullName: string;
  department: string;
  isActive: boolean;
  userId?: Types.ObjectId | null;
};
type UserNames = Map<string, string>;

const BY_NAME = { locale: 'uk', strength: 2 } as const;

const toDto = (engineer: EngineerDoc, users: UserNames = new Map()): EngineerDto => ({
  id: String(engineer._id),
  fullName: engineer.fullName,
  department: engineer.department,
  isActive: engineer.isActive,
  user: engineer.userId
    ? { id: String(engineer.userId), fullName: users.get(String(engineer.userId)) ?? '' }
    : null,
});

async function userNames(rows: EngineerDoc[]): Promise<UserNames> {
  const ids = rows.flatMap((row) => (row.userId ? [row.userId] : []));
  if (ids.length === 0) return new Map();
  const users = await User.find({ _id: mongoose.trusted({ $in: ids }) }, { fullName: 1 }).lean();
  return new Map(users.map((user) => [String(user._id), user.fullName]));
}

const linkError = (message: string) =>
  new ApiError(400, 'VALIDATION_ERROR', message, {
    formErrors: [],
    fieldErrors: { userId: [message] },
  });

/**
 * Who may sign in as an engineer (2026-12-19): an active engineer or VTV head; an engineer of
 * this very department (a VTV head works for every one).
 */
async function assertLinkable(userId: string, department: string) {
  const user = await User.findById(userId).lean();
  if (!user || !user.isActive) throw linkError('Користувача не знайдено або його вимкнено');
  if (user.role !== 'ENGINEER' && user.role !== 'VTV_HEAD') {
    throw linkError('Привʼязати можна інженера ВТВ або начальника ВТВ');
  }
  if (user.role === 'ENGINEER' && user.department !== department) {
    throw linkError('Інженер ВТВ має бути з того ж управління');
  }
}

const duplicateName = () =>
  new ApiError(409, 'CONFLICT', 'Інженер з таким ПІБ в управлінні вже є', {
    formErrors: [],
    fieldErrors: { fullName: ['Інженер з таким ПІБ в управлінні вже є'] },
  });

/** A user sees their department's engineers only, whatever they ask for; an admin or VTV head any. */
export async function listEngineers(
  actor: Pick<Actor, 'role' | 'department'>,
  query: { department?: Department; active?: 'true' | 'false' },
) {
  const department = seesAllDepartments(actor.role) ? query.department : actor.department;
  const rows = await Engineer.find({
    ...(department && { department }),
    ...(query.active && { isActive: query.active === 'true' }),
  })
    .collation(BY_NAME)
    .sort({ department: 1, fullName: 1 })
    .lean<EngineerDoc[]>();
  const users = await userNames(rows);
  return rows.map((row) => toDto(row, users));
}

export async function createEngineer(
  input: CreateEngineerInput,
  actor: Actor,
  context: RequestContext,
) {
  const { fullName, department } = input as { fullName: string; department: Department };
  await assertUsableDepartment(department);
  let created;
  try {
    created = await Engineer.create({ fullName, department, createdBy: actor.id });
  } catch (error) {
    if (isDuplicateKey(error)) throw duplicateName();
    throw error;
  }
  await recordAudit(
    {
      action: 'ENGINEER_CREATED',
      actor: actor.id,
      entityType: 'Engineer',
      entityId: created._id,
      details: { fullName, department },
    },
    context,
  );
  return toDto(created.toObject());
}

/**
 * Renaming, deactivating, activating again, linking a user. Documents already naming them are
 * not touched.
 */
export async function updateEngineer(
  id: string,
  input: UpdateEngineerInput,
  actor: Actor,
  context: RequestContext,
) {
  const engineer = await Engineer.findById(id);
  if (!engineer) throw ApiError.notFound('Інженера не знайдено');
  const next = input as { fullName?: string; isActive?: boolean; userId?: string | null };
  const changes: { field: string; from: unknown; to: unknown }[] = (
    ['fullName', 'isActive'] as const
  )
    .filter((field) => next[field] !== undefined && next[field] !== engineer[field])
    .map((field) => ({ field, from: engineer[field], to: next[field] }));
  const currentUser = engineer.userId ? String(engineer.userId) : null;
  if (next.userId !== undefined && next.userId !== currentUser) {
    if (next.userId) await assertLinkable(next.userId, engineer.department);
    changes.push({ field: 'userId', from: currentUser, to: next.userId });
  }
  const dto = async () => {
    const plain = engineer.toObject() as EngineerDoc;
    return toDto(plain, await userNames([plain]));
  };
  if (changes.length === 0) return dto();

  engineer.set({ ...Object.fromEntries(changes.map((c) => [c.field, c.to])), updatedBy: actor.id });
  try {
    await engineer.save();
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw error.keyPattern?.userId
        ? linkError('Цей користувач уже привʼязаний до іншого інженера управління')
        : duplicateName();
    }
    throw error;
  }
  const deactivated = changes.some((c) => c.field === 'isActive' && c.to === false);
  await recordAudit(
    {
      action: deactivated ? 'ENGINEER_DEACTIVATED' : 'ENGINEER_UPDATED',
      actor: actor.id,
      entityType: 'Engineer',
      entityId: engineer._id,
      details: { fullName: engineer.fullName, department: engineer.department, changes },
    },
    context,
  );
  return dto();
}

/**
 * The accounts an engineer may be linked to (2026-12-19): ВТВ engineers and heads, inactive too
 * (a link already made stays shown). Only what the dialog needs, not the users' list.
 */
export async function listLinkableUsers(): Promise<LinkableUserDto[]> {
  const users = await User.find(
    { role: mongoose.trusted({ $in: ['ENGINEER', 'VTV_HEAD'] }) },
    { fullName: 1, login: 1, role: 1, department: 1, isActive: 1 },
  )
    .collation({ locale: 'uk' })
    .sort({ fullName: 1 })
    .lean();
  return users.map((u) => ({
    id: String(u._id),
    fullName: u.fullName,
    login: u.login,
    role: u.role as LinkableUserDto['role'],
    department: u.department,
    isActive: u.isActive,
  }));
}
