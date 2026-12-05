import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testDatabaseUrl } from './support/test-database.js';

const MIGRATIONS = path.resolve(import.meta.dirname, '../prisma/migrations');
const PHASE_6A = '20261205120000_department_catalog_eid_email_change';

/** Ids of the rows created with the old (per-property department) model. */
const ids = {
  orgA: randomUUID(),
  orgB: randomUUID(),
  division: randomUUID(),
  divisionB: randomUUID(),
  p1: randomUUID(),
  p2: randomUUID(),
  pB: randomUUID(),
  kitchenP1: randomUUID(),
  kitchenP2: randomUUID(),
  barP1: randomUUID(),
  spaP2: randomUUID(),
  kitchenB: randomUUID(),
  user: randomUUID(),
  subsystem: randomUUID(),
  role: randomUUID(),
  grant: randomUUID(),
};

/** Shape of an assignment row after the migration. */
interface AssignmentRow {
  id: string;
  property_id: string;
  organization_id: string;
  department_id: string;
  deleted_at: Date | null;
}

/** Shape of a catalog row after the migration. */
interface CatalogRow {
  id: string;
  organization_id: string;
  code: string;
  name: string;
  status: string;
  deleted_at: Date | null;
}

/**
 * The Phase 6a migration on data from the old model (plan.md Phase 6a acceptance).
 *
 * Runs in a scratch database of its own: applies every migration before 6a, inserts
 * per-property departments with memberships, a DEPARTMENT grant and audit history, then
 * applies the 6a migration and checks that everything still points at the same
 * "department at a property" and that the result matches `schema.prisma` exactly.
 */
