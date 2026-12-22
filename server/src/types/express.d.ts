import type { UserDto } from '@tu-registry/shared';

/**
 * The authenticated user, loaded from the database on every request. `engineerIds`: for a
 * ВТВ engineer, the engineers of the register they sign in as (2026-12-19).
 */
export type AuthUser = UserDto & { sessionId: string; engineerIds?: string[] };

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}
