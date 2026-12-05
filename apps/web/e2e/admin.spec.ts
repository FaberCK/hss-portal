import { expect, type Locator, type Page, test } from '@playwright/test';
import { db, TEST_EMAIL_DOMAIN, TEST_PASSWORD, testCode, testEid } from './support/db';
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

/** The catalog department dialog: fills name and code and creates it. */
async function addCatalogDepartment(page: Page, name: string, code: string): Promise<void> {
  await page.getByRole('button', { name: t('en', 'admin.units.add.DEPARTMENT') }).click();
  await fillUnitDialog(page, name, code);
  await expect(page.getByRole('cell', { name: code, exact: true })).toBeVisible();
}

/**
 * Phase 6 and 6a acceptance (plan.md section 13): a Super Admin creates a structure and
 * the organization's department catalog, and creates an Admin with a scope; the Admin
 * signs in with their EID, assigns catalog departments to their property, creates a user
 * with an EID, adds them to all departments of the property with one click and grants
 * access to `demo`; the user sees the module tile.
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
    second: `Second ${run}`,
  };

  // --- Super Admin builds a structure and the department catalog ------------------------
  await signIn(page, superAdmin);
  await page.getByRole('link', { name: t('en', 'portal.nav.admin') }).click();
  await expect(page).toHaveURL('/admin/structure');
  await expect(page.getByRole('heading', { name: t('en', 'admin.structure.title') })).toBeVisible();
  const org = await organizationName(page);

  const addIn = (level: 'DIVISION' | 'PROPERTY', parent: string) =>
    page.getByRole('button', { name: t('en', `admin.units.addIn.${level}`, { parent }) });
  await addIn('DIVISION', org).click();
  await fillUnitDialog(page, names.division, testCode('D'));
  await addIn('PROPERTY', names.division).click();
  await fillUnitDialog(page, names.property, testCode('P'));
  await addIn('PROPERTY', names.division).click();
  await fillUnitDialog(page, names.otherProperty, testCode('P'));

  await page.getByRole('link', { name: t('en', 'admin.nav.departments') }).click();
  await expect(page).toHaveURL('/admin/departments');
  const code = testCode('DEP');
  await addCatalogDepartment(page, names.department, code);
  await addCatalogDepartment(page, names.second, testCode('DEP'));

  // A duplicate code is refused with a translated message.
  await page.getByRole('button', { name: t('en', 'admin.units.add.DEPARTMENT') }).click();
  const duplicate = page.getByRole('dialog');
  await duplicate.getByLabel(t('en', 'admin.units.fields.name'), { exact: true }).fill('Twin');
  await duplicate.getByLabel(t('en', 'admin.units.fields.code'), { exact: true }).fill(code);
  await duplicate.getByRole('button', { name: t('en', 'admin.common.actions.create') }).click();
  await expect(duplicate.getByRole('alert')).toHaveText(t('en', 'errors.codes.ORG_CODE_TAKEN'));
  await duplicate.getByRole('button', { name: t('en', 'admin.common.actions.cancel') }).click();

  // --- Super Admin creates an Admin and gives them the property -------------------------
  const adminEmail = `admin-${run.toLowerCase()}@${TEST_EMAIL_DOMAIN}`;
  const adminEid = testEid();
  await page.getByRole('link', { name: t('en', 'admin.nav.users') }).click();
  await page.getByRole('link', { name: t('en', 'admin.users.add') }).click();
  await page.getByLabel(t('en', 'admin.users.form.email'), { exact: true }).fill(adminEmail);
  await page.getByLabel(t('en', 'admin.users.form.eid'), { exact: true }).fill(adminEid);
  await page.getByLabel(t('en', 'admin.users.form.firstName'), { exact: true }).fill('Alex');
  await page.getByLabel(t('en', 'admin.users.form.lastName'), { exact: true }).fill('Admin');
  await page
    .getByLabel(t('en', 'admin.users.form.role'), { exact: true })
    .selectOption({ label: t('en', 'portal.roles.ADMIN') });
  await page.getByRole('button', { name: t('en', 'admin.users.form.create') }).click();
  await expect(page).toHaveURL(/\/admin\/users\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Alex Admin' })).toBeVisible();

  const scopes = section(page, t('en', 'admin.users.scopes.title'));
  await scopes.getByLabel(`${names.division} › ${names.property}`, { exact: true }).check();
  await scopes.getByRole('button', { name: t('en', 'admin.common.actions.save') }).click();
  await expect(scopes.getByText(t('en', 'admin.common.saved'))).toBeVisible();
  await signOut(page);
  await acceptInvitationFromMail(request, adminEmail);

  // --- The Admin signs in with the EID and sees only their scope --------------------------
  await page.goto('/login');
  await submitLogin(page, adminEid.toLowerCase(), TEST_PASSWORD);
  await expect(page).toHaveURL('/');
  await page.goto('/admin/structure');
  await expect(page.getByText(names.property, { exact: true })).toBeVisible();
  await expect(page.getByText(names.otherProperty, { exact: true })).toHaveCount(0);
  await expect(addIn('PROPERTY', names.division)).toHaveCount(0);

  // The Admin assigns catalog departments to their property.
  await page
    .getByRole('button', {
      name: t('en', 'admin.departments.assign.open', { name: names.property }),
    })
    .click();
  const assign = page.getByRole('dialog');
  await assign.getByLabel(t('en', 'admin.departments.assign.filter'), { exact: true }).fill(run);
  await assign.getByLabel(new RegExp(`^${names.department} `)).check();
  await assign.getByLabel(new RegExp(`^${names.second} `)).check();
  await assign.getByRole('button', { name: t('en', 'admin.common.actions.save') }).click();
  await expect(assign).toBeHidden();
  await expect(page.getByText(names.department, { exact: true })).toBeVisible();
  await expect(page.getByText(names.second, { exact: true })).toBeVisible();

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

  // The catalog is read-only for Admins.
  await page.getByRole('link', { name: t('en', 'admin.nav.departments') }).click();
  await expect(page.getByRole('cell', { name: code, exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: t('en', 'admin.units.add.DEPARTMENT') }),
  ).toHaveCount(0);

  // --- The Admin creates a user, adds all departments and grants demo access -------------
  const userEmail = `member-${run.toLowerCase()}@${TEST_EMAIL_DOMAIN}`;
  const userEid = testEid();
  await page.getByRole('link', { name: t('en', 'admin.nav.users') }).click();
  await page.getByRole('link', { name: t('en', 'admin.users.add') }).click();
  await expect(page.getByLabel(t('en', 'admin.users.form.role'), { exact: true })).toHaveCount(0);
  await page.getByLabel(t('en', 'admin.users.form.email'), { exact: true }).fill(userEmail);
  await page.getByLabel(t('en', 'admin.users.form.eid'), { exact: true }).fill(userEid);
  await page.getByLabel(t('en', 'admin.users.form.firstName'), { exact: true }).fill('Uma');
  await page.getByLabel(t('en', 'admin.users.form.lastName'), { exact: true }).fill('User');
  await page
    .getByLabel(t('en', 'admin.users.form.department'), { exact: true })
    .selectOption({ label: `${names.division} › ${renamed} › ${names.department}` });
  await page.getByRole('button', { name: t('en', 'admin.users.form.create') }).click();
  await expect(page.getByRole('heading', { name: 'Uma User' })).toBeVisible();

  const memberships = section(page, t('en', 'admin.users.memberships.title'));
  await memberships
    .getByLabel(t('en', 'admin.users.memberships.addAllLabel'), { exact: true })
    .selectOption({ label: `${names.division} › ${renamed}` });
  // The "add all" button names the count (an ICU plural, which `t` does not format).
  await memberships
    .getByRole('group', { name: t('en', 'admin.users.memberships.addLabel') })
    .getByRole('button')
    .filter({ hasText: /\b1\b/ })
    .click();
  await expect(
    memberships.getByRole('cell', {
      name: `${names.division} › ${renamed} › ${names.second}`,
      exact: true,
    }),
  ).toBeVisible();
  await memberships.getByRole('button', { name: t('en', 'admin.common.actions.save') }).click();
  await expect(memberships.getByText(t('en', 'admin.common.saved'))).toBeVisible();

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

  // The Admin's user list holds only users of their property; EIDs are searchable.
  await page.getByRole('link', { name: t('en', 'admin.users.detail.back') }).click();
  const rows = page.getByRole('row');
  await expect(rows.filter({ hasText: userEmail })).toHaveCount(1);
  await expect(rows.filter({ hasText: userEid })).toHaveCount(1);
  await expect(rows).toHaveCount(2); // header + the user
  await signOut(page);

  // --- The user signs in with the EID and sees the demo tile ------------------------------
  await acceptInvitationFromMail(request, userEmail);
  const userContext = await browser.newContext({ locale: 'en-US' });
  const userPage = await userContext.newPage();
  await userPage.goto('/login');
  await submitLogin(userPage, userEid, TEST_PASSWORD);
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
    page
      .getByRole('cell', { name: t('en', 'admin.audit.actions.user.memberships_replaced') })
      .first(),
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
    ['departments', 'admin.departments.title'],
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
