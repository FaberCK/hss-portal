import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { createActiveUser, signIn } from './support/flows';
import { type TestLocale } from './support/messages';

/**
 * Automated accessibility check (plan.md Phase 8, section 11: WCAG AA). Every page is
 * scanned with axe-core's WCAG 2.0/2.1 level A and AA rules, signed out and signed in as
 * a Super Admin (who sees every admin screen), in both locales and both color schemes.
 * axe finds the machine-checkable problems (names, labels, contrast, landmarks, ARIA);
 * keyboard flows and screen-reader wording still need a manual review.
 *
 * The signed-in part uses one session and switches language and color scheme inside it:
 * every sign-in counts against the per-IP login limit the whole suite shares.
 */

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const LOCALES = ['en', 'pl'] as const satisfies readonly TestLocale[];
const COLOR_SCHEMES = ['light', 'dark'] as const;

/** Pages reachable without a session (token pages render their "missing link" state). */
const PUBLIC_PAGES = ['/login', '/forgot-password', '/reset-password', '/accept-invitation'];

/** Pages of the signed-in portal; `:self` is replaced by the signed-in user's id. */
const PORTAL_PAGES = [
  '/',
  '/profile',
  '/s/demo',
  '/admin/structure',
  '/admin/departments',
  '/admin/hubs',
  '/admin/users',
  '/admin/users/new',
  '/admin/users/:self',
  '/admin/subsystems',
  '/admin/audit',
];

/**
 * Opens a page and waits until its data has loaded (no skeleton left), so axe sees the
 * real content rather than the loading state.
 * @param page Browser page.
 * @param path Route to open.
 */
async function openSettled(page: Page, path: string): Promise<void> {
  // Not `networkidle`: the dev server keeps a connection open on the public pages.
  await page.goto(path, { waitUntil: 'load' });
  await expect(page.locator('main')).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
}

/**
 * Scans the current page and returns its violations as readable lines (rule, impact,
 * help text and the offending elements), empty when the page passes.
 * @param page Browser page.
 * @param label Page name used in the report.
 */
async function scan(page: Page, label: string): Promise<string[]> {
  const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  return result.violations.map(
    (v) =>
      `${label}: [${v.impact ?? 'n/a'}] ${v.id} – ${v.help}\n` +
      v.nodes.map((n) => `      ${n.target.join(' ')}`).join('\n'),
  );
}

/**
 * Sets the language the next page loads are rendered in: the cookie the server reads and,
 * when signed in, the profile the client syncs that cookie from.
 * @param page Browser page.
 * @param baseURL Origin of the portal.
 * @param locale Language to switch to.
 * @param signedIn Whether to save the language in the profile too.
 */
async function switchLocale(
  page: Page,
  baseURL: string,
  locale: TestLocale,
  signedIn: boolean,
): Promise<void> {
  if (signedIn) {
    const response = await page.request.patch('/api/v1/me', {
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      data: { locale },
    });
    expect(response.status(), await response.text()).toBe(200);
  }
  await page.context().addCookies([{ name: 'NEXT_LOCALE', value: locale, url: baseURL }]);
}

test.describe('accessibility (WCAG 2.1 A/AA, axe)', () => {
  test.setTimeout(900_000);

  test('public pages have no violations', async ({ page, baseURL }) => {
    const violations: string[] = [];
    for (const locale of LOCALES) {
      await switchLocale(page, baseURL ?? '', locale, false);
      for (const colorScheme of COLOR_SCHEMES) {
        await page.emulateMedia({ colorScheme });
        for (const path of PUBLIC_PAGES) {
          await openSettled(page, path);
          await expect(page.locator('html')).toHaveAttribute('lang', locale);
          violations.push(...(await scan(page, `${locale} ${colorScheme} ${path}`)));
        }
      }
    }
    expect(violations, violations.join('\n')).toEqual([]);
  });

  test('portal and admin pages have no violations', async ({ page, request, baseURL }) => {
    const user = await createActiveUser(request, { globalRole: 'SUPER_ADMIN' });
    await signIn(page, user);
    const violations: string[] = [];
    for (const locale of LOCALES) {
      await switchLocale(page, baseURL ?? '', locale, true);
      for (const colorScheme of COLOR_SCHEMES) {
        await page.emulateMedia({ colorScheme });
        for (const route of PORTAL_PAGES) {
          await openSettled(page, route.replace(':self', user.id));
          await expect(page.locator('html')).toHaveAttribute('lang', locale);
          violations.push(...(await scan(page, `${locale} ${colorScheme} ${route}`)));
        }
      }
    }
    expect(violations, violations.join('\n')).toEqual([]);
  });
});
