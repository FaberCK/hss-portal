import { createHash } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  AuditAction,
  type ChangePasswordInput,
  ErrorCode,
  isEmailLogin,
  type LoginInput,
  type SetPasswordWithTokenInput,
} from '@portal/shared';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { getRequestContext } from '../../common/context/request-context.js';
import { AppException } from '../../common/errors/app.exception.js';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service.js';
import { APP_CONFIG } from '../../config/config.module.js';
import { type AppConfig } from '../../config/env.js';
import { I18nService } from '../../i18n/i18n.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import { AccountLinksService } from './account-links.service.js';
import { PasswordService } from './password.service.js';
import { SessionsService } from './sessions.service.js';
import { TokenService } from './token.service.js';

/** Credentials issued by a sign-in or refresh; the controller turns them into cookies. */
export interface IssuedTokens {
  userId: string;
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

/** Requests per IP and window for the link endpoints (reset, invitation, forgot). */
const LINK_REQUESTS_PER_IP = 20;
/** Reset e-mails per address and window; extra requests are silently ignored. */
const RESET_MAILS_PER_EMAIL = 3;
/** Password change attempts per user and window (limits guessing with a stolen session). */
const PASSWORD_CHANGES_PER_USER = 10;

/**
 * Counter of failed sign-ins. Keyed by a hash so Redis never holds addresses or EIDs.
 * Unknown login names get a counter of their own: they lock exactly like real ones, so
 * lockout responses do not reveal which accounts exist.
 * @param subject Normalized login name, or `user:<id>` (see {@link accountFailureKey}).
 */
export function loginFailureKey(subject: string): string {
  return `login:fail:${createHash('sha256').update(subject).digest('hex')}`;
}

/**
 * Failure counter of an existing account, shared by both its login names (e-mail and
 * EID, Phase 6a), so alternating them does not double the allowed attempts.
 * @param userId Account id.
 */
export function accountFailureKey(userId: string): string {
  return loginFailureKey(`user:${userId}`);
}

/**
 * Authentication flows (plan.md section 8). Every security-relevant decision is
 * commented in place; the overall rules are:
 *
 *  - No account enumeration: unknown e-mails, wrong passwords and accounts without a
 *    password all answer `AUTH_INVALID_CREDENTIALS`, after the same argon2 work;
 *    "forgot password" always answers 202.
 *  - Brute force: per-IP rate limit on sign-in, plus a per-e-mail failure counter that
 *    locks the account (status LOCKED, `locked_until`) after `RATE_LIMIT_LOGIN_PER_ACCOUNT`
 *    failures in the window, with a lockout e-mail.
 *  - Disabled accounts get a specific error only after the correct password was given,
 *    so the hint is never available to someone guessing.
 *  - Credential changes (reset, change) revoke other sessions; everything is audited.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly sessions: SessionsService,
    private readonly links: AccountLinksService,
    private readonly rateLimiter: RateLimiterService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly i18n: I18nService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * Signs a user in and starts a session.
   * @param input Login name (e-mail or EID, normalized by the schema) and password.
   */
  async login(input: LoginInput): Promise<IssuedTokens> {
    const { loginPerIp, loginPerAccount, windowSeconds } = this.config.rateLimit;
    const ip = getRequestContext()?.ip ?? 'unknown';
    await this.rateLimiter.consume(`login:ip:${ip}`, loginPerIp, windowSeconds);

    // The login name is an e-mail address when it contains "@", otherwise an EID; the two
    // never overlap because EIDs cannot contain "@" (plan.md Phase 6a).
    const user = await this.prisma.user.findFirst({
      where: {
        ...(isEmailLogin(input.login) ? { email: input.login } : { eid: input.login }),
        deletedAt: null,
      },
      include: { organization: { select: { defaultLocale: true, defaultTimezone: true } } },
    });
    const failureKey = user ? accountFailureKey(user.id) : loginFailureKey(input.login);

    // Locked: refuse before checking the password, otherwise guessing could continue.
    const now = new Date();
    const failures = await this.rateLimiter.peek(failureKey);
    const lockedInDb = user?.status === 'LOCKED' && user.lockedUntil && user.lockedUntil > now;
    if (lockedInDb || failures.count >= loginPerAccount) {
      const retryAfterSeconds = lockedInDb
        ? Math.ceil((user.lockedUntil!.getTime() - now.getTime()) / 1000)
        : failures.retryAfterSeconds;
      throw new AppException(
        HttpStatus.LOCKED,
        ErrorCode.AUTH_ACCOUNT_LOCKED,
        'Too many failed sign-ins; try again later',
        { retryAfterSeconds },
      );
    }

    // Always run argon2, also for unknown or invited users, to keep timing uniform.
    const passwordOk = await this.passwords.verify(user?.passwordHash ?? null, input.password);

    if (!passwordOk) {
      const { count } = await this.rateLimiter.hit(
        failureKey,
        Number.MAX_SAFE_INTEGER,
        windowSeconds,
      );
      await this.prisma.$transaction(async (tx) => {
        if (user) {
          await tx.user.update({
            where: { id: user.id },
            data: { failedLoginCount: { increment: 1 } },
          });
        }
        await this.audit.record(tx, {
          action: AuditAction.AUTH_LOGIN_FAILED,
          entityType: 'USER',
          entityId: user?.id ?? null,
          after: { login: input.login, reason: user ? 'WRONG_PASSWORD' : 'UNKNOWN_LOGIN' },
        });
      });
      if (user && count === loginPerAccount) await this.lockAccount(user, count);
      throw invalidCredentials();
    }

    // From here on the caller proved knowledge of the password.
    if (user!.status === 'DISABLED') {
      await this.audit.record(this.prisma, {
        action: AuditAction.AUTH_LOGIN_FAILED,
        entityType: 'USER',
        entityId: user!.id,
        after: { login: input.login, reason: 'DISABLED' },
      });
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.AUTH_ACCOUNT_DISABLED,
        'The account is disabled',
      );
    }

