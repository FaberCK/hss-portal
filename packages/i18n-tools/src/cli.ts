/**
 * `pnpm i18n:check` entry point. Reads `i18n.config.json` from the repo root, runs all
 * checks for the locales registered in `@portal/shared` and exits non-zero on errors.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { SOURCE_LOCALE, SUPPORTED_LOCALES } from '@portal/shared';
import { type CatalogConfig, runCheck } from './check.js';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const configPath = path.join(repoRoot, 'i18n.config.json');
const config = JSON.parse(readFileSync(configPath, 'utf8')) as { catalogs: CatalogConfig[] };

const issues = runCheck({
  repoRoot,
  catalogs: config.catalogs,
  locales: SUPPORTED_LOCALES,
  sourceLocale: SOURCE_LOCALE,
});

for (const issue of issues) {
  const line = `${issue.severity.toUpperCase()} [${issue.catalog}] ${issue.message}`;
  if (issue.severity === 'error') console.error(line);
  else console.warn(line);
}

const errors = issues.filter((issue) => issue.severity === 'error').length;
const warnings = issues.length - errors;
console.log(
  `i18n check: ${errors} error(s), ${warnings} warning(s); locales: ${SUPPORTED_LOCALES.join(', ')} (source: ${SOURCE_LOCALE})`,
);
process.exitCode = errors > 0 ? 1 : 0;
