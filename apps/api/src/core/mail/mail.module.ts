import { Global, Module } from '@nestjs/common';
import { I18nService } from '../../i18n/i18n.service.js';
import { MAIL_TRANSPORT, MailService } from './mail.service.js';
import { SmtpMailTransport } from './smtp-mail.transport.js';

/** Localized e-mail (`MailService`) and backend translations (`I18nService`). */
@Global()
@Module({
  providers: [I18nService, MailService, { provide: MAIL_TRANSPORT, useClass: SmtpMailTransport }],
  exports: [I18nService, MailService],
})
export class MailModule {}
