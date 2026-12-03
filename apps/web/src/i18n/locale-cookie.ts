/**
 * Cookie holding the active language: picked with the switcher on public pages, or
 * synchronized from the signed-in user's profile (see `syncPreferencesAction`).
 * Uses next-intl's conventional name so its tooling recognizes it.
 */
export const LOCALE_COOKIE = 'NEXT_LOCALE';

/**
 * Cookie holding the signed-in user's effective time zone, synchronized from the
 * profile, so server-rendered dates use it too.
 */
export const TIMEZONE_COOKIE = 'portal_tz';

/** One year: the choice should survive browser restarts. */
export const LOCALE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/**
 * Whether `value` is an IANA time zone the runtime knows.
 * @param value Candidate time zone.
 */
export function isValidTimeZone(value: string | undefined): value is string {
  if (!value) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
