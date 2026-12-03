import { expect, type Locator, type Page, test } from '@playwright/test';
import { db, TEST_EMAIL_DOMAIN, TEST_PASSWORD, testCode } from './support/db';
import {
  acceptInvitationFromMail,
  createActiveUser,
  formError,
  signIn,
  submitLogin,
} from './support/flows';
import { t, type TestLocale } from './support/messages';

/** The card (`<section>`) of a page section, found by its heading. */
function section(page: Page, heading: string): Locator {
  return page.locator('section').filter({ has: page.getByRole('heading', { name: heading }) });
}

/** Fills and submits the unit dialog. */
async function fillUnitDialog(page: Page, name: string, code: string): Promise<void> {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(t('en', 'admin.units.fields.name'), { exact: true }).fill(name);
  await dialog.getByLabel(t('en', 'admin.units.fields.code'), { exact: true }).fill(code);
  await dialog.getByRole('button', { name: t('en', 'admin.common.actions.create') }).click();
  await expect(dialog).toBeHidden();
}

/** Signs out through the user menu. */
async function signOut(page: Page, locale: TestLocale = 'en'): Promise<void> {
  await page.getByRole('button', { name: t(locale, 'portal.userMenu.open') }).click();
  await page.getByRole('menuitem', { name: t(locale, 'portal.userMenu.signOut') }).click();
  await expect(page).toHaveURL(/\/login\?reason=signedOut$/);
}

/** Ensures the structure has an organization and returns its name. */
async function organizationName(page: Page): Promise<string> {
  const create = page.getByRole('button', { name: t('en', 'admin.units.add.ORGANIZATION') });
  const firstOrg = page
    .getByRole('list', { name: t('en', 'admin.structure.tree') })
    .locator('span.font-medium')
    .first();
  await expect(create.or(firstOrg)).toBeVisible();
  if (await create.isVisible()) {
    await create.click();
    await fillUnitDialog(page, 'E2E Organization', testCode('ORG'));
  }
  return (await firstOrg.textContent()) ?? '';
}

/**
 * Phase 6 acceptance (plan.md section 13): a Super Admin creates a structure, creates an
 * Admin with a scope; the Admin signs in, sees and edits only their scope and grants a
 * user access to `demo`; the user sees the module tile.
 */
