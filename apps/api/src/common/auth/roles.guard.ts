import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode, type GlobalRole } from '@portal/shared';
import { type FastifyRequest } from 'fastify';
import { AppException } from '../errors/app.exception.js';
import { ROLES_KEY, SIGNED_IN_KEY, SUBSYSTEM_PERMISSION_KEY } from './auth.decorators.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';

/**
 * Role check (plan.md section 7.5). Runs after `JwtAuthGuard`, before `ScopeGuard`.
 *
 * Every route must declare exactly one access policy:
 *  - `@Public()`: anyone (JwtAuthGuard already let the request through);
 *  - `@SignedIn()`: any authenticated user (own profile, own sessions);
 *  - `@Roles(...)`: authenticated users with one of the listed portal roles;
 *  - `@RequireSubsystemPermission(...)`: authenticated users; the permission itself is
 *    checked by `SubsystemPermissionGuard`, which runs later.
 *
 * Deny by default: a route with no policy is refused with 403 and logged as a bug, even
 * for Super Admins. The route-policy test (`test/route-policy.e2e-spec.ts`) fails the
 * build before such a route can ship.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  private readonly logger = new Logger(RolesGuard.name);

  constructor(private readonly reflector: Reflector) {}

  /** Applies the route's policy. */
  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const user = context.switchToHttp().getRequest<FastifyRequest>().user;
    // JwtAuthGuard runs first and rejects anonymous calls; this is defense in depth.
    if (!user) {
      throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.AUTH_REQUIRED, 'Sign in first');
    }
    if (this.reflector.getAllAndOverride<boolean>(SIGNED_IN_KEY, targets)) return true;
    if (this.reflector.getAllAndOverride<object>(SUBSYSTEM_PERMISSION_KEY, targets)) return true;

    const roles = this.reflector.getAllAndOverride<GlobalRole[] | undefined>(ROLES_KEY, targets);
    if (!roles || roles.length === 0) {
      this.logger.error(
        `Route ${context.getClass().name}.${context.getHandler().name} has no access policy`,
      );
      throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, 'Access denied');
    }
    if (roles.includes(user.globalRole)) return true;
    throw new AppException(
      HttpStatus.FORBIDDEN,
      ErrorCode.FORBIDDEN,
      'Your role does not allow this operation',
    );
  }
}
