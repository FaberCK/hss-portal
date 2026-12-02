import { readFileSync } from 'node:fs';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { isSupportedLocale, type Locale, SOURCE_LOCALE } from '@portal/shared';
import { IntlMessageFormat } from 'intl-messageformat';
import { APP_CONFIG } from '../config/config.module.js';
import { type AppConfig } from '../config/env.js';

/** Backend message namespaces; one JSON file per locale and namespace. */
export const API_NAMESPACES = ['mail'] as const;

/** Values interpolated into a message. */
export type MessageParams = Record<string, string | number | Date>;

type Catalog = { [key: string]: string | Catalog };

/**
 * Backend translations (plan.md section 9.1): the only user-facing text the API produces
 * is e-mail, rendered in the recipient's locale.
 *
 * Catalogs live next to this file in `<locale>/<namespace>.json` (copied to `dist/` by
 * the Nest CLI) and use ICU MessageFormat like the web catalogs. `pnpm i18n:check`
 * verifies that every locale has the same keys and valid ICU syntax.
 */
@Injectable()
export class I18nService {
  private readonly logger = new Logger(I18nService.name);
  private readonly catalogs = new Map<Locale, Record<string, Catalog>>();
  private readonly formats = new Map<string, IntlMessageFormat>();

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    const locales = new Set<Locale>([SOURCE_LOCALE, ...config.i18n.enabledLocales]);
    for (const locale of locales) {
      const namespaces: Record<string, Catalog> = {};
      for (const namespace of API_NAMESPACES) {
        const url = new URL(`./${locale}/${namespace}.json`, import.meta.url);
        namespaces[namespace] = JSON.parse(readFileSync(url, 'utf8')) as Catalog;
      }
      this.catalogs.set(locale, namespaces);
    }
  }

  /**
   * Picks the locale for a recipient: own preference, then organization default, then
   * the portal default (plan.md section 9.1). Only enabled locales are returned.
   * @param candidates Preferences in priority order; null/unknown entries are skipped.
   */
  resolveLocale(...candidates: Array<string | null | undefined>): Locale {
    for (const candidate of candidates) {
      if (isSupportedLocale(candidate) && this.config.i18n.enabledLocales.includes(candidate)) {
        return candidate;
      }
    }
    return this.config.i18n.defaultLocale;
  }

  /**
   * Formats a message. A key missing in `locale` falls back to the default and then the
   * source locale; CI (`i18n:check`) keeps that from happening in practice.
   * @param locale Target locale.
   * @param key `namespace.path.to.message`, e.g. `mail.invitation.subject`.
   * @param params ICU arguments.
   */
  t(locale: Locale, key: string, params: MessageParams = {}): string {
    const order = [locale, this.config.i18n.defaultLocale, SOURCE_LOCALE];
    for (const candidate of order) {
      const message = this.lookup(candidate, key);
      if (message !== undefined) {
        if (candidate !== locale) this.logger.warn(`Missing "${key}" in ${locale}`);
        return this.format(candidate, key, message, params);
      }
    }
    throw new Error(`Unknown message key: ${key}`);
  }

  /**
   * Whether a message exists in the source locale (optional template parts).
   * @param key Message key.
   */
  has(key: string): boolean {
    return this.lookup(SOURCE_LOCALE, key) !== undefined;
  }

  private lookup(locale: Locale, key: string): string | undefined {
    const [namespace, ...path] = key.split('.');
    let node: string | Catalog | undefined = this.catalogs.get(locale)?.[namespace ?? ''];
    for (const part of path) {
      if (node === undefined || typeof node === 'string') return undefined;
      node = node[part];
    }
    return typeof node === 'string' ? node : undefined;
  }

  private format(locale: Locale, key: string, message: string, params: MessageParams): string {
    const cacheKey = `${locale}:${key}`;
    let format = this.formats.get(cacheKey);
    if (!format) {
      format = new IntlMessageFormat(message, locale);
      this.formats.set(cacheKey, format);
    }
    return String(format.format(params));
  }
}
