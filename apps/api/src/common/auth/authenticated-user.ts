import { type GlobalRole } from '@portal/shared';

/**
 * The caller of an authenticated request, as resolved by `JwtAuthGuard` from the access
 * token and the database. Loaded fresh on every request, so role changes, disabling an
 * account and revoking a session take effect immediately rather than when the access
 * token expires.
 */
export interface AuthenticatedUser {
  id: string;
  email: string;
  globalRole: GlobalRole;
  organizationId: string | null;
  /** Session family of this sign-in (`sid` claim); identifies the device. */
  sessionId: string;
  mustChangePassword: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by `JwtAuthGuard` on authenticated routes; undefined on public ones. */
    user?: AuthenticatedUser;
  }
}