describe('Phase 6a migration (e2e)', () => {
  const url = new URL(testDatabaseUrl());
  url.pathname = `${url.pathname}_migration`;
  const name = decodeURIComponent(url.pathname.slice(1));
  const maintenance = new URL(url);
  maintenance.pathname = '/postgres';
  maintenance.search = '';
  let db: pg.Client;

  /** Runs a statement in the maintenance database (CREATE/DROP DATABASE). */
  async function maintain(sql: string): Promise<void> {
    const client = new pg.Client({ connectionString: maintenance.toString() });
    await client.connect();
    try {
      await client.query(sql);
    } finally {
      await client.end();
    }
  }

  /** Applies one migration directory's SQL. */
  async function migrate(directory: string): Promise<void> {
    await db.query(readFileSync(path.join(MIGRATIONS, directory, 'migration.sql'), 'utf8'));
  }

  beforeAll(async () => {
    // The name comes from our own config; identifiers cannot be bound as parameters.
    const quoted = `"${name.replaceAll('"', '""')}"`;
    await maintain(`DROP DATABASE IF EXISTS ${quoted} WITH (FORCE)`);
    await maintain(`CREATE DATABASE ${quoted}`);
    db = new pg.Client({ connectionString: url.toString() });
    await db.connect();

    const directories = readdirSync(MIGRATIONS, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(directories).toContain(PHASE_6A);
    for (const directory of directories.filter((d) => d < PHASE_6A)) await migrate(directory);

    // --- Data in the old model ----------------------------------------------------------
    await db.query(
      `INSERT INTO organizations (id, name, code, default_locale, default_timezone, updated_at)
       VALUES ($1, 'Org A', 'A', 'en', 'UTC', now()), ($2, 'Org B', 'B', 'en', 'UTC', now())`,
      [ids.orgA, ids.orgB],
    );
    await db.query(
      `INSERT INTO divisions (id, organization_id, name, code, updated_at)
       VALUES ($1, $2, 'North', 'N', now()), ($3, $4, 'South', 'S', now())`,
      [ids.division, ids.orgA, ids.divisionB, ids.orgB],
    );
    await db.query(
      `INSERT INTO properties (id, division_id, organization_id, name, code, updated_at)
       VALUES ($1, $4, $5, 'Hotel 1', 'P1', now()),
              ($2, $4, $5, 'Hotel 2', 'P2', now()),
              ($3, $6, $7, 'Hotel B', 'PB', now())`,
      [ids.p1, ids.p2, ids.pB, ids.division, ids.orgA, ids.divisionB, ids.orgB],
    );
    // KITCHEN at two properties of org A (the older name wins), an inactive BAR, a
    // deleted SPA, and a KITCHEN of org B that must stay a separate catalog row.
    await db.query(
      `INSERT INTO departments
         (id, property_id, organization_id, name, code, status, created_at, updated_at, deleted_at)
       VALUES
         ($1, $6, $8, 'Kitchen', 'KITCHEN', 'ACTIVE', now() - interval '2 days', now(), NULL),
         ($2, $7, $8, 'Cuisine', 'KITCHEN', 'INACTIVE', now() - interval '1 day', now(), NULL),
         ($3, $6, $8, 'Bar', 'BAR', 'INACTIVE', now(), now(), NULL),
         ($4, $7, $8, 'Spa', 'SPA', 'ACTIVE', now(), now(), now()),
         ($5, $9, $10, 'Kitchen B', 'KITCHEN', 'ACTIVE', now(), now(), NULL)`,
      [
        ids.kitchenP1,
        ids.kitchenP2,
        ids.barP1,
        ids.spaP2,
        ids.kitchenB,
        ids.p1,
        ids.p2,
        ids.orgA,
        ids.pB,
        ids.orgB,
      ],
    );
    await db.query(
      `INSERT INTO users (id, email, first_name, last_name, status, organization_id, updated_at)
       VALUES ($1, 'old@example.test', 'Old', 'Account', 'ACTIVE', $2, now())`,
      [ids.user, ids.orgA],
    );
    await db.query(
      `INSERT INTO user_department_memberships (id, user_id, department_id, is_primary, position)
       VALUES ($1, $3, $4, true, 'Chef'), ($2, $3, $5, false, NULL)`,
      [randomUUID(), randomUUID(), ids.user, ids.kitchenP1, ids.kitchenP2],
    );
    await db.query(
      `INSERT INTO subsystems (id, key, name_key, base_path, supported_scopes, updated_at)
       VALUES ($1, 'legacy', 'subsystems.legacy.name', '/s/legacy', '{DEPARTMENT}', now())`,
      [ids.subsystem],
    );
    await db.query(
      `INSERT INTO subsystem_roles (id, subsystem_id, code, name_key, updated_at)
       VALUES ($1, $2, 'viewer', 'subsystems.legacy.roles.viewer', now())`,
      [ids.role, ids.subsystem],
    );
    await db.query(
      `INSERT INTO user_subsystem_grants (id, user_id, subsystem_id, role_id, scope_type, scope_id)
       VALUES ($1, $2, $3, $4, 'DEPARTMENT', $5)`,
      [ids.grant, ids.user, ids.subsystem, ids.role, ids.kitchenP2],
    );
    await db.query(
      `INSERT INTO audit_logs (id, action, entity_type, entity_id)
       VALUES ($1, 'department.created', 'DEPARTMENT', $2)`,
      [randomUUID(), ids.kitchenP2],
    );

    await migrate(PHASE_6A);
  });

  afterAll(async () => {
    await db?.end();
    await maintain(`DROP DATABASE IF EXISTS "${name.replaceAll('"', '""')}" WITH (FORCE)`);
  });

  const catalog = async (organizationId: string): Promise<CatalogRow[]> =>
    (
      await db.query<CatalogRow>(
        `SELECT id, organization_id, code, name, status::text AS status, deleted_at
         FROM departments WHERE organization_id = $1 ORDER BY code`,
        [organizationId],
      )
    ).rows;
  const assignment = async (id: string): Promise<AssignmentRow> =>
    (
      await db.query<AssignmentRow>(
        `SELECT id, property_id, organization_id, department_id, deleted_at
         FROM property_departments WHERE id = $1`,
        [id],
      )
    ).rows[0]!;

  it('merges departments into one catalog per organization by code', async () => {
    const rowsA = await catalog(ids.orgA);
    expect(rowsA.map((r) => r.code)).toEqual(['BAR', 'KITCHEN', 'SPA']);
    const [bar, kitchen, spa] = rowsA;
    // Name of the oldest row; ACTIVE because one live row was active.
    expect(kitchen).toMatchObject({ name: 'Kitchen', status: 'ACTIVE', deleted_at: null });
    expect(bar).toMatchObject({ status: 'INACTIVE', deleted_at: null });
    // Deleted only because every row with that code was deleted.
    expect(spa!.deleted_at).toBeInstanceOf(Date);

    const rowsB = await catalog(ids.orgB);
    expect(rowsB).toHaveLength(1);
    expect(rowsB[0]!.id).not.toBe(kitchen!.id);
    // Catalog ids are new: no old department id is reused for a catalog row.
    const oldIds: string[] = [ids.kitchenP1, ids.kitchenP2, ids.barP1, ids.spaP2, ids.kitchenB];
    expect([...rowsA, ...rowsB].some((r) => oldIds.includes(r.id))).toBe(false);
  });

  it('turns every old department into an assignment with the same id', async () => {
    const [, kitchen, spa] = await catalog(ids.orgA);
    expect(await assignment(ids.kitchenP1)).toMatchObject({
      property_id: ids.p1,
      organization_id: ids.orgA,
      department_id: kitchen!.id,
      deleted_at: null,
    });
    expect(await assignment(ids.kitchenP2)).toMatchObject({
      property_id: ids.p2,
      department_id: kitchen!.id,
    });
    const removed = await assignment(ids.spaP2);
    expect(removed.department_id).toBe(spa!.id);
    expect(removed.deleted_at).toBeInstanceOf(Date);
    const [kitchenB] = await catalog(ids.orgB);
    expect((await assignment(ids.kitchenB)).department_id).toBe(kitchenB!.id);
  });

  it('keeps memberships, DEPARTMENT grants and audit history on the same units', async () => {
    const memberships = await db.query<{
      property_department_id: string;
      is_primary: boolean;
      position: string | null;
    }>(
      `SELECT property_department_id, is_primary, position FROM user_department_memberships
       WHERE user_id = $1 ORDER BY is_primary DESC`,
      [ids.user],
    );
    expect(memberships.rows).toEqual([
      { property_department_id: ids.kitchenP1, is_primary: true, position: 'Chef' },
      { property_department_id: ids.kitchenP2, is_primary: false, position: null },
    ]);

    // The grant's polymorphic scope id resolves to the assignment at Hotel 2.
    const grant = await db.query<{ property_id: string }>(
      `SELECT pd.property_id FROM user_subsystem_grants g
       JOIN property_departments pd ON pd.id = g.scope_id
       WHERE g.id = $1 AND g.scope_type = 'DEPARTMENT'`,
      [ids.grant],
    );
    expect(grant.rows).toEqual([{ property_id: ids.p2 }]);

    const audit = await db.query(
      `SELECT 1 FROM audit_logs a JOIN property_departments pd ON pd.id = a.entity_id
       WHERE a.entity_type = 'DEPARTMENT'`,
    );
    expect(audit.rowCount).toBe(1);
  });

  it('leaves old accounts without an EID and enforces the new constraints', async () => {
    const user = await db.query<{ eid: string | null }>('SELECT eid FROM users WHERE id = $1', [
      ids.user,
    ]);
    expect(user.rows).toEqual([{ eid: null }]);
    // One assignment per property and catalog department.
    const [, kitchen] = await catalog(ids.orgA);
    await expect(
      db.query(
        `INSERT INTO property_departments (id, property_id, organization_id, department_id, updated_at)
         VALUES ($1, $2, $3, $4, now())`,
        [randomUUID(), ids.p1, ids.orgA, kitchen!.id],
      ),
    ).rejects.toThrow(/property_departments_property_id_department_id_key/);
  });

  it('produces exactly the schema of schema.prisma', () => {
    // Exit code 0 = no difference, 2 = differences (execFileSync throws on non-zero).
    const output = execFileSync(
      'pnpm',
      [
        'exec',
        'prisma',
        'migrate',
        'diff',
        '--from-config-datasource',
        '--to-schema',
        'prisma/schema.prisma',
        '--exit-code',
      ],
      {
        cwd: path.resolve(import.meta.dirname, '..'),
        env: { ...process.env, DATABASE_URL: url.toString(), PRISMA_HIDE_UPDATE_MESSAGE: '1' },
        encoding: 'utf8',
      },
    );
    expect(output).toMatch(/No difference detected/i);
  });
});
