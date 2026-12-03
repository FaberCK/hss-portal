import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import { type GlobalRole, type GrantScopeType } from '@portal/shared';
import { type FastifyRequest } from 'fastify';
import { type AuthenticatedUser } from './authenticated-user.js';

/** Metadata key set by {@link SignedIn}. */
export const SIGNED_IN_KEY = 'portal:signedIn';

/** Metadata key set by {@link AllowPendingPasswordChange}. */
export const ALLOW_PENDING_PASSWORD_CHANGE_KEY = 'portal:allowPendingPasswordChange';

/** Metadata key set by {@link Roles}. */
export const ROLES_KEY = 'portal:roles';

/** Metadata key set by {@link ManagedScope}. */
export const MANAGED_SCOPE_KEY = 'portal:managedScope';

/** Metadata key set by {@link RequireSubsystemPermission}. */
export const SUBSYSTEM_PERMISSION_KEY = 'portal:subsystemPermission';

/**
 * Opens a route to every signed-in user regardless of role (own profile, own sessions,
 * sign-out). One of the three access policies, with {@link Roles} and `@Public()`; a
 * route without any of them is refused (`RolesGuard`) and fails the route-policy test.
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

/**
 * Restricts a route to the given portal roles (`RolesGuard`). Method-level metadata
 * overrides class-level, so a controller can default to `@Roles('SUPER_ADMIN')` and open
 * single handlers to ADMINs. Routes open to ADMIN that address one entity must also carry
 * {@link ManagedScope}, so the Admin's scope is checked.
 * @param roles Roles allowed to call the route.
 */
export const Roles = (...roles: GlobalRole[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);

/** Entities a {@link ManagedScope} can point at (see `AccessService.canManage`). */
export type ManagedEntity =
  'ORGANIZATION' | 'DIVISION' | 'PROPERTY' | 'DEPARTMENT' | 'HUB' | 'USER';

/** Options of {@link ManagedScope}. */
export interface ManagedScopeOptions {
  /** Kind of entity the id refers to. */
  entity: ManagedEntity;
  /** Where the id is: a path parameter (`param:id`) or a body field (`body:propertyId`). */
  source: `param:${string}` | `body:${string}`;
  /**
   * How an out-of-scope id is reported. `entity` (default): 404 as if it did not exist,
   * so Admins cannot probe for ids outside their scope. `parent`: 422
   * `ORG_PARENT_NOT_FOUND`, the same answer as for a missing parent in a create request.
   */
  deny?: 'entity' | 'parent';
}

/**
 * Requires that the caller manages the entity a request addresses (`ScopeGuard`).
 * GET/HEAD need read access, other methods write access. Super Admins always pass.
 * @param entity Kind of entity.
 * @param source Where the id is in the request.
 * @param deny How a denial is reported (see {@link ManagedScopeOptions.deny}).
 */
export const ManagedScope = (
  entity: ManagedEntity,
  source: ManagedScopeOptions['source'],
  deny: ManagedScopeOptions['deny'] = 'entity',
): MethodDecorator => SetMetadata(MANAGED_SCOPE_KEY, { entity, source, deny });

/** Options of {@link RequireSubsystemPermission}. */
export interface SubsystemPermissionOptions {
  /** Subsystem key from the manifest. */
  subsystem: string;
  /** Permission code from the manifest. */
  permission: string;
  /**
   * The unit the request is about. With it, the permission must be granted on that unit
   * or above it (downward inheritance); without it, a grant anywhere is enough.
   */
  scope?: {
    type: GrantScopeType;
    from: `param:${string}` | `body:${string}` | `query:${string}`;
  };
}

/**
 * Access policy of subsystem routes (plan.md section 7.5): the caller needs the given
 * permission through a live grant (`SubsystemPermissionGuard`). It replaces `@Roles()`:
 * portal roles give no subsystem access, not even to Super Admins. Can be set on the
 * controller and overridden per handler.
 * @param subsystem Subsystem key.
 * @param permission Permission code.
 * @param scope Where the addressed unit's id is (see {@link SubsystemPermissionOptions}).
 */
export const RequireSubsystemPermission = (
  subsystem: string,
  permission: string,
  scope?: SubsystemPermissionOptions['scope'],
): MethodDecorator & ClassDecorator =>
  SetMetadata(SUBSYSTEM_PERMISSION_KEY, { subsystem, permission, scope });
