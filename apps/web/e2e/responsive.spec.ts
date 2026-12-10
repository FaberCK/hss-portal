import { expect, type Page, test } from '@playwright/test';
import { createActiveUser, signIn } from './support/flows';

/**
 * Tablet check (plan.md Phase 8, section 11: desktop-first, usable on tablet). Every page
 * is opened at a portrait tablet viewport and must not scroll sideways: content that is
 * wider than the screen (tables, toolbars) has to wrap or scroll inside its own box.
 * Screenshots are attached to the report for a visual review.
 */

const TABLET = { width: 768, height: 1024 };

/** Pages reachable without a session. */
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
 * Opens a page, waits for its data and reports whether the document is wider than the
 * viewport (a horizontal page scrollbar), with the widest offending elements.
 * @param page Browser page.
 * @param path Route to open.
 */
async function overflowOf(page: Page, path: string): Promise<string | null> {
  // Not `networkidle`: the dev server keeps a connection open on the public pages.
  await page.goto(path, { waitUntil: 'load' });
  await expect(page.locator('main')).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await test.info().attach(`tablet ${path}`, {
    body: await page.screenshot({ fullPage: true }),
    contentType: 'image/png',
  });
  return page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= viewport) return null;
    // Elements whose right edge passes the viewport, outermost first.
    const culprits = [...document.querySelectorAll('body *')]
      .filter((el) => el.getBoundingClientRect().right > viewport + 1)
      .filter(
        (el) => !el.parentElement || el.parentElement.getBoundingClientRect().right <= viewport + 1,
      )
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 4).join('.')}`);
    return `${document.documentElement.scrollWidth}px > ${viewport}px: ${culprits.join(', ')}`;
  });
}

test.describe('tablet layout (768 x 1024)', () => {
  test.use({ viewport: TABLET, hasTouch: true });
  test.setTimeout(300_000);

  test('public pages fit the screen width', async ({ page }) => {
    const problems: string[] = [];
    for (const path of PUBLIC_PAGES) {
      const overflow = await overflowOf(page, path);
      if (overflow) problems.push(`${path}: ${overflow}`);
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });

  test('portal and admin pages fit the screen width', async ({ page, request }) => {
    const user = await createActiveUser(request, { globalRole: 'SUPER_ADMIN' });
    await signIn(page, user);
    const problems: string[] = [];
    for (const route of PORTAL_PAGES) {
      const overflow = await overflowOf(page, route.replace(':self', user.id));
      if (overflow) problems.push(`${route}: ${overflow}`);
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });
});
