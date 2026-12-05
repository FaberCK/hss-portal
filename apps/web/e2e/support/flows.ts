import { type APIRequestContext, expect, type Page } from '@playwright/test';
import { createInvitedUser, TEST_PASSWORD, type TestUser } from './db';
import { linkToken, waitForMail } from './mailpit';
import { t, type TestLocale } from './messages';

/**
 * Creates an account that can sign in: invited in the database, activated through the
 * API's real `accept-invitation` endpoint.
 * @param request Playwright API client (same base URL as the browser).
 * @param options Profile language of the user.
 */
export async function createActiveUser(
  request: APIRequestContext,
  options: { locale?: TestLocale | null; globalRole?: 'USER' | 'SUPER_ADMIN' } = {},
): Promise<TestUser> {
  const user = await createInvitedUser(options);
  const response = await request.post('/api/v1/auth/accept-invitation', {
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    data: { token: user.invitationToken, password: TEST_PASSWORD },
  });
  expect(response.status(), await response.text()).toBe(204);
  return user;
}

/**
 * Fills and submits the login form on the current page (which must be the login page).
 * @param page Browser page.
 * @param login Account e-mail or EID.
 * @param password Password to try.
 * @param locale Language the page is shown in.
 */
export async function submitLogin(
  page: Page,
  login: string,
  password: string,
  locale: TestLocale = 'en',
): Promise<void> {
  await page.getByLabel(t(locale, 'auth.login.login'), { exact: true }).fill(login);
  await page.getByLabel(t(locale, 'auth.login.password'), { exact: true }).fill(password);
  await page.getByRole('button', { name: t(locale, 'auth.login.submit'), exact: true }).click();
}

/**
 * Opens the login page, signs in and waits for the dashboard.
 * @param page Browser page.
 * @param user Account to sign in with.
 * @param password Password (defaults to the one test accounts are activated with).
 */
export async function signIn(page: Page, user: TestUser, password = TEST_PASSWORD): Promise<void> {
  await page.goto('/login');
  await submitLogin(page, user.email, password);
  await expect(page).toHaveURL((url) => url.pathname === '/');
}

/**
 * The dashboard greeting of a user in a language.
 * @param page Browser page.
 * @param user Signed-in account.
 * @param locale Expected language.
 */
export function greeting(page: Page, user: TestUser, locale: TestLocale) {
  return page.getByRole('heading', {
    name: t(locale, 'portal.dashboard.title', { name: user.firstName }),
  });
}

/**
 * The error alert of a form on the page or in a dialog. Next's route announcer is an
 * `alert` too (outside `main`; empty, or the page title after client navigation).
 * @param page Browser page.
 */
export function formError(page: Page) {
  return page.locator('main, [role="dialog"]').getByRole('alert').filter({ hasText: /\S/ });
}

/**
 * Activates an account invited through the admin UI: reads the invitation e-mail from
 * Mailpit and accepts it through the API.
 * @param request Playwright API client.
 * @param email The invited address.
 */
export async function acceptInvitationFromMail(
  request: APIRequestContext,
  email: string,
): Promise<void> {
  const mail = await waitForMail(email, (subject) => subject.length > 0);
  const response = await request.post('/api/v1/auth/accept-invitation', {
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    data: { token: linkToken(mail), password: TEST_PASSWORD },
  });
  expect(response.status(), await response.text()).toBe(204);
}
