import { AuditAction } from '@portal/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

const NEW_PASSWORD = 'Another-Long-Passphrase-9';

/** Password reset, invitations, user administration and `/me` (plan.md Phase 2). */
describe('Accounts (e2e)', () => {
  let t: TestApp;
  let fx: OrgFixtures;
  let admin: { id: string };

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.app.close();
  });
  beforeEach(async () => {
    await resetState(t);
    admin = await signInAsSuperAdmin(t);
    fx = new OrgFixtures(t);
  });

  /** Waits for the next captured mail of a template and returns it. */
  async function mailOf(template: string, to: string) {
    await expect
      .poll(() => t.mail.sent.find((m) => m.template === template && m.to === to))
      .toBeTruthy();
    return t.mail.sent.filter((m) => m.template === template && m.to === to).at(-1)!;
  }

  describe('password reset', () => {
    it('answers 202 for unknown e-mails without sending anything', async () => {
      await t
        .anon()
        .post(`${V1}/auth/forgot-password`)
        .send({ email: 'nobody@example.test' })
        .expect(202);
      expect(t.mail.sent).toEqual([]);
    });

    it('mails a link in the organization language, single use, signs out everywhere', async () => {
      const org = await fx.organization({ defaultLocale: 'pl' });
      const user = await createUser(t, { organizationId: org.id });
      const device = await signIn(t, user.email, user.password);

      await t.anon().post(`${V1}/auth/forgot-password`).send({ email: user.email }).expect(202);
      const mail = await mailOf('passwordReset', user.email);
      expect(mail.locale).toBe('pl');
      expect(mail.subject).toContain('Resetowanie hasła');
      expect(mail.html).toContain('lang="pl"');
      const token = tokenFromMail(mail);

      await t
        .anon()
        .post(`${V1}/auth/reset-password`)
        .send({ token, password: NEW_PASSWORD })
        .expect(204);
      await device.get(`${V1}/me`).expect(401);
      await signIn(t, user.email, NEW_PASSWORD);

      const reuse = await t
        .anon()
        .post(`${V1}/auth/reset-password`)
        .send({ token, password: 'Yet-Another-Passphrase-3' });
      expect(reuse.body.code).toBe('AUTH_LINK_INVALID');
      expect(
        await t.prisma.auditLog.count({
          where: { action: AuditAction.AUTH_PASSWORD_RESET_COMPLETED, entityId: user.id },
        }),
      ).toBe(1);
    });

    it("the user's own language wins over the organization's", async () => {
      const org = await fx.organization({ defaultLocale: 'pl' });
      const user = await createUser(t, { organizationId: org.id, locale: 'en' });
      await t.anon().post(`${V1}/auth/forgot-password`).send({ email: user.email }).expect(202);
      expect((await mailOf('passwordReset', user.email)).locale).toBe('en');
    });

    it('a reset unlocks a locked account', async () => {
      const user = await createUser(t);
      await t.prisma.user.update({
        where: { id: user.id },
        data: { status: 'LOCKED', lockedUntil: new Date(Date.now() + 600_000) },
      });
      await t.anon().post(`${V1}/auth/forgot-password`).send({ email: user.email }).expect(202);
      const token = tokenFromMail(await mailOf('passwordReset', user.email));
      await t
        .anon()
        .post(`${V1}/auth/reset-password`)
        .send({ token, password: NEW_PASSWORD })
        .expect(204);
      await signIn(t, user.email, NEW_PASSWORD);
    });

    it('expired or superseded links are rejected', async () => {
      const user = await createUser(t);
      await t.anon().post(`${V1}/auth/forgot-password`).send({ email: user.email }).expect(202);
      const first = tokenFromMail(await mailOf('passwordReset', user.email));
      await t.anon().post(`${V1}/auth/forgot-password`).send({ email: user.email }).expect(202);
      await expect.poll(() => t.mail.sent.length).toBe(2);
      const second = tokenFromMail(t.mail.sent[1]!);

      const old = await t
        .anon()
        .post(`${V1}/auth/reset-password`)
        .send({ token: first, password: NEW_PASSWORD });
      expect(old.body.code).toBe('AUTH_LINK_INVALID');

      await t.prisma.passwordResetToken.updateMany({
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const expired = await t
        .anon()
        .post(`${V1}/auth/reset-password`)
        .send({ token: second, password: NEW_PASSWORD });
      expect(expired.body.code).toBe('AUTH_LINK_INVALID');
    });

    it('caps reset mails per address', async () => {
      const user = await createUser(t);
      for (let i = 0; i < 5; i += 1) {
        await t.anon().post(`${V1}/auth/forgot-password`).send({ email: user.email }).expect(202);
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(t.mail.sent.filter((m) => m.template === 'passwordReset')).toHaveLength(3);
    });
  });

  describe('invitations', () => {
    it('creating a user invites them in the organization language; accepting activates', async () => {
      const org = await fx.organization({ defaultLocale: 'pl' });
      const res = await t
        .http()
        .post(`${V1}/users`)
        .send({
          eid: 'NEW001',
          email: 'New.Person@Example.test',
          firstName: 'Anna',
          lastName: 'Nowak',
          organizationId: org.id,
        })
        .expect(201);
      expect(res.body).toMatchObject({ email: 'new.person@example.test', status: 'INVITED' });

      const mail = await mailOf('invitation', 'new.person@example.test');
      expect(mail.locale).toBe('pl');
      expect(mail.text).toContain('Dzień dobry Anna');
      const token = tokenFromMail(mail);

      await t
        .anon()
        .post(`${V1}/auth/accept-invitation`)
        .send({ token, password: NEW_PASSWORD })
        .expect(204);
      const agent = await signIn(t, 'new.person@example.test', NEW_PASSWORD);
      const me = await agent.get(`${V1}/me`).expect(200);
      expect(me.body).toMatchObject({ email: 'new.person@example.test', effectiveLocale: 'pl' });
      const row = await t.prisma.user.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row.status).toBe('ACTIVE');

      const again = await t
        .anon()
        .post(`${V1}/auth/accept-invitation`)
        .send({ token, password: NEW_PASSWORD });
      expect(again.body.code).toBe('AUTH_LINK_INVALID');
    });

    it('an explicit user locale overrides the organization default', async () => {
      const org = await fx.organization({ defaultLocale: 'pl' });
      await t
        .http()
        .post(`${V1}/users`)
        .send({
          eid: 'NEW002',
          email: 'english@example.test',
          firstName: 'Ed',
          lastName: 'Smith',
          organizationId: org.id,
          locale: 'en',
        })
        .expect(201);
      const mail = await mailOf('invitation', 'english@example.test');
      expect(mail.locale).toBe('en');
      expect(mail.text).toContain('Hello Ed');
    });

    it('re-sending invalidates the previous link', async () => {
      const org = await fx.organization();
      const res = await t
        .http()
        .post(`${V1}/users`)
        .send({
          eid: 'NEW003',
          email: 'x@example.test',
          firstName: 'X',
          lastName: 'Y',
          organizationId: org.id,
        })
        .expect(201);
      const first = tokenFromMail(await mailOf('invitation', 'x@example.test'));
      await t.http().post(`${V1}/users/${res.body.id}/invite`).expect(202);
      await expect.poll(() => t.mail.sent.length).toBe(2);
      const second = tokenFromMail(t.mail.sent[1]!);

      const old = await t
        .anon()
        .post(`${V1}/auth/accept-invitation`)
        .send({ token: first, password: NEW_PASSWORD });
      expect(old.body.code).toBe('AUTH_LINK_INVALID');
      await t
        .anon()
        .post(`${V1}/auth/accept-invitation`)
        .send({ token: second, password: NEW_PASSWORD })
        .expect(204);
    });

    it('a mail outage keeps the account and reports its id', async () => {
      const org = await fx.organization();
      t.mail.failing = true;
      const res = await t
        .http()
        .post(`${V1}/users`)
        .send({
          eid: 'NEW004',
          email: 'z@example.test',
          firstName: 'Z',
          lastName: 'Z',
          organizationId: org.id,
        })
        .expect(503);
      expect(res.body.code).toBe('SERVICE_UNAVAILABLE');
      const row = await t.prisma.user.findUniqueOrThrow({ where: { email: 'z@example.test' } });
      expect(res.body.details.userId).toBe(row.id);
    });

    it('mail content escapes user-controlled names', async () => {
      const org = await fx.organization();
      await t
        .http()
        .post(`${V1}/users`)
        .send({
          eid: 'NEW005',
          email: 'html@example.test',
          firstName: '<b>Eve</b>',
          lastName: 'X',
          organizationId: org.id,
        })
        .expect(201);
      const mail = await mailOf('invitation', 'html@example.test');
      expect(mail.html).not.toContain('<b>Eve</b>');
      expect(mail.html).toContain('&lt;b&gt;Eve&lt;/b&gt;');
    });
  });

  describe('user administration', () => {
    it('regular users cannot manage users (Admins: see access-matrix.e2e-spec.ts)', async () => {
      const org = await fx.organization();
      const user = await createUser(t, { globalRole: 'USER', organizationId: org.id });
      const agent = await signIn(t, user.email, user.password);
      const res = await agent.get(`${V1}/users`).expect(403);
      expect(res.body.code).toBe('FORBIDDEN');
      await agent
        .post(`${V1}/users`)
        .send({
          eid: 'NEW006',
          email: 'q@example.test',
          firstName: 'Q',
          lastName: 'Q',
          organizationId: org.id,
        })
        .expect(403);
    });

    it('validates e-mail uniqueness and organization requirement', async () => {
      const org = await fx.organization();
      const existing = await createUser(t);
      const taken = await t
        .http()
        .post(`${V1}/users`)
        .send({
          eid: 'NEW007',
          email: existing.email,
          firstName: 'A',
          lastName: 'B',
          organizationId: org.id,
        })
        .expect(409);
      expect(taken.body.code).toBe('USER_EMAIL_TAKEN');
      const noOrg = await t
        .http()
        .post(`${V1}/users`)
        .send({ eid: 'NEW008', email: 'free@example.test', firstName: 'A', lastName: 'B' })
        .expect(400);
      expect(noOrg.body.code).toBe('VALIDATION_FAILED');
    });

    it('forbids self-modification', async () => {
      const selfDisable = await t.http().post(`${V1}/users/${admin.id}/disable`).expect(403);
      expect(selfDisable.body.code).toBe('USER_SELF_MODIFICATION');
      const selfDemote = await t
        .http()
        .patch(`${V1}/users/${admin.id}`)
        .send({ globalRole: 'USER' })
        .expect(403);
      expect(selfDemote.body.code).toBe('USER_SELF_MODIFICATION');
    });

    it('refuses to remove the last active Super Admin', async () => {
      const org = await fx.organization();
      const other = await createUser(t, { globalRole: 'SUPER_ADMIN', organizationId: org.id });
      // The signed-in admin is LOCKED (its session still works), so `other` is the only
      // ACTIVE Super Admin: demoting or disabling it must fail.
      await t.prisma.user.update({ where: { id: admin.id }, data: { status: 'LOCKED' } });
      const demote = await t
        .http()
        .patch(`${V1}/users/${other.id}`)
        .send({ globalRole: 'USER' })
        .expect(409);
      expect(demote.body.code).toBe('USER_LAST_SUPER_ADMIN');
      const disable = await t.http().post(`${V1}/users/${other.id}/disable`).expect(409);
      expect(disable.body.code).toBe('USER_LAST_SUPER_ADMIN');

      await t.prisma.user.update({ where: { id: admin.id }, data: { status: 'ACTIVE' } });
      await t.http().patch(`${V1}/users/${other.id}`).send({ globalRole: 'USER' }).expect(200);
    });

    it('a user without an organization can only be a Super Admin', async () => {
      const orgless = await createUser(t, { globalRole: 'SUPER_ADMIN' });
      const res = await t
        .http()
        .patch(`${V1}/users/${orgless.id}`)
        .send({ globalRole: 'USER' })
        .expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });

    it('disable signs the user out and blocks sign-in; enable restores access', async () => {
      const org = await fx.organization();
      const user = await createUser(t, { organizationId: org.id });
      const agent = await signIn(t, user.email, user.password);
      const disabled = await t.http().post(`${V1}/users/${user.id}/disable`).expect(200);
      expect(disabled.body.status).toBe('DISABLED');
      await agent.get(`${V1}/me`).expect(401);
      const again = await t.http().post(`${V1}/users/${user.id}/disable`).expect(409);
      expect(again.body.code).toBe('USER_INVALID_STATUS');

      const enabled = await t.http().post(`${V1}/users/${user.id}/enable`).expect(200);
      expect(enabled.body.status).toBe('ACTIVE');
      await signIn(t, user.email, user.password);
      expect(
        await t.prisma.auditLog.count({
          where: {
            entityId: user.id,
            action: { in: [AuditAction.USER_DISABLED, AuditAction.USER_ENABLED] },
          },
        }),
      ).toBe(2);
    });

    it('enable unlocks a locked account immediately', async () => {
      const user = await createUser(t);
      for (let i = 0; i < 5; i += 1) {
        await t.anon().post(`${V1}/auth/login`).send({ login: user.email, password: 'nope-x' });
      }
      await t.http().post(`${V1}/users/${user.id}/enable`).expect(200);
      await signIn(t, user.email, user.password);
    });

    it('lists users without secrets and sends reset links on request', async () => {
      const user = await createUser(t);
      for (const sort of ['lastName', 'email', 'createdAt', 'lastLoginAt']) {
        await t.http().get(`${V1}/users?sort=${sort}&order=desc`).expect(200);
      }
      const list = await t.http().get(`${V1}/users?sort=email`).expect(200);
      expect(list.body.total).toBe(2);
      expect(JSON.stringify(list.body)).not.toMatch(/passwordHash|password_hash/);
      await t.http().post(`${V1}/users/${user.id}/reset-password`).expect(202);
      await mailOf('passwordReset', user.email);
    });
  });

  describe('/me', () => {
    it('updates own language and time zone; effective values fall back', async () => {
      const org = await fx.organization({ defaultLocale: 'pl', defaultTimezone: 'Europe/Warsaw' });
      const user = await createUser(t, { organizationId: org.id });
      const agent = await signIn(t, user.email, user.password);
      const before = await agent.get(`${V1}/me`).expect(200);
      expect(before.body).toMatchObject({
        locale: null,
        effectiveLocale: 'pl',
        effectiveTimezone: 'Europe/Warsaw',
      });
      const after = await agent
        .patch(`${V1}/me`)
        .send({ locale: 'en', timezone: 'America/New_York' })
        .expect(200);
      expect(after.body).toMatchObject({
        locale: 'en',
        effectiveLocale: 'en',
        effectiveTimezone: 'America/New_York',
      });
      await agent.patch(`${V1}/me`).send({ timezone: 'Mars/Olympus' }).expect(400);
      // Fields outside the profile schema are dropped, never applied.
      await agent.patch(`${V1}/me`).send({ globalRole: 'SUPER_ADMIN' }).expect(200);
      const row = await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(row.globalRole).toBe('USER');
    });

    it('lists sessions and revokes another one', async () => {
      const user = await createUser(t);
      const phone = await signIn(t, user.email, user.password);
      const laptop = await signIn(t, user.email, user.password);
      const list = await laptop.get(`${V1}/me/sessions`).expect(200);
      expect(list.body.items).toHaveLength(2);
      const other = list.body.items.find((s: { current: boolean }) => !s.current);
      expect(list.body.items.filter((s: { current: boolean }) => s.current)).toHaveLength(1);

      await laptop.delete(`${V1}/me/sessions/${other.id}`).expect(204);
      await phone.get(`${V1}/me`).expect(401);
      await laptop.get(`${V1}/me`).expect(200);
    });

    it("cannot revoke someone else's session", async () => {
      const user = await createUser(t);
      const victim = await createUser(t);
      const victimAgent = await signIn(t, victim.email, victim.password);
      const victimSessions = await victimAgent.get(`${V1}/me/sessions`).expect(200);
      const agent = await signIn(t, user.email, user.password);
      await agent.delete(`${V1}/me/sessions/${victimSessions.body.items[0].id}`).expect(404);
      await victimAgent.get(`${V1}/me`).expect(200);
    });
  });
});
