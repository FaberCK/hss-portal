import { hash } from '@node-rs/argon2';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { type GlobalRole } from '@portal/shared';
import request from 'supertest';
import { expect } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import {
  MAIL_TRANSPORT,
  type MailTransport,
  type OutgoingMail,
} from '../../src/core/mail/mail.service.js';
import { type UserStatus } from '../../src/generated/prisma/client.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { RedisService } from '../../src/redis/redis.module.js';

/** Supertest agent: keeps cookies between requests, like a browser. */
export type Agent = ReturnType<typeof request.agent>;

/** Base path of version 1 of the API. */
export const V1 = '/api/v1';

/** Password of users created by {@link createUser} unless given. */
export const TEST_PASSWORD = 'Stable-Test-Passphrase-42';

/** Collects mail instead of sending it. */
class CapturingMailTransport implements MailTransport {
  readonly sent: OutgoingMail[] = [];
  /** When set, delivery fails (to test mail outages). */
  failing = false;

  send(mail: OutgoingMail): Promise<void> {
    if (this.failing) return Promise.reject(new Error('SMTP down (test)'));
    this.sent.push(mail);
    return Promise.resolve();
  }
}

/** A booted application plus helpers shared by the e2e suites. */
export interface TestApp {
  app: NestFastifyApplication;
  prisma: PrismaService;
  redis: RedisService;
  /** Mail "sent" by the app since the last reset. */
  mail: CapturingMailTransport;
  /** A fresh anonymous agent (no cookies) that sends the CSRF header. */
  anon: () => Agent;
  /**
   * The agent most tests use. Anonymous after {@link resetState}; signed in as a Super
   * Admin after {@link signInAsSuperAdmin}.
   */
  http: () => Agent;
}

/** Boots the full AppModule with the production URL layout (`configureApp`). */
export async function createTestApp(): Promise<TestApp> {
  const mail = new CapturingMailTransport();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MAIL_TRANSPORT)
    .useValue(mail)
    .compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    bodyParser: false,
  });
  await configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const anon = (): Agent =>
    request.agent(app.getHttpServer()).set('X-Requested-With', 'XMLHttpRequest');
  return {
    app,
    prisma: app.get(PrismaService),
    redis: app.get(RedisService),
    mail,
    anon,
    http: anon,
  };
}

/**
 * Empties every table (except the synchronized subsystem catalog) and the test Redis
 * database, forgets captured mail, signs out.
 */
export async function resetState(t: TestApp): Promise<void> {
  await t.prisma.$executeRawUnsafe(
    `TRUNCATE TABLE user_subsystem_grants, admin_scopes, user_department_memberships, hub_properties, hubs,
       property_departments, departments, properties, divisions, audit_logs, sessions, password_reset_tokens,
       email_change_tokens, invitations, users, organizations CASCADE`,
  );
  // Subsystem definitions are synchronized from the code when the app starts and kept;
  // only the status that tests may switch is reset.
  await t.prisma.$executeRawUnsafe(
    `UPDATE subsystems SET status = 'ACTIVE' WHERE status <> 'ACTIVE'`,
  );
  await t.redis.flushdb();
  t.mail.sent.length = 0;
  t.mail.failing = false;
  t.http = t.anon;
}

/** Options of {@link createUser}. */
export interface TestUserOptions {
  email?: string;
  /** Login EID; generated unless given (`null` = an account from before Phase 6a). */
  eid?: string | null;
  password?: string | null;
  globalRole?: GlobalRole;
  status?: UserStatus;
  organizationId?: string | null;
  locale?: string | null;
  firstName?: string;
  mustChangePassword?: boolean;
}

let userSeq = 0;

/**
 * Inserts a user directly (bypassing the API) and returns its id, e-mail, EID and
 * password.
 */
export async function createUser(
  t: TestApp,
  options: TestUserOptions = {},
): Promise<{ id: string; email: string; eid: string | null; password: string }> {
  userSeq += 1;
  const email = options.email ?? `user${userSeq}@example.test`;
  const eid = options.eid === undefined ? `E${String(userSeq).padStart(5, '0')}` : options.eid;
  const password = options.password === undefined ? TEST_PASSWORD : options.password;
  const user = await t.prisma.user.create({
    data: {
      email,
      eid,
      passwordHash: password === null ? null : await hash(password),
      firstName: options.firstName ?? 'Test',
      lastName: `User${userSeq}`,
      globalRole: options.globalRole ?? 'USER',
      status: options.status ?? 'ACTIVE',
      organizationId: options.organizationId ?? null,
      locale: options.locale ?? null,
      mustChangePassword: options.mustChangePassword ?? false,
    },
  });
  return { id: user.id, email, eid, password: password ?? '' };
}

/**
 * Signs in through the API and returns an agent holding the session cookies.
 * @param login E-mail address or EID.
 */
export async function signIn(t: TestApp, login: string, password: string): Promise<Agent> {
  const agent = t.anon();
  const res = await agent.post(`${V1}/auth/login`).send({ login, password });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return agent;
}

/** Creates a Super Admin, signs in, and makes `t.http()` use that session. */
export async function signInAsSuperAdmin(t: TestApp): Promise<{ id: string; agent: Agent }> {
  const admin = await createUser(t, { globalRole: 'SUPER_ADMIN' });
  const agent = await signIn(t, admin.email, admin.password);
  t.http = () => agent;
  return { id: admin.id, agent };
}

/** Raw `Set-Cookie` headers of a response. */
export function setCookies(res: { headers: Record<string, unknown> }): string[] {
  const header = res.headers['set-cookie'];
  if (Array.isArray(header)) return header as string[];
  return typeof header === 'string' ? [header] : [];
}

/** Extracts the token from a link in a captured mail (`#token=...`). */
export function tokenFromMail(mail: OutgoingMail): string {
  const match = /#token=([A-Za-z0-9_-]+)/.exec(mail.text);
  if (!match?.[1]) throw new Error(`No token link in ${mail.template} mail`);
  return match[1];
}