test('Super Admin → Admin with a scope → user with demo access', async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(300_000);
  const superAdmin = await createActiveUser(request, { globalRole: 'SUPER_ADMIN' });
  const run = testCode('');
  const names = {
    division: `Division ${run}`,
    property: `Property ${run}`,
    otherProperty: `Other ${run}`,
    department: `Department ${run}`,
  };

  // --- Super Admin builds a structure -------------------------------------------------
  await signIn(page, superAdmin);
  await page.getByRole('link', { name: t('en', 'portal.nav.admin') }).click();
  await expect(page).toHaveURL('/admin/structure');
  await expect(page.getByRole('heading', { name: t('en', 'admin.structure.title') })).toBeVisible();
  const org = await organizationName(page);

  const addIn = (level: 'DIVISION' | 'PROPERTY' | 'DEPARTMENT', parent: string) =>
    page.getByRole('button', { name: t('en', `admin.units.addIn.${level}`, { parent }) });
  await addIn('DIVISION', org).click();
  await fillUnitDialog(page, names.division, testCode('D'));
  await addIn('PROPERTY', names.division).click();
  await fillUnitDialog(page, names.property, testCode('P'));
  await addIn('PROPERTY', names.division).click();
  await fillUnitDialog(page, names.otherProperty, testCode('P'));
  await addIn('DEPARTMENT', names.property).click();
  await fillUnitDialog(page, names.department, testCode('DEP'));
  await expect(page.getByText(names.department, { exact: true })).toBeVisible();

  // A duplicate code is refused with a translated message.
  await addIn('DEPARTMENT', names.property).click();
  const duplicate = page.getByRole('dialog');
  await duplicate.getByLabel(t('en', 'admin.units.fields.name'), { exact: true }).fill('Twin');
  const code = testCode('DUP');
  await duplicate.getByLabel(t('en', 'admin.units.fields.code'), { exact: true }).fill(code);
  await duplicate.getByRole('button', { name: t('en', 'admin.common.actions.create') }).click();
  await expect(duplicate).toBeHidden();
  await addIn('DEPARTMENT', names.property).click();
  await duplicate.getByLabel(t('en', 'admin.units.fields.name'), { exact: true }).fill('Twin 2');
  await duplicate.getByLabel(t('en', 'admin.units.fields.code'), { exact: true }).fill(code);
  await duplicate.getByRole('button', { name: t('en', 'admin.common.actions.create') }).click();
  await expect(duplicate.getByRole('alert')).toHaveText(t('en', 'errors.codes.ORG_CODE_TAKEN'));
  await duplicate.getByRole('button', { name: t('en', 'admin.common.actions.cancel') }).click();

  // --- Super Admin creates an Admin and gives them the property -------------------------
  const adminEmail = `admin-${run.toLowerCase()}@${TEST_EMAIL_DOMAIN}`;
  const departmentLabel = `${names.division} › ${names.property} › ${names.department}`;
  await page.getByRole('link', { name: t('en', 'admin.nav.users') }).click();
  await page.getByRole('link', { name: t('en', 'admin.users.add') }).click();
  await page.getByLabel(t('en', 'admin.users.form.email'), { exact: true }).fill(adminEmail);
  await page.getByLabel(t('en', 'admin.users.form.firstName'), { exact: true }).fill('Alex');
  await page.getByLabel(t('en', 'admin.users.form.lastName'), { exact: true }).fill('Admin');
  await page
    .getByLabel(t('en', 'admin.users.form.role'), { exact: true })
    .selectOption({ label: t('en', 'portal.roles.ADMIN') });
  await page
    .getByLabel(t('en', 'admin.users.form.department'), { exact: true })
    .selectOption({ label: departmentLabel });
  await page.getByRole('button', { name: t('en', 'admin.users.form.create') }).click();
  await expect(page).toHaveURL(/\/admin\/users\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Alex Admin' })).toBeVisible();

  const scopes = section(page, t('en', 'admin.users.scopes.title'));
  await scopes.getByLabel(`${names.division} › ${names.property}`, { exact: true }).check();
  await scopes.getByRole('button', { name: t('en', 'admin.common.actions.save') }).click();
  await expect(scopes.getByText(t('en', 'admin.common.saved'))).toBeVisible();
  await signOut(page);
  await acceptInvitationFromMail(request, adminEmail);

  // --- The Admin sees and edits only their scope -----------------------------------------
  await page.goto('/login');
  await submitLogin(page, adminEmail, TEST_PASSWORD);
  await expect(page).toHaveURL('/');
  await page.goto('/admin/structure');
  await expect(page.getByText(names.property, { exact: true })).toBeVisible();
  await expect(page.getByText(names.otherProperty, { exact: true })).toHaveCount(0);
  // No structure actions beyond the property's data and its departments.
  await expect(addIn('PROPERTY', names.division)).toHaveCount(0);
  await expect(addIn('DEPARTMENT', names.property)).toBeVisible();

  const renamed = `${names.property} (renamed)`;
  await page
    .getByRole('button', {
      name: t('en', 'admin.common.actions.editNamed', { name: names.property }),
    })
    .click();
  const edit = page.getByRole('dialog');
  await expect(edit.getByLabel(t('en', 'admin.units.fields.code'), { exact: true })).toBeDisabled();
  await edit.getByLabel(t('en', 'admin.units.fields.name'), { exact: true }).fill(renamed);
  await edit.getByRole('button', { name: t('en', 'admin.common.actions.save') }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByText(renamed, { exact: true })).toBeVisible();

  // --- The Admin creates a user and grants demo access ------------------------------------
  const userEmail = `member-${run.toLowerCase()}@${TEST_EMAIL_DOMAIN}`;
  await page.getByRole('link', { name: t('en', 'admin.nav.users') }).click();
  await page.getByRole('link', { name: t('en', 'admin.users.add') }).click();
  await expect(page.getByLabel(t('en', 'admin.users.form.role'), { exact: true })).toHaveCount(0);
  await page.getByLabel(t('en', 'admin.users.form.email'), { exact: true }).fill(userEmail);
  await page.getByLabel(t('en', 'admin.users.form.firstName'), { exact: true }).fill('Uma');
  await page.getByLabel(t('en', 'admin.users.form.lastName'), { exact: true }).fill('User');
  await page
    .getByLabel(t('en', 'admin.users.form.department'), { exact: true })
    .selectOption({ label: `${names.division} › ${renamed} › ${names.department}` });
  await page.getByRole('button', { name: t('en', 'admin.users.form.create') }).click();
  await expect(page.getByRole('heading', { name: 'Uma User' })).toBeVisible();

  const grants = section(page, t('en', 'admin.users.grants.title'));
  await grants
    .getByLabel(t('en', 'admin.users.grants.module'), { exact: true })
    .selectOption({ label: t('en', 'subsystems.demo.name') });
  await grants
    .getByLabel(t('en', 'admin.users.grants.level'), { exact: true })
    .selectOption({ label: t('en', 'common.scopeTypes.PROPERTY') });
  await grants
    .getByLabel(t('en', 'admin.users.grants.unit'), { exact: true })
    .selectOption({ label: `${names.division} › ${renamed}` });
  await grants.getByRole('button', { name: t('en', 'admin.users.grants.add') }).click();
  await expect(
    grants.getByRole('cell', { name: t('en', 'subsystems.demo.name'), exact: true }),
  ).toBeVisible();
  await expect(formError(page)).toHaveCount(0);

  // The Admin's user list holds only users of their property.
  await page.getByRole('link', { name: t('en', 'admin.users.detail.back') }).click();
  const rows = page.getByRole('row');
  await expect(rows.filter({ hasText: userEmail })).toHaveCount(1);
  await expect(rows.filter({ hasText: adminEmail })).toHaveCount(1);
  await expect(rows).toHaveCount(3); // header + the two
  await signOut(page);

  // --- The user sees the demo tile --------------------------------------------------------
  await acceptInvitationFromMail(request, userEmail);
  const userContext = await browser.newContext({ locale: 'en-US' });
  const userPage = await userContext.newPage();
  await userPage.goto('/login');
  await submitLogin(userPage, userEmail, TEST_PASSWORD);
  const tile = userPage.getByRole('link', {
    name: t('en', 'portal.dashboard.open', { name: t('en', 'subsystems.demo.name') }),
  });
  await expect(tile).toBeVisible();
  await tile.click();
  await expect(userPage).toHaveURL('/s/demo');
  await expect(userPage.getByRole('link', { name: t('en', 'portal.nav.admin') })).toHaveCount(0);
  await userContext.close();

  // --- The audit log shows who did what ---------------------------------------------------
  await signIn(page, superAdmin);
  const { rows: created } = await db().query<{ id: string }>(
    'SELECT id FROM users WHERE email = $1',
    [userEmail],
  );
  await page.goto(`/admin/users/${created[0]!.id}`);
  await page.getByRole('link', { name: t('en', 'admin.users.detail.history') }).click();
  await expect(page).toHaveURL(/\/admin\/audit\?entityType=USER&entityId=/);
  await expect(
    page.getByRole('cell', { name: t('en', 'admin.audit.actions.user.subsystem_grants_replaced') }),
  ).toBeVisible();
  await expect(
    page.getByRole('cell', { name: t('en', 'admin.audit.actions.user.created') }),
  ).toBeVisible();
});

