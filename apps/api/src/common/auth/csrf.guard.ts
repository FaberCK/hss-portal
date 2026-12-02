import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode } from '@portal/shared';
import { type FastifyRequest } from 'fastify';
import { AppException } from '../errors/app.exception.js';

/** Methods that never change state and therefore need no CSRF protection. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Header every state-changing request must carry. */
export const CSRF_HEADER = 'x-requested-with';

/**
 * CSRF protection for cookie-based authentication (plan.md section 8).
 *
 * Why this is enough together with `SameSite=Lax` cookies: a cross-site HTML form can
 * only send "simple" requests, which cannot carry custom headers, and a cross-site
 * `fetch` with a custom header triggers a CORS preflight that this API never approves
 * (no CORS headers are sent). So a state-changing request that carries the header can
 * only come from our own origin. The value is not checked; its presence is the signal.
 *
 * Applies to every route, public ones included: a forged login request ("login CSRF")
 * could otherwise sign the victim into an attacker's account.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  /** Rejects state-changing requests without the anti-CSRF header. */
  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    if (SAFE_METHODS.has(request.method)) return true;
    const value = request.headers[CSRF_HEADER];
    if (typeof value === 'string' && value.length > 0) return true;
    throw new AppException(
      HttpStatus.FORBIDDEN,
      ErrorCode.CSRF_HEADER_MISSING,
      `State-changing requests must send the ${CSRF_HEADER} header`,
    );
  }
}
