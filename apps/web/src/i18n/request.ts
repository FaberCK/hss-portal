import { resolveLocale } from '@portal/shared';
import { cookies, headers } from 'next/headers';
import { IntlErrorCode } from 'next-intl';
import { getRequestConfig } from 'next-intl/server';
import { isValidTimeZone, LOCALE_COOKIE, TIMEZONE_COOKIE } from './locale-cookie';
import { loadMessages } from './messages';
import { getI18nSettings } from './settings';

/**
 * Per-request next-intl configuration.
 *
 * The portal does not put the locale in the URL (it lives behind a login, so there is no
 * SEO reason to), and resolves it with the shared order from plan.md section 9.1. For
 * signed-in users the profile and organization levels arrive through the cookie, which
 * the client keeps aligned with `GET /me` (`syncPreferencesAction`); otherwise the
 * cookie, `Accept-Language` and `DEFAULT_LOCALE` decide. The time zone works the same
 * way (profile -> organization -> `DEFAULT_TIMEZONE`).
 */
export default getRequestConfig(async () => {
  const settings = getI18nSettings();
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);

  const locale = resolveLocale(
    {
      cookieLocale: cookieStore.get(LOCALE_COOKIE)?.value,
      acceptLanguage: headerStore.get('accept-language'),
    },
    settings.enabledLocales,
    settings.defaultLocale,
  );

  return {
    locale,
    messages: await loadMessages(locale),
    timeZone: isValidTimeZone(cookieStore.get(TIMEZONE_COOKIE)?.value)
      ? cookieStore.get(TIMEZONE_COOKIE)?.value
      : settings.defaultTimeZone,
    onError(error) {
      // Missing keys are filled from the source locale by loadMessages, so reaching this
      // means a key is missing even in `en`; CI catches that, but log it loudly anyway.
      if (error.code === IntlErrorCode.MISSING_MESSAGE) {
        console.error(`[i18n] ${error.message}`);
      } else {
        console.error(error);
      }
    },
    getMessageFallback({ namespace, key }) {
      return [namespace, key].filter(Boolean).join('.');
    },
  };
});
