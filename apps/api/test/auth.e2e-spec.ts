import { AuditAction } from '@portal/shared';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { APP_CONFIG } from '../src/config/config.module.js';
import { type AppConfig } from '../src/config/env.js';
import {
  createTestApp,
  createUser,
  resetState,
  setCookies,
  signIn,
  TEST_PASSWORD,
  type TestApp,
  V1,
} from './support/app.js';

/** Sign-in, sessions and their attack cases (plan.md Phase 2 acceptance). */
describe('Auth (e2e)', () => {
  let t: TestApp;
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
  });

  /** Reads the raw refresh cookie value from a login/refresh response. */
  function refreshCookieOf(res: { headers: Record<string, unknown> }): string {
    const cookie = setCookies(res).find((c) => c.startsWith('refresh_token='));
    if (!cookie) throw new Error('no refresh cookie');
    return cookie.split(';')[0]!.slice('refresh_token='.length);
  }

  describe('login', () => {
    it('sets HttpOnly cookies, returns the profile and records the audit entry', async () => {
      const user = await createUser(t);
      const res = await t
        .anon()
        .post(`${V1}/auth/login`)
        .send({
          email: `  ${user.email.toUpperCase()} `,
          password: user.password,
        });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: user.id, email: user.email, globalRole: 'USER' });
      expect(JSON.stringify(res.body)).not.toMatch(/token|hash/i);

      const cookies = setCookies(res);
      const access = cookies.find((c) => c.startsWith('access_token='));
      const refresh = cookies.find((c) => c.startsWith('refresh_token='));
      expect(access).toMatch(/HttpOnly/i);
      expect(access).toMatch(/SameSite=Lax/i);
      expect(access).toMatch(/Path=\//);
      expect(refresh).toMatch(/HttpOnly/i);
      expect(refresh).toMatch(/Path=\/api\/v1\/auth/);
      // Non-secret marker for the web app's request proxy: path `/`, refresh lifetime.
      const hint = cookies.find((c) => c.startsWith('has_session='));
      expect(hint).toMatch(/^has_session=1;/);
      expect(hint).toMatch(/Path=\/;/);
      expect(hint).toMatch(/Expires=/);

      const entry = await t.prisma.auditLog.findFirst({
        where: { action: AuditAction.AUTH_LOGIN_SUCCEEDED, entityId: user.id },
      });
      expect(entry?.actorUserId).toBe(user.id);
      const row = await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(row.lastLoginAt).toBeInstanceOf(Date);
    });

    it('wrong password and unknown e-mail get the identical answer', async () => {
      const user = await createUser(t);
      const wrong = await t
        .anon()
        .post(`${V1}/auth/login`)
        .send({ email: user.email, password: 'not-the-password' });
      const unknown = await t
        .anon()
        .post(`${V1}/auth/login`)
        .send({ email: 'nobody@example.test', password: 'not-the-password' });
      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.body).toEqual(unknown.body);
      expect(wrong.body.code).toBe('AUTH_INVALID_CREDENTIALS');
      expect(setCookies(wrong)).toEqual([]);

      const failures = await t.prisma.auditLog.findMany({
        where: { action: AuditAction.AUTH_LOGIN_FAILED },
      });
      expect(failures.map((f) => (f.after as { reason: string }).reason).sort()).toEqual([
        'UNKNOWN_EMAIL',
        'WRONG_PASSWORD',
      ]);
    });

    it('invited users without a password cannot sign in', async () => {
      const user = await createUser(t, { status: 'INVITED', password: null });
      const res = await t
        .anon()
        .post(`${V1}/auth/login`)
        .send({ email: user.email, password: TEST_PASSWORD });
      expect(res.body.code).toBe('AUTH_INVALID_CREDENTIALS');
    });

    it('disabled accounts are revealed only to someone who knows the password', async () => {
      const user = await createUser(t, { status: 'DISABLED' });
      const guess = await t
        .anon()
        .post(`${V1}/auth/login`)
        .send({ email: user.email, password: 'a-wrong-guess' });
      expect(guess.body.code).toBe('AUTH_INVALID_CREDENTIALS');
      const right = await t
        .anon()
        .post(`${V1}/auth/login`)
        .send({ email: user.email, password: user.password });
      expect(right.status).toBe(403);
      expect(right.body.code).toBe('AUTH_ACCOUNT_DISABLED');
    });

    it('rejects state-changing requests without the CSRF header', async () => {
      const user = await createUser(t);
      const res = await t.app
        .getHttpAdapter()
        .getInstance()
        .inject({
          method: 'POST',
          url: `${V1}/auth/login`,
          payload: { email: user.email, password: user.password },
        });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ code: 'CSRF_HEADER_MISSING' });
    });
  });

  describe('brute force', () => {
    it('locks the account after N failures, even for the right password, and mails the owner', async () => {
      const limit = config.rateLimit.loginPerAccount;
      const user = await createUser(t, { locale: 'pl' });
      for (let i = 0; i < limit; i += 1) {
        await t
          .anon()
          .post(`${V1}/auth/login`)
          .send({ email: user.email, password: `wrong-${i}` })
          .expect(401);
      }
      const locked = await t
        .anon()
        .post(`${V1}/auth/login`)
        .send({ email: user.email, password: user.password });
      expect(locked.status).toBe(423);
      expect(locked.body.code).toBe('AUTH_ACCOUNT_LOCKED');
      expect(locked.body.details.retryAfterSeconds).toBeGreaterThan(0);
      expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);

      const row = await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(row.status).toBe('LOCKED');
      expect(row.failedLoginCount).toBe(limit);
      await expect
        .poll(() => t.mail.sent.find((m) => m.template === 'accountLocked'))
        .toMatchObject({ to: user.email, locale: 'pl' });
      expect(
        await t.prisma.auditLog.count({ where: { action: AuditAction.AUTH_ACCOUNT_LOCKED } }),
      ).toBe(1);
    });

    it('unknown e-mails lock the same way (no enumeration through lockout)', async () => {
      const limit = config.rateLimit.loginPerAccount;
      for (let i = 0; i < limit; i += 1) {
        await t
          .anon()
          .post(`${V1}/auth/login`)
          .send({ email: 'ghost@example.test', password: `wrong-${i}` })
          .expect(401);
      }
      const res = await t
        .anon()
        .post(`${V1}/auth/login`)
        .send({ email: 'ghost@example.test', password: 'wrong' });
      expect(res.body.code).toBe('AUTH_ACCOUNT_LOCKED');
    });

    it('a lock does not end existing sessions of the owner', async () => {
      const user = await createUser(t);
      const owner = await signIn(t, user.email, user.password);
      for (let i = 0; i < config.rateLimit.loginPerAccount; i += 1) {
        await t.anon().post(`${V1}/auth/login`).send({ email: user.email, password: 'x-wrong' });
      }
      await owner.get(`${V1}/me`).expect(200);
    });

    it('limits sign-in attempts per IP', async () => {
      const limit = config.rateLimit.loginPerIp;
      for (let i = 0; i < limit; i += 1) {
        await t
          .anon()
          .post(`${V1}/auth/login`)
          .send({ email: `spray${i}@example.test`, password: 'wrong' })
          .expect(401);
      }
      const res = await t
        .anon()
        .post(`${V1}/auth/login`)
        .send({ email: 'spray-last@example.test', password: 'wrong' });
      expect(res.status).toBe(429);
      expect(res.body.code).toBe('RATE_LIMITED');
    });
  });

  describe('access tokens', () => {
    it('protected routes need a session', async () => {
      const res = await t.anon().get(`${V1}/me`).expect(401);
      expect(res.body.code).toBe('AUTH_REQUIRED');
    });

    it('an expired access token answers AUTH_TOKEN_EXPIRED', async () => {
      const user = await createUser(t);
      const agent = await signIn(t, user.email, user.password);
      const session = await t.prisma.session.findFirstOrThrow({ where: { userId: user.id } });
      const expired = await new SignJWT({ sid: session.familyId })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(user.id)
        .setIssuer('portal-api')
        .setAudience('portal')
        .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
        .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
        .sign(new TextEncoder().encode(config.auth.accessSecret));
      const res = await t
        .anon()
        .get(`${V1}/me`)
        .set('Cookie', `access_token=${expired}`)
        .expect(401);
      expect(res.body.code).toBe('AUTH_TOKEN_EXPIRED');
      await agent.get(`${V1}/me`).expect(200);
    });

    it('tokens signed with another key or for another algorithm are rejected', async () => {
      const user = await createUser(t);
      const forged = await new SignJWT({ sid: '00000000-0000-4000-8000-000000000000' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(user.id)
        .setIssuer('portal-api')
        .setAudience('portal')
        .setExpirationTime('5m')
        .sign(new TextEncoder().encode('x'.repeat(48)));
      const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(
        JSON.stringify({ sub: user.id, sid: 'x', exp: 9_999_999_999 }),
      ).toString('base64url')}.`;
      for (const token of [forged, unsigned, 'garbage']) {
        const res = await t.anon().get(`${V1}/me`).set('Cookie', `access_token=${token}`);
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('AUTH_REQUIRED');
      }
    });

    it('disabling a user ends access immediately, not at token expiry', async () => {
      const user = await createUser(t);
      const agent = await signIn(t, user.email, user.password);
      await t.prisma.user.update({ where: { id: user.id }, data: { status: 'DISABLED' } });
      await agent.get(`${V1}/me`).expect(401);
    });
  });

  describe('refresh', () => {
    it('rotates the refresh token and keeps the session working', async () => {
      const user = await createUser(t);
      const agent = t.anon();
      const login = await agent
        .post(`${V1}/auth/login`)
        .send({ email: user.email, password: user.password });
      const first = refreshCookieOf(login);
      const refreshed = await agent.post(`${V1}/auth/refresh`).expect(204);
      const second = refreshCookieOf(refreshed);
      expect(second).not.toBe(first);
      await agent.get(`${V1}/me`).expect(200);

      const rows = await t.prisma.session.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'asc' },
      });
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({ revokeReason: 'ROTATED' });
      expect(rows[1]).toMatchObject({ revokedAt: null, rotatedFromId: rows[0]!.id });
      expect(rows[0]!.familyId).toBe(rows[1]!.familyId);
    });

    it('reusing a rotated token revokes the whole session family', async () => {
      const user = await createUser(t);
      const victim = t.anon();
      const login = await victim
        .post(`${V1}/auth/login`)
        .send({ email: user.email, password: user.password });
      const stolen = refreshCookieOf(login);
      await victim.post(`${V1}/auth/refresh`).expect(204);

      // The attacker replays the stolen (already rotated) token.
      const replay = await t
        .anon()
        .post(`${V1}/auth/refresh`)
        .set('Cookie', `refresh_token=${stolen}`);
      expect(replay.status).toBe(401);
      expect(replay.body.code).toBe('AUTH_REFRESH_REUSED');

      // The legitimate client is signed out too: both its access and refresh tokens die.
      await victim.get(`${V1}/me`).expect(401);
      const again = await victim.post(`${V1}/auth/refresh`);
      expect(again.body.code).toBe('AUTH_REFRESH_INVALID');
      expect(
        await t.prisma.auditLog.count({
          where: { action: AuditAction.AUTH_REFRESH_REUSE_DETECTED, entityId: user.id },
        }),
      ).toBe(1);
    });

    it('two concurrent refreshes with the same token cannot both succeed', async () => {
      const user = await createUser(t);
      const login = await t
        .anon()
        .post(`${V1}/auth/login`)
        .send({ email: user.email, password: user.password });
      const token = refreshCookieOf(login);
      const results = await Promise.all(
        [1, 2].map(() =>
          t.anon().post(`${V1}/auth/refresh`).set('Cookie', `refresh_token=${token}`),
        ),
      );
      expect(results.filter((r) => r.status === 204).length).toBeLessThanOrEqual(1);
    });

    it('expired or unknown refresh tokens are rejected and cookies cleared', async () => {
      const user = await createUser(t);
      const agent = await signIn(t, user.email, user.password);
      await t.prisma.session.updateMany({
        where: { userId: user.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const res = await agent.post(`${V1}/auth/refresh`).expect(401);
      expect(res.body.code).toBe('AUTH_REFRESH_INVALID');
      expect(setCookies(res).join(';')).toMatch(/refresh_token=;/);
      expect(setCookies(res).join(';')).toMatch(/has_session=;/);

      const unknown = await t
        .anon()
        .post(`${V1}/auth/refresh`)
        .set('Cookie', 'refresh_token=unknown-token-value');
      expect(unknown.body.code).toBe('AUTH_REFRESH_INVALID');
    });
  });

  describe('logout', () => {
    it('logout revokes this session only', async () => {
      const user = await createUser(t);
      const phone = await signIn(t, user.email, user.password);
      const laptop = await signIn(t, user.email, user.password);
      await laptop.post(`${V1}/auth/logout`).expect(204);
      await laptop.get(`${V1}/me`).expect(401);
      await phone.get(`${V1}/me`).expect(200);
    });

    it('logout-all revokes every session', async () => {
      const user = await createUser(t);
      const phone = await signIn(t, user.email, user.password);
      const laptop = await signIn(t, user.email, user.password);
      await laptop.post(`${V1}/auth/logout-all`).expect(204);
      await laptop.get(`${V1}/me`).expect(401);
      await phone.get(`${V1}/me`).expect(401);
    });

    it('logout without cookies still succeeds', async () => {
      await t.anon().post(`${V1}/auth/logout`).expect(204);
    });
  });

  describe('password change', () => {
    it('a seeded account must change its password before anything else', async () => {
      const user = await createUser(t, { globalRole: 'SUPER_ADMIN', mustChangePassword: true });
      const agent = await signIn(t, user.email, user.password);
      const blocked = await agent.get(`${V1}/organizations`).expect(403);
      expect(blocked.body.code).toBe('AUTH_PASSWORD_CHANGE_REQUIRED');
      const me = await agent.get(`${V1}/me`).expect(200);
      expect(me.body.mustChangePassword).toBe(true);

      await agent
        .post(`${V1}/auth/change-password`)
        .send({ currentPassword: user.password, newPassword: 'A-Brand-New-Passphrase-7' })
        .expect(204);
      await agent.get(`${V1}/organizations`).expect(200);
    });

    it('enforces the policy with reasons', async () => {
      const user = await createUser(t, { email: 'margaret@example.test' });
      const agent = await signIn(t, user.email, user.password);
      const cases: Array<[string, string]> = [
        ['qwerty123456', 'TOO_COMMON'],
        ['Margaret-Has-A-Garden', 'CONTAINS_EMAIL'],
        [user.password, 'SAME_AS_CURRENT'],
      ];
      for (const [newPassword, reason] of cases) {
        const res = await agent
          .post(`${V1}/auth/change-password`)
          .send({ currentPassword: user.password, newPassword })
          .expect(422);
        expect(res.body.code).toBe('AUTH_PASSWORD_TOO_WEAK');
        expect(res.body.details.reasons).toContain(reason);
      }
      const short = await agent
        .post(`${V1}/auth/change-password`)
        .send({ currentPassword: user.password, newPassword: 'short' })
        .expect(400);
      expect(short.body.code).toBe('VALIDATION_FAILED');
    });

    it('requires the current password', async () => {
      const user = await createUser(t);
      const agent = await signIn(t, user.email, user.password);
      const res = await agent
        .post(`${V1}/auth/change-password`)
        .send({ currentPassword: 'not-current-pass', newPassword: 'A-Brand-New-Passphrase-7' })
        .expect(400);
      expect(res.body.code).toBe('AUTH_CURRENT_PASSWORD_INVALID');
    });

    it('signs out other devices, keeps this one, and notifies by mail', async () => {
      const user = await createUser(t);
      const other = await signIn(t, user.email, user.password);
      const current = await signIn(t, user.email, user.password);
      await current
        .post(`${V1}/auth/change-password`)
        .send({ currentPassword: user.password, newPassword: 'A-Brand-New-Passphrase-7' })
        .expect(204);
      await current.get(`${V1}/me`).expect(200);
      await other.get(`${V1}/me`).expect(401);
      await signIn(t, user.email, 'A-Brand-New-Passphrase-7');
      await expect
        .poll(() => t.mail.sent.find((m) => m.template === 'passwordChanged'))
        .toMatchObject({ to: user.email });
    });
  });
});
