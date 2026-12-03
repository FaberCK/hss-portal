import { expect, test } from '@playwright/test';
import { savedLocale, TEST_PASSWORD } from './support/db';
import { createActiveUser, greeting, signIn, submitLogin } from './support/flows';
import { t } from './support/messages';

test('the language chosen in the portal is saved per user', async ({ browser, page, request }) => {
  const user = await createActiveUser(request);
  await signIn(page, user);
  await expect(greeting(page, user, 'en')).toBeVisible();

  await page.getByLabel(t('en', 'common.languageSwitcher.label')).selectOption('pl');
  await expect(greeting(page, user, 'pl')).toBeVisible();
  await expect.poll(() => savedLocale(user.id)).toBe('pl');

  // A fresh browser (no language cookie, English Accept-Language) gets Polish after
  // signing in, because the choice belongs to the account.
  const other = await browser.newContext({ locale: 'en-US' });
  const otherPage = await other.newPage();
  await otherPage.goto('/login');
  await expect(
    otherPage.getByRole('heading', { name: t('en', 'auth.login.title'), exact: true }),
  ).toBeVisible();
  await submitLogin(otherPage, user.email, TEST_PASSWORD);
  await expect(greeting(otherPage, user, 'pl')).toBeVisible();
  await expect(
    otherPage.getByRole('button', { name: t('pl', 'portal.userMenu.open') }),
  ).toBeVisible();
  await other.close();
});
