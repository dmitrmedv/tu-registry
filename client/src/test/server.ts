import { INITIAL_DEPARTMENTS, type UserDto } from '@tu-registry/shared';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

/**
 * Network-level mock: tests talk to the real axios client and interceptors.
 * Defaults (restored after each test): an empty registry, no users or engineers, the 14 initial
 * departments, a calendar without exceptions, no signers, installations, installation organizations, supervisors or tie-ins, no price protocol.
 */
export const server = setupServer(
  http.get('*/api/v1/applications', () =>
    HttpResponse.json({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 1 } }),
  ),
  // The ВТВ's trackers (2026-12-19): nothing in work.
  http.get('*/api/v1/applications/workload', () =>
    HttpResponse.json({
      counts: {
        inWork: 0,
        unassigned: 0,
        paused: 0,
        overdue: 0,
        dueSoon: 0,
        preparedThisMonth: 0,
      },
      byEngineer: [],
      items: [],
    }),
  ),
  // The next response number (2026-12-26).
  http.get('*/api/v1/applications/:id/responses/next-number', () =>
    HttpResponse.json({ outgoingNumber: '1' }),
  ),
  // The TU term by the day of a clarification (2026-12-27): not counted.
  http.get('*/api/v1/applications/:id/responses/:rid/clarification-due', () =>
    HttpResponse.json({ dueDate: null }),
  ),
  http.get('*/api/v1/users/options', () => HttpResponse.json([])),
  http.get('*/api/v1/engineers', () => HttpResponse.json([])),
  http.get('*/api/v1/departments', () => HttpResponse.json(departmentsList())),
  http.get('*/api/v1/signers', () => HttpResponse.json([])),
  // The «Монтаж» module and its register (2026-12-02): none yet.
  http.get('*/api/v1/applications/:id/installations', () => HttpResponse.json([])),
  http.get('*/api/v1/supervisors', () => HttpResponse.json([])),
  http.get('*/api/v1/installation-organizations', () => HttpResponse.json([])),
  // The «Врізка» module (2026-12-06): none yet.
  http.get('*/api/v1/applications/:id/tie-ins', () => HttpResponse.json([])),
  // No exceptions: Saturday and Sunday are the days off.
  http.get('*/api/v1/calendar/exceptions', () => HttpResponse.json([])),
  // No price protocol in force (2026-12-21): the conditions need no service.
  http.get('*/api/v1/price-protocols/in-force', () => HttpResponse.json(null)),
);

/** The departments as the API returns them; `usersCount`/`applicationsCount` for admins. */
export function departmentsList(overrides: Record<string, Record<string, unknown>> = {}) {
  return INITIAL_DEPARTMENTS.map((department) => ({
    ...department,
    archived: false,
    usersCount: 0,
    applicationsCount: 0,
    ...overrides[department.id],
  }));
}

export function apiError(status: number, code: string, message = code) {
  return HttpResponse.json({ error: { code, message } }, { status });
}

export function makeUser(overrides: Partial<UserDto> = {}): UserDto {
  return {
    id: '6af96bac7a1158295ab39ee5',
    login: 'admin',
    fullName: 'Адміністратор Системи',
    department: 'ODESA',
    role: 'ADMIN',
    canManageRegistration: true,
    canManageSigners: false,
    isActive: true,
    mustChangePassword: false,
    lastLoginAt: '2026-11-15T08:22:04.485Z',
    createdAt: '2026-11-15T08:00:00.000Z',
    ...overrides,
  };
}

/** Session restore on page load succeeds as this user. */
export const signedInAs = (user: UserDto) =>
  http.post('*/api/v1/auth/refresh', () =>
    HttpResponse.json({ user, accessToken: 'test-access-token' }),
  );

/** No session cookie: the visitor is a guest. */
export const signedOut = () =>
  http.post('*/api/v1/auth/refresh', () => apiError(401, 'SESSION_ENDED', 'Сесія завершилась'));
