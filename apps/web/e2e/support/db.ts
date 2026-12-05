import { createHash, randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { type TestLocale } from './messages';

/** Domain of every account the browser tests create (cleaned up by the teardown). */
export const TEST_EMAIL_DOMAIN = 'e2e.test';

/** Password the tests set for their accounts (meets the password policy). */
export const TEST_PASSWORD = 'Amber-Lantern-Orbit-4821';

let pool: pg.Pool | undefined;

/** Lazily opened connection pool to the dev database (`DATABASE_URL`). */
export function db(): pg.Pool {
  pool ??= new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 2,
    allowExitOnIdle: true,
  });
  return pool;
}

/** An account created for one test. */
export interface TestUser {
  id: string;
  email: string;
  /** Login EID (`T` + 9 hex digits, unique per run). */
  eid: string;
  firstName: string;
  /** Raw invitation token (as it would appear in the invitation e-mail). */
  invitationToken: string;
}

/**
 * Creates an invited user with a pending invitation directly in the database, the same
 * rows `POST /users` writes. Going through the database keeps the tests independent of
 * a Super Admin password and of native modules (argon2) inside the Playwright image;
 * the password is then set through the real invitation flow.
 * @param options Profile language of the user (`null` = none).
 */
export async function createInvitedUser(
  options: { locale?: TestLocale | null; globalRole?: 'USER' | 'SUPER_ADMIN' } = {},
): Promise<TestUser> {
  const id = randomUUID();
  const email = `user-${id}@${TEST_EMAIL_DOMAIN}`;
  const eid = testEid();
  const firstName = 'Ada';
  const invitationToken = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(invitationToken).digest('hex');
  await db().query(
    `INSERT INTO users (id, email, eid, first_name, last_name, locale, global_role, updated_at)
     VALUES ($1, $2, $3, $4, 'Tester', $5, $6, now())`,
    [id, email, eid, firstName, options.locale ?? null, options.globalRole ?? 'USER'],
  );
  await db().query(
    `INSERT INTO invitations (id, user_id, email, token_hash, locale, expires_at)
     VALUES ($1, $2, $3, $4, $5, now() + interval '1 day')`,
    [randomUUID(), id, email, tokenHash, options.locale ?? 'en'],
  );
  return { id, email, eid, firstName, invitationToken };
}

/**
 * Reads a user's saved profile language.
 * @param userId User id.
 */
export async function savedLocale(userId: string): Promise<string | null> {
  const result = await db().query<{ locale: string | null }>(
    'SELECT locale FROM users WHERE id = $1',
    [userId],
  );
  return result.rows[0]?.locale ?? null;
}

/**
 * Soft-deletes every test account (like the portal does) and signs out its sessions,
 * so test runs do not leave usable accounts in the dev database.
 */
export async function removeTestUsers(): Promise<void> {
  const pattern = `%@${TEST_EMAIL_DOMAIN}`;
  await db().query(
    `UPDATE sessions SET revoked_at = now()
     WHERE revoked_at IS NULL AND user_id IN (SELECT id FROM users WHERE email LIKE $1)`,
    [pattern],
  );
  await db().query(
    `UPDATE users SET deleted_at = now(), status = 'DISABLED'
     WHERE deleted_at IS NULL AND email LIKE $1`,
    [pattern],
  );
  // Structure created through the admin UI by the tests (codes start with E2E).
  await db().query(
    `UPDATE property_departments SET deleted_at = now()
     WHERE deleted_at IS NULL
       AND (property_id IN (SELECT id FROM properties WHERE code LIKE 'E2E%')
         OR department_id IN (SELECT id FROM departments WHERE code LIKE 'E2E%'))`,
  );
  for (const table of ['departments', 'properties', 'hubs', 'divisions']) {
    await db().query(
      `UPDATE ${table} SET deleted_at = now() WHERE deleted_at IS NULL AND code LIKE 'E2E%'`,
    );
  }
  await pool?.end();
  pool = undefined;
}

/**
 * A unique EID for a test account (`T` + 9 hex digits). Accounts of the tests are
 * soft-deleted, and EIDs of deleted accounts stay taken, so every run needs new ones.
 */
export function testEid(): string {
  return `T${randomBytes(5).toString('hex').toUpperCase().slice(0, 9)}`;
}

/** A unique unit code for this run (`E2E...`, removed by the teardown). */
export function testCode(prefix: string): string {
  return `E2E${prefix}${randomBytes(4).toString('hex').toUpperCase()}`;
}
