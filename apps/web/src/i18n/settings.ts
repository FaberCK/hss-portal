import {
  DEFAULT_LOCALE,
  type Locale,
  isSupportedLocale,
  parseEnabledLocales,
} from '@portal/shared';

/** Deployment-level i18n settings, read from the environment at runtime (server only). */
export interface I18nSettings {
  /** Locales offered in this deployment (`ENABLED_LOCALES`). */
  enabledLocales: Locale[];
  /** Fallback locale (`DEFAULT_LOCALE`); always one of `enabledLocales`. */
  defaultLocale: Locale;
  /** IANA time zone used until per-user/organization zones exist (`DEFAULT_TIMEZONE`). */
  defaultTimeZone: string;
}

let cached: I18nSettings | undefined;

/**
 * Returns the validated i18n settings.
 *
 * Read lazily (not at module load) so the same production image can be configured per
 * environment, and cached because env vars do not change during the process lifetime.
 * @throws Error on an invalid configuration, so the problem surfaces on the first request.
 */
export function getI18nSettings(): I18nSettings {
  if (cached) return cached;

  const enabledLocales = parseEnabledLocales(process.env.ENABLED_LOCALES);
  const rawDefault = process.env.DEFAULT_LOCALE ?? DEFAULT_LOCALE;
  if (!isSupportedLocale(rawDefault) || !enabledLocales.includes(rawDefault)) {
    throw new Error(`DEFAULT_LOCALE "${rawDefault}" must be one of ENABLED_LOCALES`);
  }
  cached = {
    enabledLocales,
    defaultLocale: rawDefault,
    defaultTimeZone: process.env.DEFAULT_TIMEZONE ?? 'UTC',
  };
  return cached;
}
