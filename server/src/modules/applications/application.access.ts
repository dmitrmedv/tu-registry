import { type Department, seesAllDepartments } from '@tu-registry/shared';
import type { AuthUser } from '../../types/express';
import { ApiError } from '../../utils/ApiError';
import { type RequestContext, recordAccessDenied } from '../audit/audit.service';
import { assertUsableDepartment } from '../departments/department.service';

export type Actor = Pick<
  AuthUser,
  'id' | 'role' | 'department' | 'canManageRegistration' | 'engineerIds'
>;

export const isAdmin = (actor: Pick<AuthUser, 'role'>) => actor.role === 'ADMIN';

/**
 * The department a user is limited to; undefined for an admin or a VTV head, who see every
 * department (2026-12-19).
 */
export const departmentScope = (actor: Pick<AuthUser, 'role' | 'department'>) =>
  seesAllDepartments(actor.role) ? undefined : actor.department;

/**
 * Users work with their own department's applications only (stage 13); admins and VTV heads
 * with all (2026-12-19).
 */
export const canAccess = (
  app: { department: Department; assignment?: { engineerId: unknown } | null },
  actor: Pick<AuthUser, 'role' | 'department' | 'engineerIds'>,
) => {
  if (seesAllDepartments(actor.role)) return true;
  if (app.department !== actor.department) return false;
  // A ВТВ engineer: only the applications assigned to them (2026-12-19).
  if (actor.role === 'ENGINEER') {
    return (
      !!app.assignment && (actor.engineerIds ?? []).includes(String(app.assignment.engineerId))
    );
  }
  return true;
};

/** For a ВТВ engineer, the engineers whose applications they see; undefined for others. */
export const assignedScope = (actor: Pick<AuthUser, 'role' | 'engineerIds'>) =>
  actor.role === 'ENGINEER' ? (actor.engineerIds ?? []) : undefined;

/**
 * Another department's application is "not found" for a user, not "forbidden": even its
 * existence is not revealed.
 */
export const applicationNotFound = () => ApiError.notFound('Заяву не знайдено');

/**
 * Where a new application is registered: an admin chooses (their own department by default),
 * a user always registers into their own. Naming another department is refused and audited.
 */
export async function registrationDepartment(
  actor: Pick<AuthUser, 'id' | 'role' | 'department'>,
  requested: Department | undefined,
  context: RequestContext,
) {
  if (!isAdmin(actor) && requested && requested !== actor.department) {
    await recordAccessDenied(actor.id, { department: requested, required: 'ADMIN' }, context);
    throw ApiError.forbidden('Реєструвати заяви можна лише у своєму управлінні');
  }
  const department = (isAdmin(actor) && requested) || actor.department;
  // Also a user's own department: nothing new goes into an archived one.
  await assertUsableDepartment(department);
  return department;
}
