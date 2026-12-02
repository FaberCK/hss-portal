import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

/** Flattened catalogs of one locale: `"<namespace>.<nested.key>"` -> ICU message. */
export type FlatCatalog = Map<string, string>;

/** All catalogs found in a messages directory, per locale. */
export interface CatalogSet {
  /** Locale -> namespace names found for that locale. */
  namespaces: Map<string, string[]>;
  /** Locale -> flattened messages. */
  messages: Map<string, FlatCatalog>;
  /** Structural problems found while reading (invalid JSON, non-string leaves, ...). */
  errors: string[];
}

/**
 * Reads `<dir>/<locale>/<namespace>.json` for every locale sub-directory.
 *
 * Keys are flattened with dots and prefixed by the namespace, which matches how
 * next-intl addresses them (`useTranslations('common')` + `t('home.title')`).
 * @param dir Absolute path of the messages directory. A missing directory yields no locales.
 */
export function readCatalogSet(dir: string): CatalogSet {
  const result: CatalogSet = { namespaces: new Map(), messages: new Map(), errors: [] };
  if (!existsSync(dir)) return result;

  for (const locale of readdirSync(dir).sort()) {
    const localeDir = path.join(dir, locale);
    if (!statSync(localeDir).isDirectory()) continue;

    const flat: FlatCatalog = new Map();
    const namespaces: string[] = [];
    for (const file of readdirSync(localeDir).sort()) {
      if (!file.endsWith('.json')) continue;
      const namespace = file.slice(0, -'.json'.length);
      namespaces.push(namespace);
      const filePath = path.join(localeDir, file);
      let data: unknown;
      try {
        data = JSON.parse(readFileSync(filePath, 'utf8'));
      } catch (error) {
        result.errors.push(`${filePath}: invalid JSON (${(error as Error).message})`);
        continue;
      }
      flatten(data, namespace, flat, filePath, result.errors);
    }
    result.namespaces.set(locale, namespaces);
    result.messages.set(locale, flat);
  }
  return result;
}

function flatten(
  value: unknown,
  prefix: string,
  out: FlatCatalog,
  filePath: string,
  errors: string[],
): void {
  if (typeof value === 'string') {
    out.set(prefix, value);
    return;
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) {
      errors.push(`${filePath}: "${prefix}" is an empty object`);
    }
    for (const [key, child] of entries) {
      if (key.includes('.')) {
        // next-intl uses "." as the path separator, so such a key could never be addressed.
        errors.push(`${filePath}: key "${prefix}.${key}" must not contain "."`);
        continue;
      }
      flatten(child, `${prefix}.${key}`, out, filePath, errors);
    }
    return;
  }
  errors.push(
    `${filePath}: "${prefix}" must be a string or an object, got ${JSON.stringify(value)}`,
  );
}
