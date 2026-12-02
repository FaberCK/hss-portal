'use server';

import { isSupportedLocale } from '@portal/shared';
import { cookies } from 'next/headers';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE_SECONDS } from './locale-cookie';
import { getI18nSettings } from './settings';

/**
 * Server action behind the language switcher: remembers the chosen locale in a cookie.
 *
 * The value comes from the client, so it is validated against the enabled locales and
 * silently ignored otherwise. Persisting the choice to `users.locale` for signed-in
 * users is added in Phase 5.
 * @param locale Locale code selected by the user.
 */
export async function setLocaleAction(locale: string): Promise<void> {
  const { enabledLocales } = getI18nSettings();
  if (!isSupportedLocale(locale) || !enabledLocales.includes(locale)) return;

  const cookieStore = await cookies();
  cookieStore.set(LOCALE_COOKIE, locale, {
    path: '/',
    maxAge: LOCALE_COOKIE_MAX_AGE_SECONDS,
    sameSite: 'lax',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
  });
}
