import { AuditAction } from '@portal/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { APP_CONFIG } from '../src/config/config.module.js';
import { type AppConfig } from '../src/config/env.js';
import { ensureSuperAdmin } from '../src/core/users/super-admin.seed.js';
import {
  createTestApp,
  createUser,
  resetState,
  signIn,
  signInAsSuperAdmin,
  type TestApp,
  tokenFromMail,
  V1,
} from './support/app.js';
import { OrgFixtures } from './support/org-fixtures.js';

/** EID as login name and confirmed e-mail changes (plan.md Phase 6a). */
describe('EID and e-mail change (e2e)', () => {
  let t: TestApp;
  let fx: OrgFixtures;
  let config: AppConfig;

  beforeAll(async () => {
    t = await createTestApp();
    config = t.app.get<AppConfig>(APP_CONFIG);
  });
  afterAll(async () => {
    await t.app.close();
  });
  beforeEach(async () => {
    await resetState(t);
    await signInAsSuperAdmin(t);
    fx = new OrgFixtures(t);
  });

  /** Waits for the latest captured mail of a template to an address. */
  async function mailOf(template: string, to: string) {
    await expect
      .poll(() => t.mail.sent.find((m) => m.template === template && m.to === to))
      .toBeTruthy();
    return t.mail.sent.filter((m) => m.template === template && m.to === to).at(-1)!;
  }

  describe('EID', () => {
    it('is required, 5-10 characters, normalized to upper case and unique', async () => {
      const org = await fx.organization();
      const base = { firstName: 'A', lastName: 'B', organizationId: org.id };
      const missing = await t
        .http()
        .post(`${V1}/users`)
        .send({ ...base, email: 'a@example.test' })
        .expect(400);
      expect(missing.body.code).toBe('VALIDATION_FAILED');
      for (const eid of ['ABCD', 'ABCDEFGHIJK', 'AB CD1', 'ÄBCDE']) {
        await t
          .http()
          .post(`${V1}/users`)
          .send({ ...base, email: 'a@example.test', eid })
          .expect(400);
      }
      const created = await t
        .http()
        .post(`${V1}/users`)
        .send({ ...base, email: 'a@example.test', eid: ' ab-123 ' })
        .expect(201);
      expect(created.body.eid).toBe('AB-123');

      const taken = await t
        .http()
        .post(`${V1}/users`)
        .send({ ...base, email: 'b@example.test', eid: 'Ab-123' })
        .expect(409);
      expect(taken.body).toMatchObject({ code: 'USER_EID_TAKEN', details: { eid: 'AB-123' } });

      // Also when the owner is deleted: one login name always means one person.
      const other = await createUser(t, { eid: 'GONE1' });
      await t.prisma.user.update({ where: { id: other.id }, data: { deletedAt: new Date() } });
      await t.http().patch(`${V1}/users/${created.body.id}`).send({ eid: 'gone1' }).expect(409);
    });

    it('accounts without an EID must get one with the next save; the list flags them', async () => {
      const legacy = await createUser(t, { eid: null });
      const required = await t
        .http()
        .patch(`${V1}/users/${legacy.id}`)
        .send({ firstName: 'Renamed' })
        .expect(422);
      expect(required.body.code).toBe('USER_EID_REQUIRED');

      const flagged = await t.http().get(`${V1}/users?missingEid=true`).expect(200);
      expect(flagged.body.items.map((u: { id: string }) => u.id)).toEqual([legacy.id]);

      const saved = await t
        .http()
        .patch(`${V1}/users/${legacy.id}`)
        .send({ firstName: 'Renamed', eid: 'legacy1' })
        .expect(200);
      expect(saved.body).toMatchObject({ eid: 'LEGACY1', firstName: 'Renamed' });
      expect((await t.http().get(`${V1}/users?missingEid=true`)).body.items).toEqual([]);
      const found = await t.http().get(`${V1}/users?search=legac`).expect(200);
      expect(found.body.items.map((u: { id: string }) => u.id)).toEqual([legacy.id]);
    });
  });

  it('the Super Admin seed gives an existing account without an EID the seed EID', async () => {
    const legacy = await createUser(t, { eid: null, globalRole: 'SUPER_ADMIN' });
    const seed = { email: legacy.email, password: 'x'.repeat(16), eid: 'root-1' };
    expect(await ensureSuperAdmin(t.prisma, seed)).toBe('eid-added');
    const row = await t.prisma.user.findUniqueOrThrow({ where: { id: legacy.id } });
    expect(row.eid).toBe('ROOT-1');
    // Running again changes nothing.
    expect(await ensureSuperAdmin(t.prisma, seed)).toBe('exists');
  });

  describe('login by EID or e-mail', () => {
    it('accepts the EID in any case and the e-mail address', async () => {
      const user = await createUser(t, { eid: 'LOGIN1' });
      const byEid = await t
        .anon()
        .post(`${V1}/auth/login`)
        .send({ login: ' login1 ', password: user.password })
        .expect(200);
      expect(byEid.body).toMatchObject({ id: user.id, eid: 'LOGIN1' });
      await signIn(t, user.email, user.password);
    });

    it('unknown EIDs answer like a wrong password', async () => {
      const user = await createUser(t, { eid: 'KNOWN1' });
      const wrong = await t
        .anon()
        .post(`${V1}/auth/login`)
        .send({ login: 'KNOWN1', password: 'wrong-password' })
        .expect(401);
      const unknown = await t
        .anon()
        .post(`${V1}/auth/login`)
        .send({ login: 'NOBODY1', password: user.password })
        .expect(401);
      expect(unknown.body).toEqual(wrong.body);
      const entry = await t.prisma.auditLog.findFirstOrThrow({
        where: { action: AuditAction.AUTH_LOGIN_FAILED, entityId: null },
      });
      expect(entry.after).toMatchObject({ reason: 'UNKNOWN_LOGIN', login: 'NOBODY1' });
    });

    it('failures by EID and by e-mail count towards the same lock', async () => {
      const limit = config.rateLimit.loginPerAccount;
      const user = await createUser(t, { eid: 'LOCKME' });
      for (let i = 0; i < limit; i += 1) {
        await t
          .anon()
          .post(`${V1}/auth/login`)
          .send({ login: i % 2 === 0 ? 'lockme' : user.email, password: `wrong-${i}` })
          .expect(401);
      }
      const locked = await t
        .anon()
        .post(`${V1}/auth/login`)
        .send({ login: user.email, password: user.password });
      expect(locked.body.code).toBe('AUTH_ACCOUNT_LOCKED');
    });
  });

  describe('e-mail change', () => {
    it('own change: needs the password, confirms via the new address, ends all sessions', async () => {
      const org = await fx.organization({ defaultLocale: 'pl' });
      const user = await createUser(t, { organizationId: org.id });
      const device = await signIn(t, user.email, user.password);
      const other = await signIn(t, user.email, user.password);

      const wrong = await device
        .post(`${V1}/me/email-change`)
        .send({ newEmail: 'new@example.test', currentPassword: 'not-my-password' })
        .expect(400);
      expect(wrong.body.code).toBe('AUTH_CURRENT_PASSWORD_INVALID');

      const requested = await device
        .post(`${V1}/me/email-change`)
        .send({ newEmail: ' New@Example.test ', currentPassword: user.password })
        .expect(202);
      expect(requested.body).toMatchObject({
        pendingEmail: 'new@example.test',
        expiresAt: expect.any(String),
      });
      const mail = await mailOf('emailChange', 'new@example.test');
      expect(mail.locale).toBe('pl');
      expect(mail.text).toContain('/confirm-email#token=');
      // Nothing changes before the link is opened.
      await device.get(`${V1}/me`).expect(200);
      expect((await device.get(`${V1}/me`)).body.email).toBe(user.email);

      await t
        .anon()
        .post(`${V1}/auth/confirm-email-change`)
        .send({ token: tokenFromMail(mail) })
        .expect(204);
      const row = await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(row.email).toBe('new@example.test');
      await device.get(`${V1}/me`).expect(401);
      await other.get(`${V1}/me`).expect(401);
      await signIn(t, 'new@example.test', user.password);

      const notice = await mailOf('emailChanged', user.email);
      expect(notice.text).toContain('new@example.test');
      const actions = (
        await t.prisma.auditLog.findMany({
          where: { entityId: user.id, action: { startsWith: 'user.email' } },
          orderBy: { createdAt: 'asc' },
        })
      ).map((e) => e.action);
      expect(actions).toEqual([
        AuditAction.USER_EMAIL_CHANGE_REQUESTED,
        AuditAction.USER_EMAIL_CHANGED,
      ]);

      // Single use.
      const again = await t
        .anon()
        .post(`${V1}/auth/confirm-email-change`)
        .send({ token: tokenFromMail(mail) })
        .expect(400);
      expect(again.body.code).toBe('AUTH_LINK_INVALID');
    });

    it('refuses the current address and addresses of other accounts', async () => {
      const user = await createUser(t);
      const taken = await createUser(t);
      const agent = await signIn(t, user.email, user.password);
      const same = await agent
        .post(`${V1}/me/email-change`)
        .send({ newEmail: user.email.toUpperCase(), currentPassword: user.password })
        .expect(422);
      expect(same.body.code).toBe('USER_EMAIL_UNCHANGED');
      const conflict = await agent
        .post(`${V1}/me/email-change`)
        .send({ newEmail: taken.email, currentPassword: user.password })
        .expect(409);
      expect(conflict.body.code).toBe('USER_EMAIL_TAKEN');
      expect(t.mail.sent.filter((m) => m.template === 'emailChange')).toEqual([]);
    });

    it('administrator change; a newer request voids the older link; taken at confirm', async () => {
      const org = await fx.organization();
      const user = await createUser(t, { organizationId: org.id });
      await t
        .http()
        .post(`${V1}/users/${user.id}/email-change`)
        .send({ newEmail: 'first@example.test' })
        .expect(202);
      const first = await mailOf('emailChange', 'first@example.test');
      await t
        .http()
        .post(`${V1}/users/${user.id}/email-change`)
        .send({ newEmail: 'second@example.test' })
        .expect(202);
      const second = await mailOf('emailChange', 'second@example.test');

      const stale = await t
        .anon()
        .post(`${V1}/auth/confirm-email-change`)
        .send({ token: tokenFromMail(first) })
        .expect(400);
      expect(stale.body.code).toBe('AUTH_LINK_INVALID');

      // Someone else took the address in the meantime.
      await createUser(t, { email: 'second@example.test' });
      const taken = await t
        .anon()
        .post(`${V1}/auth/confirm-email-change`)
        .send({ token: tokenFromMail(second) })
        .expect(409);
      expect(taken.body.code).toBe('USER_EMAIL_TAKEN');
      const row = await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(row.email).toBe(user.email);
    });

    it('unknown tokens are invalid', async () => {
      const res = await t
        .anon()
        .post(`${V1}/auth/confirm-email-change`)
        .send({ token: 'a'.repeat(43) })
        .expect(400);
      expect(res.body.code).toBe('AUTH_LINK_INVALID');
    });

    it('a mail outage answers 503 and changes nothing', async () => {
      const user = await createUser(t);
      t.mail.failing = true;
      const res = await t
        .http()
        .post(`${V1}/users/${user.id}/email-change`)
        .send({ newEmail: 'later@example.test' })
        .expect(503);
      expect(res.body.code).toBe('SERVICE_UNAVAILABLE');
      const row = await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(row.email).toBe(user.email);
    });
  });
});