    const signedIn = user!;
    await this.rateLimiter.reset(failureKey);
    const issued = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: signedIn.id },
        // An expired lock is lifted by the successful sign-in.
        data: { status: 'ACTIVE', lockedUntil: null, failedLoginCount: 0, lastLoginAt: now },
      });
      const session = await this.sessions.start(tx, signedIn.id);
      await this.audit.record(tx, {
        action: AuditAction.AUTH_LOGIN_SUCCEEDED,
        entityType: 'USER',
        entityId: signedIn.id,
        actorUserId: signedIn.id,
        after: { sessionId: session.familyId },
      });
      return session;
    });
    return this.withAccessToken(issued);
  }

  /**
   * Rotates the refresh token and issues a new access token.
   * @param refreshToken Raw token from the refresh cookie.
   */
  async refresh(refreshToken: string | undefined): Promise<IssuedTokens> {
    if (!refreshToken) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.AUTH_REFRESH_INVALID,
        'No refresh token',
      );
    }
    return this.withAccessToken(await this.sessions.rotate(refreshToken));
  }

  /**
   * Ends the session of this device. Works with either cookie, so signing out also works
   * when the access token already expired. Never fails: sign-out must always succeed
   * from the user's point of view.
   * @param refreshToken Raw refresh token, if the cookie was sent.
   * @param user Authenticated user, if the access token is still valid.
   */
  async logout(
    refreshToken: string | undefined,
    user: AuthenticatedUser | undefined,
  ): Promise<void> {
    const session = refreshToken
      ? await this.sessions.findByRefreshToken(refreshToken)
      : user
        ? { userId: user.id, familyId: user.sessionId }
        : null;
    if (!session) return;
    await this.prisma.$transaction(async (tx) => {
      const revoked = await this.sessions.revokeFamily(
        session.userId,
        session.familyId,
        'LOGOUT',
        tx,
      );
      if (revoked) {
        await this.audit.record(tx, {
          action: AuditAction.AUTH_LOGOUT,
          entityType: 'USER',
          entityId: session.userId,
          actorUserId: session.userId,
          after: { sessionId: session.familyId },
        });
      }
    });
  }

  /**
   * Ends every session of the user, including the current one.
   * @param user The signed-in user.
   */
  async logoutAll(user: AuthenticatedUser): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const count = await this.sessions.revokeAll(tx, user.id, 'USER_REVOKED');
      await this.audit.record(tx, {
        action: AuditAction.AUTH_LOGOUT_ALL,
        entityType: 'USER',
        entityId: user.id,
        after: { revokedTokens: count },
      });
    });
  }

  /**
   * Starts a password reset. Answers identically whether or not the account exists.
   * @param email Normalized e-mail.
   */
  async forgotPassword(email: string): Promise<void> {
    const { windowSeconds } = this.config.rateLimit;
    const ip = getRequestContext()?.ip ?? 'unknown';
    await this.rateLimiter.consume(`link:ip:${ip}`, LINK_REQUESTS_PER_IP, windowSeconds);

    // Per-address cap against mail bombing; over the cap the request is silently dropped
    // (an error would reveal that the address exists).
    const perEmail = await this.rateLimiter.hit(
      `forgot:${createHash('sha256').update(email).digest('hex')}`,
      RESET_MAILS_PER_EMAIL,
      windowSeconds,
    );
    if (!perEmail.allowed) return;

    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null, status: { in: ['ACTIVE', 'LOCKED'] } },
      include: { organization: { select: { defaultLocale: true } } },
    });
    if (!user) return;

    await this.audit.record(this.prisma, {
      action: AuditAction.AUTH_PASSWORD_RESET_REQUESTED,
      entityType: 'USER',
      entityId: user.id,
      after: { requestedBy: 'self' },
    });
    await this.links.sendPasswordReset(user, { bestEffort: true });
  }

  /**
   * Sets a new password from a reset link. Also unlocks a locked account and signs out
   * every device (whoever triggered the reset may have had the old password).
   * @param input Token from the link and the new password.
   */
  async resetPassword(input: SetPasswordWithTokenInput): Promise<void> {
    await this.limitLinkUse();
    const now = new Date();
    const token = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: this.tokens.hashToken(input.token) },
      include: {
        user: {
          include: { organization: { select: { defaultLocale: true, defaultTimezone: true } } },
        },
      },
    });
    const user = token?.user;
    if (
      !token ||
      !user ||
      token.usedAt ||
      token.expiresAt <= now ||
      user.deletedAt ||
      (user.status !== 'ACTIVE' && user.status !== 'LOCKED')
    ) {
      throw linkInvalid();
    }
    await this.passwords.assertAcceptable(input.password, {
      email: user.email,
      currentHash: user.passwordHash,
    });
    const passwordHash = await this.passwords.hash(input.password);

    await this.prisma.$transaction(async (tx) => {
      // Single use, also under concurrency: only one request can flip `used_at`.
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: token.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count === 0) throw linkInvalid();
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          passwordChangedAt: now,
          mustChangePassword: false,
          status: 'ACTIVE',
          lockedUntil: null,
          failedLoginCount: 0,
        },
      });
      const revoked = await this.sessions.revokeAll(tx, user.id, 'USER_REVOKED');
      await this.audit.record(tx, {
        action: AuditAction.AUTH_PASSWORD_RESET_COMPLETED,
        entityType: 'USER',
        entityId: user.id,
        actorUserId: user.id,
        after: { revokedTokens: revoked, unlocked: user.status === 'LOCKED' },
      });
    });
    await this.rateLimiter.reset(accountFailureKey(user.id));
    this.notifyPasswordChanged(user, now);
  }

  /**
   * Activates an invited account by setting its first password.
   * @param input Token from the invitation and the new password.
   */
  async acceptInvitation(input: SetPasswordWithTokenInput): Promise<void> {
    await this.limitLinkUse();
    const now = new Date();
    const invitation = await this.prisma.invitation.findUnique({
      where: { tokenHash: this.tokens.hashToken(input.token) },
      include: { user: true },
    });
    const user = invitation?.user;
    if (
      !invitation ||
      !user ||
      invitation.acceptedAt ||
      invitation.revokedAt ||
      invitation.expiresAt <= now ||
      user.deletedAt ||
      user.status !== 'INVITED'
    ) {
      throw linkInvalid();
    }
    await this.passwords.assertAcceptable(input.password, { email: user.email });
    const passwordHash = await this.passwords.hash(input.password);

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.invitation.updateMany({
        where: { id: invitation.id, acceptedAt: null, revokedAt: null },
        data: { acceptedAt: now },
      });
      if (claimed.count === 0) throw linkInvalid();
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, passwordChangedAt: now, status: 'ACTIVE', mustChangePassword: false },
      });
      await this.audit.record(tx, {
        action: AuditAction.AUTH_INVITATION_ACCEPTED,
        entityType: 'USER',
        entityId: user.id,
        actorUserId: user.id,
        after: { invitationId: invitation.id },
      });
    });
  }

  /**
   * Changes the password of the signed-in user. Other devices are signed out; this one
   * stays signed in.
   * @param user The signed-in user.
   * @param input Current and new password.
   */
  async changePassword(user: AuthenticatedUser, input: ChangePasswordInput): Promise<void> {
    await this.rateLimiter.consume(
      `change-password:${user.id}`,
      PASSWORD_CHANGES_PER_USER,
      this.config.rateLimit.windowSeconds,
    );
    const account = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      include: { organization: { select: { defaultLocale: true, defaultTimezone: true } } },
    });
    if (!(await this.passwords.verify(account.passwordHash, input.currentPassword))) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.AUTH_CURRENT_PASSWORD_INVALID,
        'The current password is wrong',
      );
    }
    await this.passwords.assertAcceptable(input.newPassword, {
      email: account.email,
      currentHash: account.passwordHash,
    });
    const passwordHash = await this.passwords.hash(input.newPassword);
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, passwordChangedAt: now, mustChangePassword: false },
      });
      const revoked = await this.sessions.revokeAll(tx, user.id, 'USER_REVOKED', user.sessionId);
      await this.audit.record(tx, {
        action: AuditAction.AUTH_PASSWORD_CHANGED,
        entityType: 'USER',
        entityId: user.id,
        after: { revokedTokens: revoked, wasRequired: account.mustChangePassword },
      });
    });
    this.notifyPasswordChanged(account, now);
  }

  private async withAccessToken(issued: {
    userId: string;
    familyId: string;
    refreshToken: string;
    expiresAt: Date;
  }): Promise<IssuedTokens> {
    const accessToken = await this.tokens.signAccessToken({
      userId: issued.userId,
      sessionId: issued.familyId,
    });
    return {
      userId: issued.userId,
      accessToken,
      refreshToken: issued.refreshToken,
      refreshExpiresAt: issued.expiresAt,
    };
  }

  /** Locks an account after too many failures and tells its owner. */
  private async lockAccount(
    user: {
      id: string;
      email: string;
      firstName: string;
      locale: string | null;
      status: string;
      organization: { defaultLocale: string } | null;
    },
    attempts: number,
  ): Promise<void> {
    const { windowSeconds } = this.config.rateLimit;
    const lockedUntil = new Date(Date.now() + windowSeconds * 1000);
    const locked = await this.prisma.$transaction(async (tx) => {
      // DISABLED/INVITED accounts cannot sign in anyway; ACTIVE ones and LOCKED ones whose
      // previous lock expired are (re-)locked.
      const result = await tx.user.updateMany({
        where: { id: user.id, status: { in: ['ACTIVE', 'LOCKED'] } },
        data: { status: 'LOCKED', lockedUntil },
      });
      if (result.count === 0) return false;
      await this.audit.record(tx, {
        action: AuditAction.AUTH_ACCOUNT_LOCKED,
        entityType: 'USER',
        entityId: user.id,
        after: { attempts, lockedUntil: lockedUntil.toISOString() },
      });
      return true;
    });
    if (!locked) return;
    void this.mail
      .send({
        to: user.email,
        locale: this.i18n.resolveLocale(user.locale, user.organization?.defaultLocale),
        template: 'accountLocked',
        params: {
          firstName: user.firstName,
          attempts,
          minutes: Math.round(windowSeconds / 60),
        },
        actionUrl: `${this.config.appUrl}/forgot-password`,
      })
      .catch((error: unknown) =>
        this.logger.error(`Lockout mail failed: ${(error as Error).message}`),
      );
  }

  /** Security notification after a password change or reset (best effort). */
  private notifyPasswordChanged(
    user: {
      email: string;
      firstName: string;
      locale: string | null;
      timezone: string | null;
      organization: { defaultLocale: string; defaultTimezone: string } | null;
    },
    when: Date,
  ): void {
    const locale = this.i18n.resolveLocale(user.locale, user.organization?.defaultLocale);
    const timeZone =
      user.timezone ?? user.organization?.defaultTimezone ?? this.config.i18n.defaultTimezone;
    const formatted = new Intl.DateTimeFormat(locale, {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone,
    }).format(when);
    void this.mail
      .send({
        to: user.email,
        locale,
        template: 'passwordChanged',
        params: { firstName: user.firstName, when: formatted },
        actionUrl: `${this.config.appUrl}/forgot-password`,
      })
      .catch((error: unknown) =>
        this.logger.error(`Password change mail failed: ${(error as Error).message}`),
      );
  }

  /** Rate limit for endpoints that consume link tokens (guessing tokens is futile, but cheap to bound). */
  private async limitLinkUse(): Promise<void> {
    const ip = getRequestContext()?.ip ?? 'unknown';
    await this.rateLimiter.consume(
      `link:ip:${ip}`,
      LINK_REQUESTS_PER_IP,
      this.config.rateLimit.windowSeconds,
    );
  }
}

function invalidCredentials(): AppException {
  return new AppException(
    HttpStatus.UNAUTHORIZED,
    ErrorCode.AUTH_INVALID_CREDENTIALS,
    'Invalid e-mail or password',
  );
}

function linkInvalid(): AppException {
  return new AppException(
    HttpStatus.BAD_REQUEST,
    ErrorCode.AUTH_LINK_INVALID,
    'The link is invalid, expired or already used',
  );
}
