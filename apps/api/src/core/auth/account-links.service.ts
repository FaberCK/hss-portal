import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ErrorCode } from '@portal/shared';
import { AppException } from '../../common/errors/app.exception.js';
import { APP_CONFIG } from '../../config/config.module.js';
import { type AppConfig } from '../../config/env.js';
import { I18nService } from '../../i18n/i18n.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { MailService } from '../mail/mail.service.js';
import { TokenService } from './token.service.js';

/** Invitation links stay valid for a week: new staff may not read mail daily. */
export const INVITATION_TTL_DAYS = 7;

/** Password reset links are short-lived (plan.md section 8: "short TTL"). */
export const PASSWORD_RESET_TTL_MINUTES = 60;

/** Fields of a user needed to address a link e-mail. */
export interface LinkRecipient {
  id: string;
  email: string;
  firstName: string;
  locale: string | null;
  organization: { defaultLocale: string } | null;
}

/**
 * Creates single-use links (invitation, password reset) and e-mails them.
 *
 * Only a SHA-256 of each token is stored. Creating a new link of a kind invalidates the
 * older ones, so only the newest e-mail works.
 *
 * Links put the token in the URL fragment (`#token=...`), not the query string: browsers
 * never send the fragment to servers, so the token cannot end up in reverse proxy logs or
 * in `Referer` headers. The web page reads it from `location.hash` (Phase 5).
 */
@Injectable()
export class AccountLinksService {
  private readonly logger = new Logger(AccountLinksService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly mail: MailService,
    private readonly i18n: I18nService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * Issues a new invitation for an INVITED user and e-mails it in the user's locale.
   * Throws 503 when the e-mail cannot be delivered (the invitation stays valid in the
   * database, so the administrator can simply send it again).
   * @param user Recipient.
   * @param inviter Administrator sending it (named in the e-mail).
   */
  async sendInvitation(
    user: LinkRecipient,
    inviter: { id: string; firstName: string; lastName: string },
  ): Promise<void> {
    const token = this.tokens.generateOpaqueToken();
    const locale = this.i18n.resolveLocale(user.locale, user.organization?.defaultLocale);
    await this.prisma.$transaction([
      this.prisma.invitation.updateMany({
        where: { userId: user.id, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      this.prisma.invitation.create({
        data: {
          userId: user.id,
          email: user.email,
          tokenHash: this.tokens.hashToken(token),
          invitedById: inviter.id,
          locale,
          expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * 86_400_000),
        },
      }),
    ]);
    await this.deliver(() =>
      this.mail.send({
        to: user.email,
        locale,
        template: 'invitation',
        params: {
          firstName: user.firstName,
          inviterName: `${inviter.firstName} ${inviter.lastName}`,
          days: INVITATION_TTL_DAYS,
        },
        actionUrl: this.link('accept-invitation', token),
      }),
    );
  }

  /**
   * Issues a password reset link and e-mails it.
   * @param user Recipient (ACTIVE or LOCKED).
   * @param options `bestEffort`: log delivery failures instead of throwing (used by the
   *   anti-enumeration endpoint, whose answer must not depend on the mail server).
   */
  async sendPasswordReset(user: LinkRecipient, options: { bestEffort: boolean }): Promise<void> {
    const token = this.tokens.generateOpaqueToken();
    await this.prisma.$transaction([
      // Older unused links stop working once a new one is requested.
      this.prisma.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      }),
      this.prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: this.tokens.hashToken(token),
          expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MINUTES * 60_000),
        },
      }),
    ]);
    const send = (): Promise<void> =>
      this.mail.send({
        to: user.email,
        locale: this.i18n.resolveLocale(user.locale, user.organization?.defaultLocale),
        template: 'passwordReset',
        params: { firstName: user.firstName, minutes: PASSWORD_RESET_TTL_MINUTES },
        actionUrl: this.link('reset-password', token),
      });
    if (options.bestEffort) {
      // Not awaited: the response time must not reveal whether a mail was sent.
      void send().catch((error: unknown) =>
        this.logger.error(`Password reset mail failed: ${(error as Error).message}`),
      );
      return;
    }
    await this.deliver(send);
  }

  /**
   * URL of a page of the web app carrying a token in the fragment.
   * @param page Path of the page, e.g. `reset-password`.
   * @param token Raw token.
   */
  link(page: string, token: string): string {
    return `${this.config.appUrl}/${page}#token=${token}`;
  }

  private async deliver(send: () => Promise<void>): Promise<void> {
    try {
      await send();
    } catch (error) {
      this.logger.error(`Mail delivery failed: ${(error as Error).message}`);
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.SERVICE_UNAVAILABLE,
        'The e-mail could not be sent; try again later',
        { dependency: 'mail' },
      );
    }
  }
}
