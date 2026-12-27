import {
  type ApplicationDto,
  canAssignEngineers,
  canCreateResponses,
  marksResponseDelivery,
  canRegisterApplications,
  seesAllDepartments,
  type UserDto,
} from '@tu-registry/shared';

/**
 * What the UI offers to whom. Mirrors the server rules (the server always decides): a user
 * works with their department's applications — content and annulment for anyone there,
 * date/number for "authorized" users there; an admin everywhere, plus moving an application
 * to another department, restoring and deleting. Annulled applications cannot be edited.
 */
type User = Pick<UserDto, 'role' | 'department' | 'canManageRegistration'>;
type Application = Pick<ApplicationDto, 'department' | 'status'>;

const isAdmin = (user: User) => user.role === 'ADMIN';
const isActive = (app: Application) => app.status === 'ACTIVE';
// A VTV head works with every department, like an admin (2026-12-19).
const worksWith = (app: Application, user: User) =>
  seesAllDepartments(user.role) || app.department === user.department;

// The application itself — its fields, scan and annulment — is edited by those who register
// applications; the ВТВ's engineers and head handle the documents only (2026-12-19).
const editsApplications = (user: User) => canRegisterApplications(user.role);

export const canEdit = (app: Application, user: User) =>
  isActive(app) && worksWith(app, user) && editsApplications(user);

export const canEditRegistration = (app: Application, user: User) =>
  canEdit(app, user) && (isAdmin(user) || user.canManageRegistration);

export const canChangeDepartment = (app: Application, user: User) => isActive(app) && isAdmin(user);

export const canAnnul = (app: Application, user: User) =>
  isActive(app) && worksWith(app, user) && editsApplications(user);

export const canRestore = (app: Application, user: User) => !isActive(app) && isAdmin(user);

export const canDelete = (_app: Application, user: User) => isAdmin(user);

/** The head of the ВТВ (or an admin) chooses the engineer of an active application. */
export const canAssign = (app: Application, user: User) =>
  isActive(app) && canAssignEngineers(user.role);

/** Responses and technical conditions: added, edited and cancelled like the application. */
export const canManageDocuments = (app: Application, user: User) =>
  isActive(app) && worksWith(app, user);

/** A new response (2026-12-26): by the ВТВ or an admin, never a registrar. */
export const canAddResponse = (app: Application, user: User) =>
  canManageDocuments(app, user) && canCreateResponses(user.role);

/** How a response reached the customer (2026-12-27): not by an engineer. */
export const canMarkDelivery = (app: Application, user: User) =>
  canManageDocuments(app, user) && marksResponseDelivery(user.role);

/** A cancelled response or technical conditions come back by an admin's decision. */
export const canRestoreDocument = (app: Application, user: User) => isActive(app) && isAdmin(user);

/** A response entered by mistake is deleted for good, by an admin, while the application is active. */
export const canDeleteDocument = canRestoreDocument;