test('a plain user has no administration', async ({ page, request }) => {
  const user = await createActiveUser(request);
  await signIn(page, user);
  await expect(page.getByRole('link', { name: t('en', 'portal.nav.admin') })).toHaveCount(0);
  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: t('en', 'admin.noAccess.title') })).toBeVisible();
});

test('every admin screen is translated into Polish', async ({ page, request }) => {
  const superAdmin = await createActiveUser(request, { globalRole: 'SUPER_ADMIN', locale: 'pl' });
  await signIn(page, superAdmin);
  await page.getByRole('link', { name: t('pl', 'portal.nav.admin') }).click();
  const screens = [
    ['structure', 'admin.structure.title'],
    ['hubs', 'admin.hubs.title'],
    ['users', 'admin.users.title'],
    ['subsystems', 'admin.subsystems.title'],
    ['audit', 'admin.audit.title'],
  ] as const;
  for (const [key, title] of screens) {
    await page
      .getByRole('navigation', { name: t('pl', 'admin.nav.label') })
      .getByRole('link', { name: t('pl', `admin.nav.${key}`) })
      .click();
    await expect(page).toHaveURL(`/admin/${key}`);
    await expect(page.getByRole('heading', { level: 1, name: t('pl', title) })).toBeVisible();
    // Nothing of the English catalog leaks into the page.
    await expect(page.getByText(t('en', title), { exact: true })).toHaveCount(0);
  }
  await page.goto('/admin/users/new');
  await expect(page.getByLabel(t('pl', 'admin.users.form.email'), { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: t('pl', 'admin.users.form.create') }),
  ).toBeVisible();
});
