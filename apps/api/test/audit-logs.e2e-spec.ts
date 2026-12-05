import { type AuditLog, type Paginated } from '@portal/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AccessWorld, buildAccessWorld, type Caller } from './support/access-world.js';
import { createTestApp, resetState, type TestApp, V1 } from './support/app.js';

/**
 * `GET /audit-logs` (plan.md section 10): Super Admins read everything; Admins read the
 * entries about their scope (properties, HUBs, departments of their properties, users in
 * scope) and their own actions, filtered in the query, without other people's IP.
 *
 * Scopes (see `AccessWorld`): adminProperty = P1 (dep1, userP1); adminHub = H1 = P2 (dep2).
 */
describe('Audit log (e2e)', () => {
  let t: TestApp;
  let w: AccessWorld;

  beforeAll(async () => {
    t = await createTestApp();
    await resetState(t);
    w = await buildAccessWorld(t);
    // Events on users (the world inserts users directly, without audit entries).
    for (const target of [w.userP1, w.userP3]) {
      await w.callers.superAdmin
        .patch(`${V1}/users/${target.id}`)
        .send({ phone: '+48 600 000 000' })
        .expect(200);
    }
    // A catalog change, and an Admin's own action inside their scope.
    await w.callers.superAdmin
      .patch(`${V1}/departments/${w.dep1.departmentId}`)
      .send({ name: 'Front desk' })
      .expect(200);
    await w.callers.adminProperty
      .patch(`${V1}/users/${w.userP1.id}`)
      .send({ phone: '+48 600 000 001' })
      .expect(200);
  });
  afterAll(async () => {
    await t.app.close();
  });

  /** Fetches up to 100 entries as `caller` with extra query parameters. */
  const list = async (caller: Caller, query = ''): Promise<Paginated<AuditLog>> => {
    const res = await w.callers[caller].get(`${V1}/audit-logs?pageSize=100${query}`).expect(200);
    return res.body as Paginated<AuditLog>;
  };
  const about = (page: Paginated<AuditLog>, id: string): AuditLog[] =>
    page.items.filter((entry) => entry.entityId === id);

  it('Super Admins see every entry, with origin and entity names', async () => {
    const page = await list('superAdmin');
    const dep3 = { id: w.dep3.departmentId };
    for (const unit of [w.orgB, w.D2, w.P3, w.PB, dep3, w.H1, w.userP3]) {
      expect(about(page, unit.id).length, `entries about ${unit.id}`).toBeGreaterThan(0);
    }
    const created = about(page, w.P1.id).find((e) => e.action === 'property.created');
    expect(created).toMatchObject({ entityType: 'PROPERTY', actor: { id: expect.any(String) } });
    expect(created?.entityName).toEqual(expect.any(String));
    expect(created?.ip).not.toBeNull();
    expect(page.items[0]!.createdAt >= page.items.at(-1)!.createdAt).toBe(true);
  });

  it('a property Admin sees their property, its departments, its users and own actions', async () => {
    const page = await list('adminProperty');
    expect(about(page, w.P1.id).length).toBeGreaterThan(0);
    // Catalog departments used by the Admin's properties.
    expect(about(page, w.dep1.departmentId).map((e) => e.action)).toContain('department.updated');
    expect(about(page, w.userP1.id).map((e) => e.action)).toContain('user.updated');
    expect(about(page, w.ids.adminProperty).map((e) => e.action)).toContain('auth.login_succeeded');
    for (const outside of [w.orgA, w.D1, w.P2, w.P3, w.PB, w.H1, w.userP3, w.userB]) {
      expect(about(page, outside.id), `nothing about ${outside.id}`).toEqual([]);
    }
    for (const outside of [w.dep2.departmentId, w.dep3.departmentId, w.depB.departmentId]) {
      expect(about(page, outside), `nothing about ${outside}`).toEqual([]);
    }
    expect(page.items.every((e) => e.ip === null && e.userAgent === null)).toBe(true);
  });

  it('a HUB Admin sees the HUB and its properties, nothing of P1', async () => {
    const page = await list('adminHub');
    expect(about(page, w.H1.id).length).toBeGreaterThan(0);
    expect(about(page, w.P2.id).length).toBeGreaterThan(0);
    expect(about(page, w.dep2.departmentId).length).toBeGreaterThan(0);
    for (const outside of [w.P1, { id: w.dep1.departmentId }, w.userP1, w.ids.adminProperty]) {
      const id = typeof outside === 'string' ? outside : outside.id;
      expect(about(page, id), `nothing about ${id}`).toEqual([]);
    }
  });

  it('filters stay inside the scope', async () => {
    const dep1 = w.dep1.departmentId;
    const own = await list('adminProperty', `&entityType=DEPARTMENT&entityId=${dep1}`);
    expect(own.items.length).toBeGreaterThan(0);
    expect(own.items.every((e) => e.entityId === dep1)).toBe(true);
    const foreign = await list('adminProperty', `&entityType=PROPERTY&entityId=${w.P3.id}`);
    expect(foreign).toMatchObject({ items: [], total: 0 });

    const actions = await list('superAdmin', '&action=user.updated');
    expect(actions.items.map((e) => e.entityId).sort()).toEqual(
      [w.userP1.id, w.userP1.id, w.userP3.id].sort(),
    );
    const future = await list('superAdmin', `&from=${encodeURIComponent('2999-01-01T00:00:00Z')}`);
    expect(future.total).toBe(0);
  });

  it('pages report the total', async () => {
    const res = await w.callers.superAdmin.get(`${V1}/audit-logs?pageSize=2&page=2`).expect(200);
    const page = res.body as Paginated<AuditLog>;
    expect(page).toMatchObject({ page: 2, pageSize: 2 });
    expect(page.items).toHaveLength(2);
    expect(page.total).toBeGreaterThan(4);
  });

  it('rejects users and invalid filters', async () => {
    await w.callers.user.get(`${V1}/audit-logs`).expect(403);
    await w.callers.superAdmin.get(`${V1}/audit-logs?entityType=SESSION`).expect(400);
    await w.callers.superAdmin.get(`${V1}/audit-logs?from=yesterday`).expect(400);
  });
});
