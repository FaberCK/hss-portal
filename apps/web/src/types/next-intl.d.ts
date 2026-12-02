import type { Locale } from '@portal/shared';
import type { Messages } from '@/i18n/messages';

/**
 * Registers the portal's locales and message shape with next-intl, which makes
 * `useTranslations`/`getTranslations` keys type-checked (plan.md section 9.2).
 */
declare module 'next-intl' {
  interface AppConfig {
    Locale: Locale;
    Messages: Messages;
  }
}
