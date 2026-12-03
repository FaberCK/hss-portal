import { readFileSync } from 'node:fs';
import path from 'node:path';

type Catalog = Record<string, unknown>;
const cache = new Map<string, Catalog>();

/**
 * Reads a catalog file once.
 * @param file Absolute path of the JSON catalog.
 */
function load(file: string): Catalog {
  let catalog = cache.get(file);
  if (!catalog) {
    catalog = JSON.parse(readFileSync(file, 'utf8')) as Catalog;
    cache.set(file, catalog);
  }
  return catalog;
}

/**
 * Looks up a message and fills simple `{name}` placeholders. Tests assert on the real
 * catalog texts, so a reworded message does not break them while a missing or
 * untranslated one does.
 * @param file Catalog file.
 * @param key Dotted key inside the file.
 * @param params Placeholder values.
 */
function lookup(file: string, key: string, params: Record<string, string>): string {
  let value: unknown = load(file);
  for (const part of key.split('.')) value = (value as Catalog | undefined)?.[part];
  if (typeof value !== 'string') throw new Error(`No message ${key} in ${file}`);
  return value.replace(/\{(\w+)\}/g, (match, name: string) => params[name] ?? match);
}

/** Locales the tests use. */
export type TestLocale = 'en' | 'pl';

/**
 * A web UI message: `t('pl', 'auth.login.submit')` (first segment = namespace).
 * @param locale Catalog locale.
 * @param key `<namespace>.<key>`.
 * @param params Placeholder values.
 */
export function t(locale: TestLocale, key: string, params: Record<string, string> = {}): string {
  const parts = key.split('.');
  // Subsystem catalogs are dotted namespaces: `subsystems.<key>` lives in `subsystems.<key>.json`.
  const depth = parts[0] === 'subsystems' ? 2 : 1;
  const namespace = parts.slice(0, depth).join('.');
  const file = path.resolve(import.meta.dirname, '../../messages', locale, `${namespace}.json`);
  return lookup(file, parts.slice(depth).join('.'), params);
}

/**
 * An e-mail message of the API (`apps/api/src/i18n/<locale>/mail.json`), with the
 * portal name filled in.
 * @param locale Catalog locale.
 * @param key Key inside the mail catalog, e.g. `passwordReset.subject`.
 */
export function mailText(locale: TestLocale, key: string): string {
  const file = path.resolve(import.meta.dirname, '../../../api/src/i18n', locale, 'mail.json');
  const portalName = lookup(file, 'common.portalName', {});
  return lookup(file, key, { portalName });
}
