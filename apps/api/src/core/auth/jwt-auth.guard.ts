import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode } from '@portal/shared';
import { type FastifyRequest } from 'fastify';
import { ALLOW_PENDING_PASSWORD_CHANGE_KEY } from '../../common/auth/auth.decorators.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { IS_PUBLIC_KEY } from '../../common/auth/public.decorator.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ACCESS_COOKIE, readCookie } from './auth-cookies.js';
import { TokenService } from './token.service.js';

/**
 * Global authentication guard: deny by default (plan.md sections 7 and 8).
 *
 * Every route needs a valid access token unless it is marked `@Public()`. Validation is
 * deliberately more than checking the JWT:
 *
 *  1. The JWT signature, issuer, audience and expiry are verified. An expired token gets
 *     `AUTH_TOKEN_EXPIRED` so the client knows a refresh may help; anything else gets
 *     `AUTH_REQUIRED`.
 *  2. The session family named in the token must still be live in the database (not
 *     revoked, not expired). Sign-out, "sign out everywhere", password changes and refresh
 *     token reuse detection therefore end access immediately, not after up to 15 minutes.
 *  3. The user must exist, not be deleted, and be ACTIVE (or LOCKED, see below). Disabled
 *     accounts lose access at once; the role is read from the database, so role changes
 *     apply at once.
 *  4. A user who must change their password can only reach routes marked
 *     `@AllowPendingPasswordChange()`.
 *
 * The cost is one indexed query per request; caching it in Redis is a Phase 3 option.
 * On success the user is attached to `request.user` for `@CurrentUser()`, the role
 * policy guard and the audit context.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  /** Authenticates the request or throws 401/403 with a stable code. */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const token = readCookie(request, ACCESS_COOKIE);
    if (!token) throw unauthorized(ErrorCode.AUTH_REQUIRED, 'Sign in first');

    const result = await this.tokens.verifyAccessToken(token);
    if (result.status === 'expired') {
      throw unauthorized(ErrorCode.AUTH_TOKEN_EXPIRED, 'The access token expired; refresh it');
    }
    if (result.status === 'invalid') throw unauthorized(ErrorCode.AUTH_REQUIRED, 'Sign in first');

    const { userId, sessionId } = result.claims;
    // One query: any live token of the session family proves the session is still open.
    const session = await this.prisma.session.findFirst({
      where: { familyId: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: {
        user: {
          select: {
            id: true,
            email: true,
            globalRole: true,
            organizationId: true,
            status: true,
            deletedAt: true,
            mustChangePassword: true,
          },
        },
      },
    });
    const user = session?.user;
    // LOCKED only blocks new sign-ins: failed attempts by someone else must not end the
    // owner's existing sessions (that would turn lockout into a denial-of-service tool).
    const canUseSession = user?.status === 'ACTIVE' || user?.status === 'LOCKED';
    if (!user || user.deletedAt || !canUseSession) {
      throw unauthorized(ErrorCode.AUTH_REQUIRED, 'The session is no longer valid');
    }

    const authenticated: AuthenticatedUser = {
      id: user.id,
      email: user.email,
      globalRole: user.globalRole,
      organizationId: user.organizationId,
      sessionId,
      mustChangePassword: user.mustChangePassword,
    };
    request.user = authenticated;

    if (
      user.mustChangePassword &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD_CHANGE_KEY, targets)
    ) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.AUTH_PASSWORD_CHANGE_REQUIRED,
        'Change your password first (POST /auth/change-password)',
      );
    }
    return true;
  }
}

function unauthorized(code: ErrorCode, message: string): AppException {
  return new AppException(HttpStatus.UNAUTHORIZED, code, message);
}
