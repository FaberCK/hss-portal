/**
 * Locale registry – the single source of truth for which languages the portal can speak.
 *
 * Adding a language means: add its code to {@link SUPPORTED_LOCALES}, add its entry to
 * {@link LOCALE_METADATA}, and ship message catalogs for it (web + API). No component code
 * changes are needed. Which of the supported locales are actually offered at runtime is
 * decided by the `ENABLED_LOCALES` environment variable (see {@link parseEnabledLocales}).
 */

/** All locales the code base has catalogs for. `en` is the source language. */
export const SUPPORTED_LOCALES = ['en', 'pl'] as const;

/** A locale code the portal supports (BCP 47 language subtag). */
export type Locale = (typeof SUPPORTED_LOCALES)[number];

/** Language in which keys are authored; every other catalog is checked against it. */
export const SOURCE_LOCALE: Locale = 'en';

/** Fallback when nothing else (user, organization, browser) selects a locale. */
export const DEFAULT_LOCALE: Locale = 'en';

/** Text direction of a locale; drives the `dir` attribute on `<html>`. */
export type TextDirection = 'ltr' | 'rtl';

/** Static, non-translatable facts about a locale. */
export interface LocaleMetadata {
  /** Writing direction, so RTL languages can be added without layout code changes. */
  dir: TextDirection;
}

/** Metadata for every supported locale. */
export const LOCALE_METADATA: Readonly<Record<Locale, LocaleMetadata>> = {
  en: { dir: 'ltr' },
  pl: { dir: 'ltr' },
};

/**
 * Type guard: is `value` one of the {@link SUPPORTED_LOCALES}?
 * @param value Any value, typically from a cookie, header, env var or database column.
 */
export function isSupportedLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/**
 * Parses the comma-separated `ENABLED_LOCALES` setting.
 *
 * Unknown codes are rejected rather than silently dropped, because a typo in production
 * configuration should stop the app at startup instead of hiding a language.
 * @param raw Raw env value, e.g. `"en,pl"`. Empty/undefined enables all supported locales.
 * @returns The enabled locales, in the configured order, without duplicates.
 * @throws Error if the value contains an unsupported locale code.
 */
export function parseEnabledLocales(raw: string | undefined): Locale[] {
  if (raw === undefined || raw.trim() === '') {
    return [...SUPPORTED_LOCALES];
  }
  const result: Locale[] = [];
  for (const part of raw.split(',')) {
    const code = part.trim().toLowerCase();
    if (code === '') continue;
    if (!isSupportedLocale(code)) {
      throw new Error(
        `Unsupported locale "${code}" in ENABLED_LOCALES (supported: ${SUPPORTED_LOCALES.join(', ')})`,
      );
    }
    if (!result.includes(code)) result.push(code);
  }
  if (result.length === 0) {
    throw new Error('ENABLED_LOCALES must contain at least one locale');
  }
  return result;
}
