import { AuditAction } from '@portal/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, resetState, type TestApp, V1 } from './support/app.js';
import { type AccessWorld, buildAccessWorld } from './support/access-world.js';

/** The department catalog and its assignment to properties (plan.md Phase 6a). */
describe('Property departments (e2e)', () => {
  let t: TestApp;
  let w: AccessWorld;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.app.close();
  });
  beforeEach(async () => {
    await resetState(t);
    w = await buildAccessWorld(t);
  });

  const departmentsOf = (propertyId: string, caller = w.callers.superAdmin) =>
    caller.get(`${V1}/properties/${propertyId}/departments`).expect(200);
  const replace = (propertyId: string, departmentIds: string[], caller = w.callers.superAdmin) =>
    caller.put(`${V1}/properties/${propertyId}/departments`).send({ departmentIds });

  it('an Admin assigns catalog departments to their property; removal and re-assignment keep the id', async () => {
    const extra = await w.fx.catalogDepartment(w.orgA.id, { name: 'Spa' });
    const aP = w.callers.adminProperty;

    const added = await replace(w.P1.id, [w.dep1.departmentId, extra.id], aP).expect(200);
    const spa = added.body.items.find((d: { departmentId: string }) => d.departmentId === extra.id);
    expect(spa).toMatchObject({ propertyId: w.P1.id, name: 'Spa', memberCount: 0 });
    const dep1Row = added.body.items.find(
      (d: { departmentId: string }) => d.departmentId === w.dep1.departmentId,
    );
    expect(dep1Row).toMatchObject({ id: w.dep1.id, memberCount: 3 });

    // The catalog lists the property for the department now.
    const catalog = await aP.get(`${V1}/departments/${extra.id}`).expect(200);
    expect(catalog.body.propertyIds).toEqual([w.P1.id]);

    await replace(w.P1.id, [w.dep1.departmentId], aP).expect(200);
    expect((await departmentsOf(w.P1.id)).body.items).toHaveLength(1);
    const back = await replace(w.P1.id, [w.dep1.departmentId, extra.id], aP).expect(200);
    const spaAgain = back.body.items.find(
      (d: { departmentId: string }) => d.departmentId === extra.id,
    );
    expect(spaAgain.id).toBe(spa.id);

    const entries = await t.prisma.auditLog.findMany({
      where: {
        action: AuditAction.PROPERTY_DEPARTMENTS_REPLACED,
        entityId: w.P1.id,
        actorUserId: w.ids.adminProperty,
      },
      orderBy: { createdAt: 'asc' },
    });
    expect(entries.map((e) => e.after)).toEqual([
      expect.objectContaining({ added: [extra.id], removed: [] }),
      expect.objectContaining({ added: [], removed: [extra.id] }),
      expect.objectContaining({ added: [extra.id], removed: [] }),
    ]);

    // Repeating the same set records nothing.
    await replace(w.P1.id, [w.dep1.departmentId, extra.id], aP).expect(200);
    expect(
      await t.prisma.auditLog.count({
        where: {
          action: AuditAction.PROPERTY_DEPARTMENTS_REPLACED,
          entityId: w.P1.id,
          actorUserId: w.ids.adminProperty,
        },
      }),
    ).toBe(3);
  });

  it('refuses departments of another organization, deleted or inactive ones', async () => {
    const inactive = await w.fx.catalogDepartment(w.orgA.id);
    await w.callers.superAdmin
      .patch(`${V1}/departments/${inactive.id}`)
      .send({ status: 'INACTIVE' })
      .expect(200);
    const deleted = await w.fx.catalogDepartment(w.orgA.id);
    await w.callers.superAdmin.delete(`${V1}/departments/${deleted.id}`).expect(204);
    for (const id of [w.depB.departmentId, inactive.id, deleted.id]) {
      const res = await replace(w.P1.id, [w.dep1.departmentId, id]).expect(422);
      expect(res.body).toMatchObject({
        code: 'ORG_PROPERTY_DEPARTMENT_INVALID',
        details: { departmentIds: [id] },
      });
    }
    // A department that became inactive stays on the property it is already assigned to.
    await w.callers.superAdmin
      .patch(`${V1}/departments/${w.dep1.departmentId}`)
      .send({ status: 'INACTIVE' })
      .expect(200);
    await replace(w.P1.id, [w.dep1.departmentId]).expect(200);
  });

  it('an inactive property gets no new departments', async () => {
    const extra = await w.fx.catalogDepartment(w.orgA.id);
    await w.callers.superAdmin
      .patch(`${V1}/properties/${w.P3.id}`)
      .send({ status: 'INACTIVE' })
      .expect(200);
    const res = await replace(w.P3.id, [w.dep3.departmentId, extra.id]).expect(409);
    expect(res.body.code).toBe('ORG_PARENT_INACTIVE');
  });

  it('one catalog department can serve several properties; memberships stay per property', async () => {
    const [atP2] = await w.fx.assign(w.P2.id, [w.dep1.departmentId]);
    expect(atP2!.id).not.toBe(w.dep1.id);
    const catalog = await w.callers.superAdmin
      .get(`${V1}/departments/${w.dep1.departmentId}`)
      .expect(200);
    expect(catalog.body.propertyIds).toEqual([w.P1.id, w.P2.id].sort());
    // Each Admin sees only their own property in the list.
    const seenByHubAdmin = await w.callers.adminHub
      .get(`${V1}/departments/${w.dep1.departmentId}`)
      .expect(200);
    expect(seenByHubAdmin.body.propertyIds).toEqual([w.P2.id]);

    const users = await w.callers.superAdmin
      .get(`${V1}/users?departmentId=${w.dep1.departmentId}`)
      .expect(200);
    expect(users.body.total).toBe(3);
    const atP2Users = await w.callers.superAdmin
      .get(`${V1}/users?departmentId=${w.dep1.departmentId}&propertyId=${w.P2.id}`)
      .expect(200);
    expect(atP2Users.body.items).toEqual([]);
  });

  it('the department list of a property hides deleted assignments; unknown property is 404', async () => {
    expect((await departmentsOf(w.P2.id)).body.items).toEqual([
      expect.objectContaining({ id: w.dep2.id, departmentId: w.dep2.departmentId }),
    ]);
    await w.callers.superAdmin
      .get(`${V1}/properties/00000000-0000-4000-8000-000000000000/departments`)
      .expect(404);
  });
});
