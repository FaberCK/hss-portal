'use server';

import { isSupportedLocale } from '@portal/shared';
import { cookies } from 'next/headers';
import {
  isValidTimeZone,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE_SECONDS,
  TIMEZONE_COOKIE,
} from './locale-cookie';
import { getI18nSettings } from './settings';

/** Attributes of the preference cookies (not secrets, but no script needs them). */
const COOKIE_OPTIONS = {
  path: '/',
  maxAge: LOCALE_COOKIE_MAX_AGE_SECONDS,
  sameSite: 'lax',
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
} as const;

/**
 * Server action behind the language switcher: remembers the chosen locale in a cookie.
 * For signed-in users the switcher also saves it to the profile (`PATCH /me`) first.
 *
 * The value comes from the client, so it is validated against the enabled locales and
 * silently ignored otherwise.
 * @param locale Locale code selected by the user.
 */
export async function setLocaleAction(locale: string): Promise<void> {
  const { enabledLocales } = getI18nSettings();
  if (!isSupportedLocale(locale) || !enabledLocales.includes(locale)) return;
  const cookieStore = await cookies();
  cookieStore.set(LOCALE_COOKIE, locale, COOKIE_OPTIONS);
}

/** The profile values {@link syncPreferencesAction} needs. */
export interface ProfilePreferences {
  /** `users.locale`: explicit choice, or null for "organization default". */
  locale: string | null;
  /** Locale after the API's fallbacks (user, organization, default). */
  effectiveLocale: string;
  /** Time zone after the API's fallbacks. */
  effectiveTimezone: string;
}

/**
 * Aligns the language and time-zone cookies with the signed-in user's profile, so
 * server-rendered pages follow the resolution order of plan.md section 9.1 without the
 * web server calling the API on every render. Called after sign-in and whenever the
 * profile is loaded.
 *
 * Language: the user's own choice wins; without one, a language explicitly picked on
 * this browser (cookie) is kept, otherwise the organization default (`effectiveLocale`)
 * is used. Returns whether anything changed, so the caller can re-render.
 * @param prefs Values from `GET /me`.
 */
export async function syncPreferencesAction(prefs: ProfilePreferences): Promise<boolean> {
  const { enabledLocales } = getI18nSettings();
  const cookieStore = await cookies();
  const enabled = (value: string | null | undefined): value is string =>
    !!value && isSupportedLocale(value) && enabledLocales.includes(value);

  const current = cookieStore.get(LOCALE_COOKIE)?.value;
  const wanted = enabled(prefs.locale)
    ? prefs.locale
    : enabled(current)
      ? current
      : enabled(prefs.effectiveLocale)
        ? prefs.effectiveLocale
        : undefined;

  let changed = false;
  if (wanted && wanted !== current) {
    cookieStore.set(LOCALE_COOKIE, wanted, COOKIE_OPTIONS);
    changed = true;
  }
  if (
    isValidTimeZone(prefs.effectiveTimezone) &&
    cookieStore.get(TIMEZONE_COOKIE)?.value !== prefs.effectiveTimezone
  ) {
    cookieStore.set(TIMEZONE_COOKIE, prefs.effectiveTimezone, COOKIE_OPTIONS);
    changed = true;
  }
  return changed;
}
