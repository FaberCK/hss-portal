import { Inject, Injectable, Logger } from '@nestjs/common';
import { type Locale } from '@portal/shared';
import { I18nService, type MessageParams } from '../../i18n/i18n.service.js';

/** Templates the portal sends; each is a section `mail.<template>` in the catalogs. */
export type MailTemplate =
  | 'invitation'
  | 'passwordReset'
  | 'accountLocked'
  | 'passwordChanged'
  | 'emailChange'
  | 'emailChanged';

/** A rendered e-mail, ready for a transport. */
export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Locale the mail was rendered in (also sent as `Content-Language`). */
  locale: Locale;
  /** Template id; lets tests and logs identify the mail without parsing it. */
  template: MailTemplate;
}

/**
 * Delivers rendered mail. Production uses SMTP (`SmtpMailTransport`); tests swap in an
 * in-memory transport. Keeping delivery behind this interface also leaves room for a
 * queue or an HTTP mail API later without touching the callers.
 */
export interface MailTransport {
  /** Delivers one message; rejects when delivery fails. */
  send(mail: OutgoingMail): Promise<void>;
}

/** Injection token of the active {@link MailTransport}. */
export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');

/** What to send to whom. */
export interface MailRequest {
  to: string;
  /** Recipient's locale; resolve it with `I18nService.resolveLocale`. */
  locale: Locale;
  template: MailTemplate;
  /** ICU arguments of the template (e.g. `firstName`, `days`). */
  params: MessageParams;
  /** Target of the call-to-action button, if the template has one. */
  actionUrl?: string;
}

/** Template parts rendered as paragraphs, in this order, when the catalog defines them. */
const BODY_PARTS = ['intro', 'detail'] as const;
const AFTER_ACTION_PARTS = ['expiry', 'ignore'] as const;

/**
 * Renders localized e-mails from the backend catalogs and hands them to the transport
 * (plan.md section 9.1: e-mails in the recipient's language).
 *
 * All templates share one layout: greeting, body paragraphs, an action button with the
 * raw link as fallback, notes, signature. Text comes only from the catalogs; every
 * interpolated value is HTML-escaped, so user-controlled data (names) cannot inject markup.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    private readonly i18n: I18nService,
    @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport,
  ) {}

  /**
   * Renders and sends a mail. Rejects if delivery fails; callers decide whether that is
   * fatal (it never is for anti-enumeration endpoints).
   * @param request Recipient, template and parameters.
   */
  async send(request: MailRequest): Promise<void> {
    const mail = this.render(request);
    await this.transport.send(mail);
    // Log the template and locale, never the address or the link (personal data, tokens).
    this.logger.log(`Sent ${mail.template} mail (${mail.locale})`);
  }

  /**
   * Renders a mail without sending it.
   * @param request Recipient, template and parameters.
   */
  render(request: MailRequest): OutgoingMail {
    const { locale, template } = request;
    const portalName = this.i18n.t(locale, 'mail.common.portalName');
    const params: MessageParams = { portalName, ...request.params };
    const t = (key: string): string => this.i18n.t(locale, key, params);
    const optional = (part: string): string | undefined => {
      const key = `mail.${template}.${part}`;
      return this.i18n.has(key) ? t(key) : undefined;
    };

    const subject = t(`mail.${template}.subject`);
    const greeting = t('mail.common.greeting');
    const body = BODY_PARTS.map(optional).filter((p): p is string => p !== undefined);
    const action = request.actionUrl ? optional('action') : undefined;
    const notes = AFTER_ACTION_PARTS.map(optional).filter((p): p is string => p !== undefined);
    const fallback = t('mail.common.linkFallback');
    const signature = t('mail.common.signature');
    const automated = t('mail.common.automated');

    const text = [
      greeting,
      ...body,
      ...(action && request.actionUrl ? [`${action}: ${request.actionUrl}`] : []),
      ...notes,
      signature,
      automated,
    ].join('\n\n');

    const paragraph = (value: string): string =>
      `<p style="margin:0 0 16px">${escapeHtml(value)}</p>`;
    const actionHtml =
      action && request.actionUrl
        ? `<p style="margin:24px 0"><a href="${escapeHtml(request.actionUrl)}" ` +
          `style="background:#0f172a;color:#ffffff;padding:12px 20px;border-radius:6px;text-decoration:none;display:inline-block">` +
          `${escapeHtml(action)}</a></p>` +
          `<p style="margin:0 0 16px;font-size:13px;color:#475569">${escapeHtml(fallback)}<br>` +
          `<span style="word-break:break-all">${escapeHtml(request.actionUrl)}</span></p>`
        : '';
    const html =
      `<!doctype html><html lang="${locale}"><body style="font-family:Arial,Helvetica,sans-serif;` +
      `color:#0f172a;line-height:1.5;max-width:560px;margin:0 auto;padding:24px">` +
      // Brand header: the portal name in navy over an amber rule (VaultDesk palette). Text,
      // not an image: many mail clients block images and do not render SVG.
      `<p style="margin:0 0 24px;padding:0 0 12px;border-bottom:3px solid #d97706;` +
      `font-size:20px;font-weight:bold;color:#0f172a">${escapeHtml(portalName)}</p>` +
      paragraph(greeting) +
      body.map(paragraph).join('') +
      actionHtml +
      notes.map(paragraph).join('') +
      paragraph(signature) +
      `<p style="margin:24px 0 0;font-size:12px;color:#64748b">${escapeHtml(automated)}</p>` +
      `</body></html>`;

    return { to: request.to, subject, text, html, locale, template };
  }
}

/** Escapes text for HTML element content and double-quoted attributes. */
function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
