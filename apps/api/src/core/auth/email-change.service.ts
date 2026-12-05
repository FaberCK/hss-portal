import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { AuditAction, type EmailChangeRequested, ErrorCode } from '@portal/shared';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { getRequestContext } from '../../common/context/request-context.js';
import { AppException, conflict, notFound } from '../../common/errors/app.exception.js';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service.js';
import { APP_CONFIG } from '../../config/config.module.js';
import { type AppConfig } from '../../config/env.js';
import { I18nService } from '../../i18n/i18n.service.js';
import { PrismaService, type PrismaTx } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import { AccountLinksService } from './account-links.service.js';
import { PasswordService } from './password.service.js';
import { SessionsService } from './sessions.service.js';
import { TokenService } from './token.service.js';

/** Confirmation links stay valid for a day. */
export const EMAIL_CHANGE_TTL_HOURS = 24;
/** Change requests per account and window (each one sends an e-mail to a new address). */
const REQUESTS_PER_USER = 5;
/** Confirmation attempts per IP and window (the token is unguessable; this limits noise). */
const CONFIRMATIONS_PER_IP = 20;

/** Account fields needed to address the e-mails. */
const RECIPIENT = {
  id: true,
  email: true,
  firstName: true,
  locale: true,
  status: true,
  deletedAt: true,
  organization: { select: { defaultLocale: true } },
} as const;

/**
 * Changing a user's e-mail address (plan.md Phase 6a). The address is a login name and
 * receives password resets, so it only changes when the new owner proves access to it:
 *
 *  1. The user (in the profile, with their current password, so a stolen session alone
 *     is not enough) or an administrator in scope (`ScopeGuard`, USER write) requests a
 *     new address. A single-use link (`email_change_tokens`, only a SHA-256 stored) is
 *     sent to the new address; older pending links of the user stop working.
 *  2. Opening the link (`POST /auth/confirm-email-change`) changes the address if it is
 *     still free, signs the user out everywhere (sessions were tied to the old login
 *     name) and sends a notice to the old address.
 *
 * Addresses of deleted accounts stay taken, as at creation: one address always means one
 * person in the audit log. Both steps are audited.
 */
