import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CatalogConfig, type Issue, runCheck } from './check.js';

let root: string;

/** Writes `files` (path relative to the temp repo root -> content) to disk. */
function writeTree(files: Record<string, unknown>): void {
  for (const [relative, content] of Object.entries(files)) {
    const full = path.join(root, relative);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, typeof content === 'string' ? content : JSON.stringify(content));
  }
}

function check(catalog: Partial<CatalogConfig> = {}): Issue[] {
  return runCheck({
    repoRoot: root,
    locales: ['en', 'pl'],
    sourceLocale: 'en',
    catalogs: [{ name: 'web', dir: 'messages', sources: ['src'], ...catalog }],
  });
}

const errors = (issues: Issue[]) =>
  issues.filter((i) => i.severity === 'error').map((i) => i.message);

const PAGE = `
import { getTranslations } from 'next-intl/server';
export async function Page() {
  const t = await getTranslations('common');
  return t('title') + t('greeting', { name: 'x' });
}
`;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'i18n-check-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('runCheck', () => {
  it('passes for consistent catalogs that are all used', () => {
    writeTree({
      'messages/en/common.json': { title: 'Title', greeting: 'Hi {name}' },
      'messages/pl/common.json': { title: 'Tytul', greeting: 'Czesc {name}' },
      'src/page.tsx': PAGE,
    });
    expect(check()).toEqual([]);
  });

  it('reports missing and extra keys in a translation', () => {
    writeTree({
      'messages/en/common.json': { title: 'Title', greeting: 'Hi {name}' },
      'messages/pl/common.json': { title: 'Tytul', other: 'X' },
      'src/page.tsx': PAGE,
    });
    expect(errors(check())).toEqual([
      '[pl] missing key "common.greeting"',
      '[pl] extra key "common.other" (not in en)',
    ]);
  });

  it('reports missing namespaces and locales', () => {
    writeTree({
      'messages/en/common.json': { title: 'T' },
      'messages/en/auth.json': { login: 'L' },
      'messages/pl/common.json': { title: 'T' },
    });
    expect(errors(check({ sources: [] }))).toContain('[pl] missing namespace file "auth.json"');

    rmSync(path.join(root, 'messages/pl'), { recursive: true });
    expect(errors(check({ sources: [] }))).toContain('locale "pl" has no catalogs');
  });

  it('reports invalid ICU syntax and placeholder mismatches', () => {
    writeTree({
      'messages/en/common.json': { a: 'Hi {name}', b: '{count, plural, one {#} other {#}}' },
      'messages/pl/common.json': { a: 'Czesc {imie}', b: '{count, plural, one {#} other {#}' },
    });
    const messages = errors(check({ sources: [] }));
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatch(/common\.a: placeholders \{imie\} differ from en \{name\}/);
    expect(messages[1]).toMatch(/common\.b: invalid ICU message/);
  });

  it('reports keys used in code but missing, and unused keys', () => {
    writeTree({
      'messages/en/common.json': { title: 'T', unused: 'U' },
      'messages/pl/common.json': { title: 'T', unused: 'U' },
      'src/page.tsx': PAGE,
    });
    expect(errors(check())).toEqual([
      'key "common.greeting" is used in code but missing in en',
      'key "common.unused" is not used in code',
    ]);
  });

  it('binds each translator to its own namespace and supports nested namespaces', () => {
    writeTree({
      'messages/en/common.json': { a: 'A', nested: { b: 'B' } },
      'messages/pl/common.json': { a: 'A', nested: { b: 'B' } },
      'src/two.tsx': `
        import { useTranslations } from 'next-intl';
        export function One() { const t = useTranslations('common'); return t('a'); }
        export function Two() { const t = useTranslations('common.nested'); return t.rich('b'); }
      `,
    });
    expect(check()).toEqual([]);
  });

  it('warns about computed keys and honours dynamicKeyPrefixes', () => {
    writeTree({
      'messages/en/errors.json': { NOT_FOUND: 'Not found' },
      'messages/pl/errors.json': { NOT_FOUND: 'Nie znaleziono' },
      'src/error.tsx': `
        import { useTranslations } from 'next-intl';
        export function E({ code }: { code: string }) { const t = useTranslations('errors'); return t(code); }
      `,
    });
    // Keys of a dynamic namespace are kept, and computed keys inside it are accepted.
    expect(check({ dynamicKeyPrefixes: ['errors.'] })).toEqual([]);
    // Without the prefix: the key is unused and the computed call is reported.
    const issues = check({ dynamicKeyPrefixes: [] });
    expect(errors(issues)).toHaveLength(1);
    const warnings = issues.filter((issue) => issue.severity === 'warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toMatch(/src\/error\.tsx:3: computed translation key in "errors"/);
  });

  it('accepts template-literal keys whose static start lies in a dynamic prefix', () => {
    writeTree({
      'messages/en/errors.json': { codes: { NOT_FOUND: 'Not found' } },
      'messages/pl/errors.json': { codes: { NOT_FOUND: 'Nie znaleziono' } },
      'src/error.tsx': `
        import { useTranslations } from 'next-intl';
        export function E({ code }: { code: string }) {
          const t = useTranslations('errors');
          return [t(\`codes.\${code}\`), t(\`other.\${code}\`)];
        }
      `,
    });
    const issues = check({ dynamicKeyPrefixes: ['errors.codes.'] });
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toMatch(/src\/error\.tsx:5: computed translation key/);
  });

  it('skips a catalog location that has no locales yet', () => {
    expect(check({ dir: 'does-not-exist' })).toEqual([]);
  });

  it('reports structural problems in catalogs', () => {
    writeTree({
      'messages/en/common.json': '{ not json',
      'messages/pl/common.json': { 'a.b': 'x', list: ['x'] },
    });
    const messages = errors(check({ sources: [] }));
    expect(messages.some((m) => m.includes('invalid JSON'))).toBe(true);
    expect(messages.some((m) => m.includes('must not contain "."'))).toBe(true);
    expect(messages.some((m) => m.includes('must be a string or an object'))).toBe(true);
  });
});
