import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { APP_CONFIG } from '../../config/config.module.js';
import { type AppConfig } from '../../config/env.js';
import { type MailTransport, type OutgoingMail } from './mail.service.js';

/** Port on which SMTP servers expect TLS from the first byte (SMTPS). */
const SMTPS_PORT = 465;

/**
 * SMTP delivery via nodemailer. In development the SMTP server is Mailpit
 * (http://localhost:8025); in production any provider configured by `SMTP_*`.
 */
@Injectable()
export class SmtpMailTransport implements MailTransport, OnModuleDestroy {
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    const { host, port, user, pass, from } = config.mail;
    this.from = from;
    this.transporter = createTransport({
      host,
      port,
      // Port 465 is implicit TLS; other ports upgrade with STARTTLS when offered.
      secure: port === SMTPS_PORT,
      auth: user ? { user, pass } : undefined,
      // Fail fast instead of holding the request open when the server is unreachable.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
    });
  }

  /** Sends one message. */
  async send(mail: OutgoingMail): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      headers: { 'Content-Language': mail.locale },
    });
  }

  /** Closes pooled connections on shutdown. */
  onModuleDestroy(): void {
    this.transporter.close();
  }
}