@Injectable()
export class EmailChangeService {
  private readonly logger = new Logger(EmailChangeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionsService,
    private readonly links: AccountLinksService,
    private readonly rateLimiter: RateLimiterService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly i18n: I18nService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * The signed-in user asks to change their own address.
   * @param user The caller.
   * @param newEmail Normalized new address.
   * @param currentPassword The caller's password.
   */
  async requestOwn(
    user: AuthenticatedUser,
    newEmail: string,
    currentPassword: string,
  ): Promise<EmailChangeRequested> {
    await this.limitRequests(user.id);
    const account = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { passwordHash: true },
    });
    if (!(await this.passwords.verify(account.passwordHash, currentPassword))) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.AUTH_CURRENT_PASSWORD_INVALID,
        'The current password is wrong',
      );
    }
    return this.request(user.id, newEmail, user.id);
  }

  /**
   * An administrator asks to change a user's address (scope checked by `ScopeGuard`).
   * @param userId Target user.
   * @param newEmail Normalized new address.
   * @param actor The administrator.
   */
  async requestFor(
    userId: string,
    newEmail: string,
    actor: AuthenticatedUser,
  ): Promise<EmailChangeRequested> {
    await this.limitRequests(userId);
    return this.request(userId, newEmail, actor.id);
  }

  /**
   * Applies a change whose link was opened.
   * @param token Raw token from the link.
   */
  async confirm(token: string): Promise<void> {
    const ip = getRequestContext()?.ip ?? 'unknown';
    await this.rateLimiter.consume(
      `email-change:ip:${ip}`,
      CONFIRMATIONS_PER_IP,
      this.config.rateLimit.windowSeconds,
    );
    const now = new Date();
    const changed = await this.prisma.$transaction(async (tx) => {
      const row = await tx.emailChangeToken.findUnique({
        where: { tokenHash: this.tokens.hashToken(token) },
      });
      if (!row || row.usedAt || row.revokedAt || row.expiresAt <= now) throw linkInvalid();
      const [account] = await tx.$queryRaw<Array<{ email: string }>>`
        SELECT email FROM users
        WHERE id = ${row.userId}::uuid AND deleted_at IS NULL FOR UPDATE`;
      if (!account) throw linkInvalid();
      // Someone may have taken the address since the request.
      await assertEmailFree(tx, row.newEmail, row.userId);

      const claimed = await tx.emailChangeToken.updateMany({
        where: { id: row.id, usedAt: null, revokedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count === 0) throw linkInvalid();
      await tx.user.update({ where: { id: row.userId }, data: { email: row.newEmail } });
      const revoked = await this.sessions.revokeAll(tx, row.userId, 'USER_REVOKED');
      await this.audit.record(tx, {
        action: AuditAction.USER_EMAIL_CHANGED,
        entityType: 'USER',
        entityId: row.userId,
        actorUserId: row.requestedById,
        before: { email: account.email },
        after: { email: row.newEmail, revokedTokens: revoked },
      });
      return { userId: row.userId, oldEmail: account.email };
    });
    void this.notifyChanged(changed.userId, changed.oldEmail, now);
  }

  /** Records a request and e-mails the confirmation link to the new address. */
  private async request(
    userId: string,
    newEmail: string,
    requestedById: string,
  ): Promise<EmailChangeRequested> {
    const token = this.tokens.generateOpaqueToken();
    const expiresAt = new Date(Date.now() + EMAIL_CHANGE_TTL_HOURS * 3_600_000);
    const account = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const user = await tx.user.findUnique({ where: { id: userId }, select: RECIPIENT });
      if (!user || user.deletedAt) throw notFound('User', userId);
      if (user.email === newEmail) {
        throw new AppException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          ErrorCode.USER_EMAIL_UNCHANGED,
          'This is already the e-mail address of the account',
        );
      }
      await assertEmailFree(tx, newEmail, userId);
      await tx.emailChangeToken.updateMany({
        where: { userId, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.emailChangeToken.create({
        data: {
          userId,
          newEmail,
          tokenHash: this.tokens.hashToken(token),
          requestedById,
          expiresAt,
        },
      });
      await this.audit.record(tx, {
        action: AuditAction.USER_EMAIL_CHANGE_REQUESTED,
        entityType: 'USER',
        entityId: userId,
        actorUserId: requestedById,
        before: { email: user.email },
        after: { requestedEmail: newEmail, expiresAt: expiresAt.toISOString() },
      });
      return user;
    });

    try {
      await this.mail.send({
        to: newEmail,
        locale: this.i18n.resolveLocale(account.locale, account.organization?.defaultLocale),
        template: 'emailChange',
        params: { firstName: account.firstName, hours: EMAIL_CHANGE_TTL_HOURS },
        actionUrl: this.links.link('confirm-email', token),
      });
    } catch (error) {
      // The request stays valid in the database; asking again sends a new link.
      this.logger.error(`E-mail change mail failed: ${(error as Error).message}`);
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.SERVICE_UNAVAILABLE,
        'The e-mail could not be sent; try again later',
        { dependency: 'mail' },
      );
    }
    return { pendingEmail: newEmail, expiresAt: expiresAt.toISOString() };
  }

  /** Tells the old address about the change (best effort: the change already happened). */
  private async notifyChanged(userId: string, oldEmail: string, when: Date): Promise<void> {
    try {
      const user = await this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          ...RECIPIENT,
          timezone: true,
          organization: { select: { defaultLocale: true, defaultTimezone: true } },
        },
      });
      const locale = this.i18n.resolveLocale(user.locale, user.organization?.defaultLocale);
      const timeZone =
        user.timezone ?? user.organization?.defaultTimezone ?? this.config.i18n.defaultTimezone;
      const formatted = new Intl.DateTimeFormat(locale, {
        dateStyle: 'long',
        timeStyle: 'short',
        timeZone,
      }).format(when);
      await this.mail.send({
        to: oldEmail,
        locale,
        template: 'emailChanged',
        params: { firstName: user.firstName, newEmail: user.email, when: formatted },
      });
    } catch (error) {
      this.logger.error(`E-mail changed notice failed: ${(error as Error).message}`);
    }
  }

  private async limitRequests(userId: string): Promise<void> {
    await this.rateLimiter.consume(
      `email-change:${userId}`,
      REQUESTS_PER_USER,
      this.config.rateLimit.windowSeconds,
    );
  }
}

/**
 * Fails with `USER_EMAIL_TAKEN` if another account (deleted ones included) uses the
 * address.
 * @param tx Transaction client.
 * @param email Normalized address.
 * @param exceptId The account whose address changes.
 */
async function assertEmailFree(tx: PrismaTx, email: string, exceptId: string): Promise<void> {
  if ((await tx.user.count({ where: { email, NOT: { id: exceptId } } })) > 0) {
    throw conflict(ErrorCode.USER_EMAIL_TAKEN, 'The e-mail is already used', { email });
  }
}

/** The link is unknown, used, revoked or expired. */
function linkInvalid(): AppException {
  return new AppException(
    HttpStatus.BAD_REQUEST,
    ErrorCode.AUTH_LINK_INVALID,
    'The link is invalid or has expired',
  );
}
