import { type Locale } from './locales.js';

/** Inputs for {@link resolveLocale}, in priority order. Every field is optional. */
export interface LocaleResolutionInput {
  /** `users.locale` of the signed-in user. */
  userLocale?: string | null;
  /** Locale explicitly chosen on a public page (language switcher cookie). */
  cookieLocale?: string | null;
  /** `organizations.default_locale` of the user's organization. */
  organizationLocale?: string | null;
  /** Raw `Accept-Language` header sent by the browser. */
  acceptLanguage?: string | null;
}

/**
 * Picks the locale for a request following the order from plan.md section 9.1:
 * user profile, then explicit cookie choice, then organization default, then the
 * browser's `Accept-Language`, then the configured default.
 *
 * Every candidate is checked against `enabledLocales`, so a stale value (e.g. a user
 * whose saved language was later disabled) falls through instead of breaking the UI.
 * @param input Candidate locales from the request context.
 * @param enabledLocales Locales enabled in this deployment (`ENABLED_LOCALES`).
 * @param defaultLocale Deployment default (`DEFAULT_LOCALE`); must be enabled.
 */
export function resolveLocale(
  input: LocaleResolutionInput,
  enabledLocales: readonly Locale[],
  defaultLocale: Locale,
): Locale {
  const pick = (candidate: string | null | undefined): Locale | undefined => {
    if (!candidate) return undefined;
    const normalized = candidate.trim().toLowerCase();
    return enabledLocales.find((locale) => locale === normalized);
  };

  return (
    pick(input.userLocale) ??
    pick(input.cookieLocale) ??
    pick(input.organizationLocale) ??
    matchAcceptLanguage(input.acceptLanguage, enabledLocales) ??
    defaultLocale
  );
}

/**
 * Finds the best enabled locale for an `Accept-Language` header.
 *
 * Entries are tried by descending quality (`q`), and a regional tag such as `pl-PL`
 * matches its base language `pl` because the portal does not ship regional variants.
 * @param header Raw header value, e.g. `"pl-PL,pl;q=0.9,en;q=0.8"`.
 * @param enabledLocales Locales that may be returned.
 * @returns The matching locale, or `undefined` if nothing matches.
 */
export function matchAcceptLanguage(
  header: string | null | undefined,
  enabledLocales: readonly Locale[],
): Locale | undefined {
  if (!header) return undefined;

  const ranges = header
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';');
      const qParam = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      const quality = qParam === undefined ? 1 : Number.parseFloat(qParam.slice(2));
      return { tag: tag.trim().toLowerCase(), quality: Number.isNaN(quality) ? 0 : quality, index };
    })
    // q=0 means "not acceptable"; ties keep header order (stable sort by original index).
    .filter((range) => range.tag !== '' && range.quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index);

  for (const { tag } of ranges) {
    const base = tag.split('-')[0];
    const match = enabledLocales.find((locale) => locale === tag || locale === base);
    if (match) return match;
  }
  return undefined;
}
