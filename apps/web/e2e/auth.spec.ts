import { expect, test } from '@playwright/test';
import { createInvitedUser, TEST_PASSWORD } from './support/db';
import { createActiveUser, formError, greeting, signIn, submitLogin } from './support/flows';
import { linkToken, waitForMail } from './support/mailpit';
import { mailText, t } from './support/messages';

const NEW_PASSWORD = 'Copper-Harbor-Meadow-7390';

test('an unauthenticated visitor is sent to the login page and back afterwards', async ({
  page,
  request,
}) => {
  const user = await createActiveUser(request);
  await page.goto('/profile');
  await expect(page).toHaveURL('/login?returnTo=%2Fprofile');

  await submitLogin(page, user.email, TEST_PASSWORD);
  await expect(page).toHaveURL('/profile');
  await expect(page.getByRole('heading', { name: t('en', 'portal.profile.title') })).toBeVisible();
});

test('an invited user activates the account and signs in', async ({ page }) => {
  const user = await createInvitedUser();
  await page.goto(`/accept-invitation#token=${user.invitationToken}`);
  await expect(
    page.getByRole('heading', { name: t('en', 'auth.setPassword.invitationTitle') }),
  ).toBeVisible();
  await page
    .getByLabel(t('en', 'auth.setPassword.newPassword'), { exact: true })
    .fill(TEST_PASSWORD);
  await page
    .getByLabel(t('en', 'auth.setPassword.confirmPassword'), { exact: true })
    .fill(TEST_PASSWORD);
  await page.getByRole('button', { name: t('en', 'auth.setPassword.submit') }).click();

  await expect(page).toHaveURL('/login?reason=invitationAccepted');
  await expect(page.getByText(t('en', 'auth.login.reasons.invitationAccepted'))).toBeVisible();
  await submitLogin(page, user.email, TEST_PASSWORD);
  await expect(greeting(page, user, 'en')).toBeVisible();
});

test('a wrong password shows a localized error', async ({ page, request }) => {
  const user = await createActiveUser(request);
  await page.goto('/login');
  await submitLogin(page, user.email, 'Not-The-Right-Password-1');
  await expect(formError(page)).toHaveText(t('en', 'errors.codes.AUTH_INVALID_CREDENTIALS'));

  // Switching the language on the login page re-renders it in Polish.
  await page.getByLabel(t('en', 'common.languageSwitcher.label')).selectOption('pl');
  await expect(
    page.getByRole('heading', { name: t('pl', 'auth.login.title'), exact: true }),
  ).toBeVisible();
  await submitLogin(page, user.email, 'Not-The-Right-Password-2', 'pl');
  await expect(formError(page)).toHaveText(t('pl', 'errors.codes.AUTH_INVALID_CREDENTIALS'));
});

test('signing out ends the session', async ({ page, request }) => {
  const user = await createActiveUser(request);
  await signIn(page, user);

  await page.getByRole('button', { name: t('en', 'portal.userMenu.open') }).click();
  await page.getByRole('menuitem', { name: t('en', 'portal.userMenu.signOut') }).click();
  await expect(page).toHaveURL('/login?reason=signedOut');
  await expect(page.getByText(t('en', 'auth.login.reasons.signedOut'))).toBeVisible();

  const cookies = await page.context().cookies();
  expect(cookies.map((cookie) => cookie.name)).not.toContain('access_token');
  await page.goto('/');
  await expect(page).toHaveURL('/login');
});

test('an expired access token is renewed silently', async ({ page, request }) => {
  const user = await createActiveUser(request);
  await signIn(page, user);

  // The access cookie lives 15 minutes; dropping it simulates its expiry.
  await page.context().clearCookies({ name: 'access_token' });
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: t('en', 'portal.profile.title') })).toBeVisible();
  await expect(page).toHaveURL('/profile');
  const cookies = await page.context().cookies();
  expect(cookies.map((cookie) => cookie.name)).toContain('access_token');
});

test('password reset by e-mail, sent in the user language', async ({ page, request }) => {
  const user = await createActiveUser(request, { locale: 'pl' });
  await page.goto('/login');
  await page.getByRole('link', { name: t('en', 'auth.login.forgotPassword') }).click();
  await expect(page).toHaveURL('/forgot-password');
  await page.getByLabel(t('en', 'auth.forgot.email'), { exact: true }).fill(user.email);
  await page.getByRole('button', { name: t('en', 'auth.forgot.submit') }).click();
  await expect(page.getByText(t('en', 'auth.forgot.sent'))).toBeVisible();

  // The page is English, but the e-mail follows the user's profile language.
  const mail = await waitForMail(user.email, mailText('pl', 'passwordReset.subject'));
  expect(mail.Text).toContain(mailText('pl', 'passwordReset.intro'));

  await page.goto(`/reset-password#token=${linkToken(mail)}`);
  await page
    .getByLabel(t('en', 'auth.setPassword.newPassword'), { exact: true })
    .fill(NEW_PASSWORD);
  await page
    .getByLabel(t('en', 'auth.setPassword.confirmPassword'), { exact: true })
    .fill(NEW_PASSWORD);
  await page.getByRole('button', { name: t('en', 'auth.setPassword.submit') }).click();
  await expect(page).toHaveURL('/login?reason=passwordReset');

  await submitLogin(page, user.email, TEST_PASSWORD);
  await expect(formError(page)).toHaveText(t('en', 'errors.codes.AUTH_INVALID_CREDENTIALS'));
  await submitLogin(page, user.email, NEW_PASSWORD);
  // Signed in, the portal switches to the profile language.
  await expect(greeting(page, user, 'pl')).toBeVisible();
});

test('a user changes their e-mail address in the profile and confirms it by mail', async ({
  page,
  request,
}) => {
  const user = await createActiveUser(request, { locale: 'pl' });
  const newEmail = `moved-${user.id}@e2e.test`;
  await signIn(page, user);
  await page.goto('/profile');
  const section = page.locator('section').filter({
    has: page.getByRole('heading', { name: t('pl', 'portal.profile.emailChange.title') }),
  });
  await section.getByLabel(t('pl', 'portal.emailChange.newEmail'), { exact: true }).fill(newEmail);
  await section
    .getByLabel(t('pl', 'portal.emailChange.currentPassword'), { exact: true })
    .fill(TEST_PASSWORD);
  await section.getByRole('button', { name: t('pl', 'portal.emailChange.submit') }).click();
  await expect(section.getByRole('status')).toContainText(newEmail);

  // The link goes to the new address, in the user's language.
  const mail = await waitForMail(newEmail, mailText('pl', 'emailChange.subject'));
  await page.goto(`/confirm-email#token=${linkToken(mail)}`);
  await page.getByRole('button', { name: t('pl', 'auth.confirmEmail.submit') }).click();
  await expect(page).toHaveURL('/login?reason=emailChanged');
  await expect(page.getByText(t('pl', 'auth.login.reasons.emailChanged'))).toBeVisible();

  // Signed out everywhere; the new address and the EID both sign in.
  await submitLogin(page, newEmail, TEST_PASSWORD, 'pl');
  await expect(greeting(page, user, 'pl')).toBeVisible();
  await waitForMail(user.email, mailText('pl', 'emailChanged.subject'));
});
