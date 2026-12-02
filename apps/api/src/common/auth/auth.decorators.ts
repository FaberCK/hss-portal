import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import { type FastifyRequest } from 'fastify';
import { type AuthenticatedUser } from './authenticated-user.js';

/** Metadata key set by {@link SignedIn}. */
export const SIGNED_IN_KEY = 'portal:signedIn';

/** Metadata key set by {@link AllowPendingPasswordChange}. */
export const ALLOW_PENDING_PASSWORD_CHANGE_KEY = 'portal:allowPendingPasswordChange';

/**
 * Opens a route to every signed-in user regardless of role (own profile, own sessions,
 * sign-out). Without it, an authenticated route needs SUPER_ADMIN until Phase 3 brings
 * role/scope policies (see `RolePolicyGuard`).
 */
export const SignedIn = (): MethodDecorator & ClassDecorator => SetMetadata(SIGNED_IN_KEY, true);

/**
 * Keeps a route usable while the user still has to change their password
 * (`mustChangePassword`): reading the own profile, changing the password, signing out.
 * Every other route answers `AUTH_PASSWORD_CHANGE_REQUIRED` until the change is done.
 */
export const AllowPendingPasswordChange = (): MethodDecorator & ClassDecorator =>
  SetMetadata(ALLOW_PENDING_PASSWORD_CHANGE_KEY, true);

/**
 * Injects the user authenticated by `JwtAuthGuard`. Only valid on non-public routes,
 * where the guard guarantees the user exists.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    if (!request.user) {
      // Reaching this means a route uses @CurrentUser() while being @Public(): a bug.
      throw new Error('CurrentUser used on a route without an authenticated user');
    }
    return request.user;
  },
);
