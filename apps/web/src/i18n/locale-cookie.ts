/**
 * Cookie holding the language picked with the switcher on public pages.
 * Uses next-intl's conventional name so its tooling recognizes it.
 */
export const LOCALE_COOKIE = 'NEXT_LOCALE';

/** One year: the choice should survive browser restarts. */
export const LOCALE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;
