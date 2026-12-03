import path from 'node:path';
import { type CatalogSet, readCatalogSet } from './catalog.js';
import { parseIcu } from './icu.js';
import { collectUsage } from './usage.js';

/** One catalog location to check, as declared in `i18n.config.json`. */
export interface CatalogConfig {
  /** Short label used in output, e.g. `web`. */
  name: string;
  /** Messages directory relative to the repo root (`<dir>/<locale>/<namespace>.json`). */
  dir: string;
  /** Source directories scanned for key usage; empty disables used/unused checks. */
  sources: string[];
  /**
   * Key prefixes that are looked up with computed keys (e.g. `errors.` for API error
   * codes). Keys under them are never reported as unused, and a computed key whose
   * static start (namespace + template head) lies inside such a prefix is not reported
   * either.
   */
  dynamicKeyPrefixes?: string[];
}

/** Severity of a finding; any error fails the check. */
export type Severity = 'error' | 'warning';

/** A single finding. */
export interface Issue {
  severity: Severity;
  catalog: string;
  message: string;
}

/** Inputs of {@link runCheck}. */
export interface CheckOptions {
  repoRoot: string;
  catalogs: CatalogConfig[];
  /** Locales every catalog must provide (`SUPPORTED_LOCALES`). */
  locales: readonly string[];
  /** Locale whose catalogs define the key set (`SOURCE_LOCALE`). */
  sourceLocale: string;
}

/**
 * Runs every i18n quality gate from plan.md section 9.2:
 *  1. each supported locale has the same namespaces and keys as the source locale;
 *  2. every message is valid ICU and uses the same placeholders as the source;
 *  3. every key used in code exists in the source locale;
 *  4. no key in the source locale is unused (unless covered by a dynamic prefix).
 * @returns All findings; the caller decides how to print them and the exit code.
 */
export function runCheck(options: CheckOptions): Issue[] {
  const issues: Issue[] = [];
  for (const catalog of options.catalogs) {
    const set = readCatalogSet(path.join(options.repoRoot, catalog.dir));
    const report = (severity: Severity, message: string) =>
      issues.push({ severity, catalog: catalog.name, message });

    for (const error of set.errors) report('error', error);

    // A catalog location with no locale directories at all is simply not in use yet.
    if (set.messages.size === 0) continue;

    checkParity(set, options, report);
    if (catalog.sources.length > 0) checkUsage(set, catalog, options, report);
  }
  return issues;
}

function checkParity(
  set: CatalogSet,
  { locales, sourceLocale }: CheckOptions,
  report: (severity: Severity, message: string) => void,
): void {
  for (const locale of set.messages.keys()) {
    if (!locales.includes(locale)) {
      report('error', `directory "${locale}" is not a supported locale (${locales.join(', ')})`);
    }
  }

  const source = set.messages.get(sourceLocale);
  if (!source) {
    report('error', `source locale "${sourceLocale}" has no catalogs`);
    return;
  }

  const sourceArgs = new Map<string, Set<string>>();
  for (const [key, message] of source) {
    const parsed = parseIcu(message);
    if (parsed.ok) sourceArgs.set(key, parsed.arguments);
    else report('error', `[${sourceLocale}] ${key}: invalid ICU message (${parsed.error})`);
  }

  for (const locale of locales) {
    if (locale === sourceLocale) continue;
    const target = set.messages.get(locale);
    if (!target) {
      report('error', `locale "${locale}" has no catalogs`);
      continue;
    }

    const sourceNamespaces = set.namespaces.get(sourceLocale) ?? [];
    const targetNamespaces = set.namespaces.get(locale) ?? [];
    for (const ns of sourceNamespaces) {
      if (!targetNamespaces.includes(ns))
        report('error', `[${locale}] missing namespace file "${ns}.json"`);
    }
    for (const ns of targetNamespaces) {
      if (!sourceNamespaces.includes(ns))
        report('error', `[${locale}] extra namespace file "${ns}.json"`);
    }

    for (const key of source.keys()) {
      if (!target.has(key)) report('error', `[${locale}] missing key "${key}"`);
    }
    for (const [key, message] of target) {
      if (!source.has(key)) {
        report('error', `[${locale}] extra key "${key}" (not in ${sourceLocale})`);
        continue;
      }
      const parsed = parseIcu(message);
      if (!parsed.ok) {
        report('error', `[${locale}] ${key}: invalid ICU message (${parsed.error})`);
        continue;
      }
      const expected = sourceArgs.get(key);
      if (expected && !sameSet(expected, parsed.arguments)) {
        report(
          'error',
          `[${locale}] ${key}: placeholders {${[...parsed.arguments].sort().join(', ')}} differ from ${sourceLocale} {${[...expected].sort().join(', ')}}`,
        );
      }
    }
  }
}

function checkUsage(
  set: CatalogSet,
  catalog: CatalogConfig,
  { repoRoot, sourceLocale }: CheckOptions,
  report: (severity: Severity, message: string) => void,
): void {
  const source = set.messages.get(sourceLocale);
  if (!source) return;

  const usage = collectUsage(
    catalog.sources.map((dir) => path.join(repoRoot, dir)),
    repoRoot,
  );
  const keys = [...source.keys()];

  // A used key may be a leaf or a subtree (e.g. `t.raw('metadata')`).
  const isCovered = (key: string, used: string) => key === used || key.startsWith(`${used}.`);

  for (const used of usage.used) {
    if (!keys.some((key) => isCovered(key, used))) {
      report('error', `key "${used}" is used in code but missing in ${sourceLocale}`);
    }
  }

  const dynamicPrefixes = catalog.dynamicKeyPrefixes ?? [];
  for (const key of keys) {
    const used = [...usage.used].some((u) => isCovered(key, u));
    const dynamic = dynamicPrefixes.some((prefix) => key.startsWith(prefix));
    if (!used && !dynamic) report('error', `key "${key}" is not used in code`);
  }

  for (const call of usage.dynamic) {
    // A computed key with a static start inside a declared dynamic prefix is intended:
    // its possible keys are exactly the ones the prefix keeps from the unused check.
    const { prefix } = call;
    if (prefix && dynamicPrefixes.some((p) => prefix.startsWith(p))) continue;
    report(
      'warning',
      `${call.location}: computed translation key${call.namespace ? ` in "${call.namespace}"` : ''}; add its prefix to dynamicKeyPrefixes in i18n.config.json`,
    );
  }
}

function sameSet(a: Set<string>, b: Set<string>): boolean {
  return a.size === b.size && [...a].every((value) => b.has(value));
}
