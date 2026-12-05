import { AuditAction } from '@portal/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AuthenticatedUser } from '../src/common/auth/authenticated-user.js';
import { AccessService } from '../src/core/access/access.service.js';
import { buildAccessWorld, type AccessWorld } from './support/access-world.js';
import { createTestApp, resetState, type TestApp, V1 } from './support/app.js';

/** Sorted ids of a list response. */
const idsOf = (body: { items: Array<{ id: string }> }): string[] =>
  body.items.map((item) => item.id).sort();
const sorted = (...ids: string[]): string[] => [...ids].sort();

/** Scope behavior behind the matrix: list filtering, Admin limits, scope changes. */
describe('Access rules (e2e)', () => {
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

  describe('lists are filtered by scope', () => {
    it('properties, divisions, departments, HUBs', async () => {
      const { adminProperty: aP, adminHub: aH } = w.callers;
      expect(idsOf((await aP.get(`${V1}/properties`).expect(200)).body)).toEqual([w.P1.id]);
      expect(idsOf((await aH.get(`${V1}/properties`).expect(200)).body)).toEqual([w.P2.id]);
      expect(idsOf((await aP.get(`${V1}/divisions`).expect(200)).body)).toEqual([w.D1.id]);
      expect(idsOf((await aH.get(`${V1}/divisions`).expect(200)).body)).toEqual([w.D1.id]);
      // The department catalog is per organization: both Admins of org A read all of it,
      // but only the properties of their scope are listed as using a department.
      const catalogA = sorted(w.dep1.departmentId, w.dep2.departmentId, w.dep3.departmentId);
      const ofP = (await aP.get(`${V1}/departments`).expect(200)).body;
      expect(idsOf(ofP)).toEqual(catalogA);
      const dep1Row = ofP.items.find((d: { id: string }) => d.id === w.dep1.departmentId);
      expect(dep1Row.propertyIds).toEqual([w.P1.id]);
      const dep3Row = ofP.items.find((d: { id: string }) => d.id === w.dep3.departmentId);
      expect(dep3Row.propertyIds).toEqual([]);
      expect(idsOf((await aH.get(`${V1}/departments`).expect(200)).body)).toEqual(catalogA);
      expect(idsOf((await aP.get(`${V1}/hubs`).expect(200)).body)).toEqual([]);
      expect(idsOf((await aH.get(`${V1}/hubs`).expect(200)).body)).toEqual([w.H1.id]);
      const page = (await aP.get(`${V1}/properties`).expect(200)).body;
      expect(page.total).toBe(1);
    });

    it('query filters cannot widen the scope', async () => {
      const aP = w.callers.adminProperty;
      expect((await aP.get(`${V1}/properties?divisionId=${w.D2.id}`)).body.items).toEqual([]);
      expect((await aP.get(`${V1}/properties?organizationId=${w.orgB.id}`)).body.items).toEqual([]);
      expect((await aP.get(`${V1}/departments?organizationId=${w.orgB.id}`)).body.items).toEqual(
        [],
      );
      expect((await aP.get(`${V1}/users?organizationId=${w.orgB.id}`)).body.items).toEqual([]);
      expect((await aP.get(`${V1}/users?propertyId=${w.P3.id}`)).body.items).toEqual([]);
      expect((await aP.get(`${V1}/users?departmentId=${w.dep3.departmentId}`)).body.items).toEqual(
        [],
      );
    });

    it('users can be filtered by property and department', async () => {
      const sa = w.callers.superAdmin;
      const byProperty = (await sa.get(`${V1}/users?propertyId=${w.P1.id}`).expect(200)).body;
      expect(idsOf(byProperty)).toEqual(sorted(w.ids.user, w.userP1.id, w.adminInP1.id));
      const byDepartment = (
        await sa.get(`${V1}/users?departmentId=${w.dep3.departmentId}`).expect(200)
      ).body;
      expect(idsOf(byDepartment)).toEqual([w.userP3.id]);
      const both = await sa.get(
        `${V1}/users?propertyId=${w.P1.id}&departmentId=${w.dep3.departmentId}`,
      );
      expect(both.body.items).toEqual([]);
    });

    it('users: those with a membership in a managed property, any role', async () => {
      const users = (await w.callers.adminProperty.get(`${V1}/users`).expect(200)).body;
      expect(idsOf(users)).toEqual(sorted(w.ids.user, w.userP1.id, w.adminInP1.id));
      expect((await w.callers.adminHub.get(`${V1}/users`).expect(200)).body.items).toEqual([]);
      const all = (await w.callers.superAdmin.get(`${V1}/users`).expect(200)).body;
      expect(all.total).toBe(8);
    });

    it('the tree shows only the managed part', async () => {
      const tree = (await w.callers.adminProperty.get(`${V1}/org/tree`).expect(200)).body;
      expect(tree.organizations).toHaveLength(1);
      const [org] = tree.organizations;
      expect(org.id).toBe(w.orgA.id);
      expect(org.hubs).toEqual([]);
      expect(org.divisions.map((d: { id: string }) => d.id)).toEqual([w.D1.id]);
      expect(org.divisions[0].properties.map((p: { id: string }) => p.id)).toEqual([w.P1.id]);
      expect(org.divisions[0].properties[0].departments.map((d: { id: string }) => d.id)).toEqual([
        w.dep1.id,
      ]);

      const hubTree = (await w.callers.adminHub.get(`${V1}/org/tree`).expect(200)).body;
      const [hubOrg] = hubTree.organizations;
      expect(hubOrg.hubs).toEqual([
        expect.objectContaining({ id: w.H1.id, propertyIds: [w.P2.id] }),
      ]);
      expect(hubOrg.divisions[0].properties.map((p: { id: string }) => p.id)).toEqual([w.P2.id]);
      // Asking for another organization by id yields nothing.
      const other = await w.callers.adminHub.get(`${V1}/org/tree?organizationId=${w.orgB.id}`);
      expect(other.body.organizations).toEqual([]);
    });
  });

  describe('Admin limits', () => {
    it('Admins may not change Super Admin fields of their property', async () => {
      const res = await w.callers.adminProperty
        .patch(`${V1}/properties/${w.P1.id}`)
        .send({ name: 'Ok', status: 'INACTIVE' })
        .expect(403);
      expect(res.body).toMatchObject({ code: 'FORBIDDEN', details: { fields: ['status'] } });
    });

    it('malformed ids are a validation error, not a scope answer', async () => {
      const res = await w.callers.adminProperty.get(`${V1}/properties/not-a-uuid`).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });

    it('Admins create USER accounts of their organization with a membership in scope', async () => {
      const aP = w.callers.adminProperty;
      const base = { firstName: 'New', lastName: 'Hire', organizationId: w.orgA.id };
      const none = await aP
        .post(`${V1}/users`)
        .send({ eid: 'NEW009', ...base, email: 'a@example.test' })
        .expect(422);
      expect(none.body.code).toBe('USER_MEMBERSHIP_INVALID');
      await aP
        .post(`${V1}/users`)
        .send({
          eid: 'NEW010',
          ...base,
          email: 'b@example.test',
          globalRole: 'ADMIN',
          memberships: [{ propertyDepartmentId: w.dep1.id }],
        })
        .expect(403);
      await aP
        .post(`${V1}/users`)
        .send({
          eid: 'NEW011',
          ...base,
          email: 'c@example.test',
          organizationId: w.orgB.id,
          memberships: [{ propertyDepartmentId: w.depB.id }],
        })
        .expect(403);
      const outside = await aP
        .post(`${V1}/users`)
        .send({
          eid: 'NEW012',
          ...base,
          email: 'd@example.test',
          memberships: [{ propertyDepartmentId: w.dep3.id }],
        })
        .expect(422);
      expect(outside.body).toMatchObject({
        code: 'USER_MEMBERSHIP_INVALID',
        details: { propertyDepartmentIds: [w.dep3.id] },
      });
      // The failed request left no account behind (one transaction).
      expect(await t.prisma.user.count({ where: { email: 'd@example.test' } })).toBe(0);

      const created = await aP
        .post(`${V1}/users`)
        .send({
          eid: 'NEW013',
          ...base,
          email: 'e@example.test',
          memberships: [{ propertyDepartmentId: w.dep1.id, isPrimary: true }],
        })
        .expect(201);
      await aP.get(`${V1}/users/${created.body.id}`).expect(200);
      const memberships = await aP.get(`${V1}/users/${created.body.id}/memberships`).expect(200);
      expect(memberships.body.items).toEqual([
        {
          propertyDepartmentId: w.dep1.id,
          departmentId: w.dep1.departmentId,
          propertyId: w.P1.id,
          isPrimary: true,
          position: null,
        },
      ]);
    });

    it('Admins cannot assign roles', async () => {
      const aP = w.callers.adminProperty;
      await aP.patch(`${V1}/users/${w.userP1.id}`).send({ globalRole: 'ADMIN' }).expect(403);
      await aP.patch(`${V1}/users/${w.userP1.id}`).send({ globalRole: 'USER' }).expect(200);
    });
  });

  describe('memberships', () => {
    it('Admins see and replace only memberships in their properties', async () => {
      const sa = w.callers.superAdmin;
      const aP = w.callers.adminProperty;
      await sa
        .put(`${V1}/users/${w.userP3.id}/memberships`)
        .send({
          memberships: [
            { propertyDepartmentId: w.dep3.id, isPrimary: true },
            { propertyDepartmentId: w.dep1.id },
          ],
        })
        .expect(200);

      const seen = await aP.get(`${V1}/users/${w.userP3.id}/memberships`).expect(200);
      expect(
        seen.body.items.map((m: { propertyDepartmentId: string }) => m.propertyDepartmentId),
      ).toEqual([w.dep1.id]);

      // Making dep1 primary clears the hidden primary; dep3 itself is kept.
      await aP
        .put(`${V1}/users/${w.userP3.id}/memberships`)
        .send({
          memberships: [{ propertyDepartmentId: w.dep1.id, isPrimary: true, position: 'Lead' }],
        })
        .expect(200);
      const full = await sa.get(`${V1}/users/${w.userP3.id}/memberships`).expect(200);
      expect(full.body.items).toEqual([
        {
          propertyDepartmentId: w.dep1.id,
          departmentId: w.dep1.departmentId,
          propertyId: w.P1.id,
          isPrimary: true,
          position: 'Lead',
        },
        {
          propertyDepartmentId: w.dep3.id,
          departmentId: w.dep3.departmentId,
          propertyId: w.P3.id,
          isPrimary: false,
          position: null,
        },
      ]);

      // Removing the last in-scope membership moves the user out of the Admin's scope.
      await aP.put(`${V1}/users/${w.userP3.id}/memberships`).send({ memberships: [] }).expect(200);
      await aP.get(`${V1}/users/${w.userP3.id}`).expect(404);
      const rest = await sa.get(`${V1}/users/${w.userP3.id}/memberships`).expect(200);
      expect(
        rest.body.items.map((m: { propertyDepartmentId: string }) => m.propertyDepartmentId),
      ).toEqual([w.dep3.id]);
    });

    it('refuses unusable departments', async () => {
      const sa = w.callers.superAdmin;
      const put = (agent: typeof sa, departmentIds: string[]) =>
        agent.put(`${V1}/users/${w.userP1.id}/memberships`).send({
          memberships: departmentIds.map((propertyDepartmentId) => ({ propertyDepartmentId })),
        });

      const outside = await put(w.callers.adminProperty, [w.dep1.id, w.dep3.id]).expect(422);
      expect(outside.body.details.propertyDepartmentIds).toEqual([w.dep3.id]);
      const otherOrg = await put(sa, [w.depB.id]).expect(422);
      expect(otherOrg.body.code).toBe('USER_MEMBERSHIP_INVALID');
      await sa
        .patch(`${V1}/departments/${w.dep2.departmentId}`)
        .send({ status: 'INACTIVE' })
        .expect(200);
      await put(sa, [w.dep1.id, w.dep2.id]).expect(422);
      const missing = await put(sa, ['00000000-0000-4000-8000-000000000000']).expect(422);
      expect(missing.body.code).toBe('USER_MEMBERSHIP_INVALID');
      const duplicate = await sa
        .put(`${V1}/users/${w.userP1.id}/memberships`)
        .send({
          memberships: [{ propertyDepartmentId: w.dep1.id }, { propertyDepartmentId: w.dep1.id }],
        })
        .expect(400);
      expect(duplicate.body.code).toBe('VALIDATION_FAILED');
    });

    it('changes are audited once; repeating the same set records nothing', async () => {
      const body = {
        memberships: [{ propertyDepartmentId: w.dep1.id }, { propertyDepartmentId: w.dep3.id }],
      };
      await w.callers.superAdmin
        .put(`${V1}/users/${w.userP1.id}/memberships`)
        .send(body)
        .expect(200);
      await w.callers.superAdmin
        .put(`${V1}/users/${w.userP1.id}/memberships`)
        .send(body)
        .expect(200);
      const entries = await t.prisma.auditLog.findMany({
        where: { action: AuditAction.USER_MEMBERSHIPS_REPLACED, entityId: w.userP1.id },
      });
      expect(entries).toHaveLength(1);
      expect(entries[0]?.after).toMatchObject({ added: [w.dep3.id], removed: [] });
    });

    it('a department with members cannot be removed from its property', async () => {
      const res = await w.callers.adminProperty
        .put(`${V1}/properties/${w.P1.id}/departments`)
        .send({ departmentIds: [] })
        .expect(409);
      expect(res.body).toMatchObject({
        code: 'ORG_UNIT_HAS_CHILDREN',
        details: { children: { memberships: 3 }, departmentIds: [w.dep1.departmentId] },
      });
      // The catalog department itself is in use by a property.
      await w.callers.superAdmin.delete(`${V1}/departments/${w.dep1.departmentId}`).expect(409);
    });
  });

  describe('scope changes take effect on the next request', () => {
    it('editing an Admin scope', async () => {
      const aP = w.callers.adminProperty;
      const scopes = `${V1}/users/${w.ids.adminProperty}/admin-scopes`;
      await aP.get(`${V1}/properties/${w.P3.id}`).expect(404);
      await w.callers.superAdmin
        .put(scopes)
        .send({
          scopes: [
            { scopeType: 'PROPERTY', scopeId: w.P1.id },
            { scopeType: 'PROPERTY', scopeId: w.P3.id },
          ],
        })
        .expect(200);
      await aP.get(`${V1}/properties/${w.P3.id}`).expect(200);
      await w.callers.superAdmin
        .put(scopes)
        .send({ scopes: [{ scopeType: 'HUB', scopeId: w.H1.id }] })
        .expect(200);
      await aP.get(`${V1}/properties/${w.P1.id}`).expect(404);
      await aP.get(`${V1}/properties/${w.P2.id}`).expect(200);
      const audit = await t.prisma.auditLog.count({
        where: { action: AuditAction.USER_ADMIN_SCOPES_REPLACED, entityId: w.ids.adminProperty },
      });
      expect(audit).toBe(2);
    });

    it('changing the properties of a HUB', async () => {
      await w.callers.adminHub.get(`${V1}/properties/${w.P3.id}`).expect(404);
      await w.callers.superAdmin
        .put(`${V1}/hubs/${w.H1.id}/properties`)
        .send({ propertyIds: [w.P2.id, w.P3.id] })
        .expect(200);
      await w.callers.adminHub.get(`${V1}/properties/${w.P3.id}`).expect(200);
    });

    it('deleting a HUB or property removes the Admin scopes on it', async () => {
      const P4 = await w.fx.property(w.D1.id);
      await w.callers.superAdmin
        .put(`${V1}/users/${w.ids.adminProperty}/admin-scopes`)
        .send({
          scopes: [
            { scopeType: 'PROPERTY', scopeId: w.P1.id },
            { scopeType: 'PROPERTY', scopeId: P4.id },
          ],
        })
        .expect(200);
      await w.callers.adminProperty.get(`${V1}/properties/${P4.id}`).expect(200);
      await w.callers.superAdmin.delete(`${V1}/properties/${P4.id}`).expect(204);
      await w.callers.adminProperty.get(`${V1}/properties/${P4.id}`).expect(404);
      expect(await t.prisma.adminScope.count({ where: { scopeId: P4.id } })).toBe(0);

      await w.callers.superAdmin.delete(`${V1}/hubs/${w.H1.id}`).expect(204);
      await w.callers.adminHub.get(`${V1}/properties/${w.P2.id}`).expect(404);
      expect(await t.prisma.adminScope.count({ where: { scopeId: w.H1.id } })).toBe(0);
    });

    it('leaving the ADMIN role removes all scopes', async () => {
      await w.callers.superAdmin
        .patch(`${V1}/users/${w.ids.adminProperty}`)
        .send({ globalRole: 'USER' })
        .expect(200);
      expect(await t.prisma.adminScope.count({ where: { userId: w.ids.adminProperty } })).toBe(0);
      await w.callers.adminProperty.get(`${V1}/properties`).expect(403);
    });
  });

  describe('admin scope validation', () => {
    it('only ADMIN accounts get scopes, from their own organization', async () => {
      const sa = w.callers.superAdmin;
      const notAdmin = await sa
        .put(`${V1}/users/${w.userP1.id}/admin-scopes`)
        .send({ scopes: [{ scopeType: 'PROPERTY', scopeId: w.P1.id }] })
        .expect(409);
      expect(notAdmin.body.code).toBe('USER_NOT_ADMIN');

      const url = `${V1}/users/${w.ids.adminProperty}/admin-scopes`;
      const otherOrg = await sa
        .put(url)
        .send({ scopes: [{ scopeType: 'PROPERTY', scopeId: w.PB.id }] })
        .expect(422);
      expect(otherOrg.body).toMatchObject({
        code: 'ADMIN_SCOPE_INVALID',
        details: { scopes: [{ scopeType: 'PROPERTY', scopeId: w.PB.id }] },
      });
      // A property id given as a HUB is not a HUB.
      await sa
        .put(url)
        .send({ scopes: [{ scopeType: 'HUB', scopeId: w.P1.id }] })
        .expect(422);

      const P4 = await w.fx.property(w.D1.id);
      await sa.patch(`${V1}/properties/${P4.id}`).send({ status: 'INACTIVE' }).expect(200);
      await sa
        .put(url)
        .send({ scopes: [{ scopeType: 'PROPERTY', scopeId: P4.id }] })
        .expect(422);
    });
  });

  describe('AccessService', () => {
    it('caches scopes until invalidated and resolves scope entries', async () => {
      const access = t.app.get(AccessService);
      const actor: AuthenticatedUser = {
        id: w.ids.adminProperty,
        email: 'x',
        globalRole: 'ADMIN',
        organizationId: w.orgA.id,
        sessionId: 's',
        mustChangePassword: false,
      };
      expect(await access.getManagedPropertyIds(actor)).toEqual([w.P1.id]);
      // A change that bypasses the services is not seen until the cache is invalidated.
      await t.prisma.adminScope.create({
        data: { userId: actor.id, scopeType: 'PROPERTY', scopeId: w.P3.id },
      });
      expect(await access.getManagedPropertyIds(actor)).toEqual([w.P1.id]);
      await access.invalidate();
      expect(await access.getManagedPropertyIds(actor)).toEqual(sorted(w.P1.id, w.P3.id));

      expect(await access.resolveScopeProperties('HUB', w.H1.id)).toEqual([w.P2.id]);
      expect(await access.resolveScopeProperties('PROPERTY', w.P1.id)).toEqual([w.P1.id]);
      expect(await access.getManagedPropertyIds({ ...actor, globalRole: 'SUPER_ADMIN' })).toBe(
        'ALL',
      );
      expect(await access.getManagedPropertyIds({ ...actor, globalRole: 'USER' })).toEqual([]);
    });

    it('stale scope rows pointing outside the organization never count', async () => {
      const access = t.app.get(AccessService);
      await t.prisma.adminScope.create({
        data: { userId: w.ids.adminProperty, scopeType: 'PROPERTY', scopeId: w.PB.id },
      });
      await access.invalidate();
      const ids = await access.getManagedPropertyIds({
        id: w.ids.adminProperty,
        email: 'x',
        globalRole: 'ADMIN',
        organizationId: w.orgA.id,
        sessionId: 's',
        mustChangePassword: false,
      });
      expect(ids).toEqual([w.P1.id]);
    });
  });
});
