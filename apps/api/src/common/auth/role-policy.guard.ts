import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode } from '@portal/shared';
import { type FastifyRequest } from 'fastify';
import { AppException } from '../errors/app.exception.js';
import { SIGNED_IN_KEY } from './auth.decorators.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';

/**
 * TEMPORARY role policy until Phase 3 (`AccessService`, `RolesGuard`, `ScopeGuard`).
 *
 * Runs after `JwtAuthGuard`. Phase 2 has authentication but no scopes yet, so the only
 * safe default is the strictest one:
 *  - `@Public()` routes: open;
 *  - `@SignedIn()` routes (own profile, own sessions): any authenticated user;
 *  - everything else (all management endpoints): SUPER_ADMIN only.
 *
 * Phase 3 replaces this with explicit per-route policies that open selected endpoints to
 * ADMINs within their scope.
 */
@Injectable()
export class RolePolicyGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  /** Applies the default policy described on the class. */
  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const user = context.switchToHttp().getRequest<FastifyRequest>().user;
    // JwtAuthGuard runs first and rejects anonymous calls; this is defense in depth.
    if (!user) {
      throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.AUTH_REQUIRED, 'Sign in first');
    }
    if (this.reflector.getAllAndOverride<boolean>(SIGNED_IN_KEY, targets)) return true;
    if (user.globalRole === 'SUPER_ADMIN') return true;

    throw new AppException(
      HttpStatus.FORBIDDEN,
      ErrorCode.FORBIDDEN,
      'This operation is reserved for Super Admins',
    );
  }
}
