import { AuditAction } from '@portal/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, resetState, signInAsSuperAdmin, type TestApp } from './support/app.js';
import { OrgFixtures, V1 } from './support/org-fixtures.js';

describe('Org tree and audit (e2e)', () => {
  let t: TestApp;
  let fx: OrgFixtures;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.app.close();
  });
  beforeEach(async () => {
    await resetState(t);
    await signInAsSuperAdmin(t);
    fx = new OrgFixtures(t);
  });

  describe('GET /org/tree', () => {
    it('returns the nested structure with HUB property ids', async () => {
      const { organization, division, property, department } = await fx.chain();
      const hub = await fx.hub(organization.id);
      await t
        .http()
        .put(`${V1}/hubs/${hub.id}/properties`)
        .send({ propertyIds: [property.id] })
        .expect(200);

      const res = await t.http().get(`${V1}/org/tree`).expect(200);
      expect(res.body).toEqual({
        organizations: [
          {
            id: organization.id,
            code: organization.code,
            name: organization.name,
            status: 'ACTIVE',
            divisions: [
              {
                id: division.id,
                code: division.code,
                name: division.name,
                status: 'ACTIVE',
                properties: [
                  {
                    id: property.id,
                    code: property.code,
                    name: property.name,
                    status: 'ACTIVE',
                    departments: [
                      {
                        id: department.id,
                        departmentId: department.departmentId,
                        code: department.code,
                        name: department.name,
                        status: 'ACTIVE',
                      },
                    ],
                  },
                ],
              },
            ],
            hubs: [
              {
                id: hub.id,
                code: hub.code,
                name: hub.name,
                status: 'ACTIVE',
                propertyIds: [property.id],
              },
            ],
          },
        ],
      });
    });

    it('shows inactive units, hides deleted ones, filters by organization', async () => {
      const first = await fx.chain();
      const second = await fx.chain();
      await t
        .http()
        .patch(`${V1}/departments/${first.department.departmentId}`)
        .send({ status: 'INACTIVE' })
        .expect(200);
      // A department removed from the property disappears from the tree.
      await fx.department(first.property.id);
      await t
        .http()
        .put(`${V1}/properties/${first.property.id}/departments`)
        .send({ departmentIds: [first.department.departmentId] })
        .expect(200);

      const res = await t
        .http()
        .get(`${V1}/org/tree?organizationId=${first.organization.id}`)
        .expect(200);
      expect(res.body.organizations).toHaveLength(1);
      const departments = res.body.organizations[0].divisions[0].properties[0].departments;
      expect(departments).toEqual([expect.objectContaining({ status: 'INACTIVE' })]);
      expect(JSON.stringify(res.body)).not.toContain(second.organization.id);
    });
  });

  describe('audit', () => {
    it('records create, update and delete with before/after and request context', async () => {
      const org = await fx.organization();
      const division = await fx.division(org.id, { name: 'Before' });
      await t
        .http()
        .patch(`${V1}/divisions/${division.id}`)
        .set('user-agent', 'e2e-agent')
        .send({ name: 'After' })
        .expect(200);
      await t.http().delete(`${V1}/divisions/${division.id}`).expect(204);

      const entries = await t.prisma.auditLog.findMany({
        where: { entityId: division.id },
        orderBy: { createdAt: 'asc' },
      });
      expect(entries.map((e) => e.action)).toEqual([
        AuditAction.DIVISION_CREATED,
        AuditAction.DIVISION_UPDATED,
        AuditAction.DIVISION_DELETED,
      ]);
      const [created, updated, deleted] = entries;
      expect(created?.before).toBeNull();
      expect(created?.after).toMatchObject({ name: 'Before' });
      expect(updated).toMatchObject({
        entityType: 'DIVISION',
        before: expect.objectContaining({ name: 'Before' }),
        after: expect.objectContaining({ name: 'After' }),
        userAgent: 'e2e-agent',
        actorUserId: expect.any(String),
      });
      expect(updated?.ip).toBeTruthy();
      expect(deleted?.after).toMatchObject({ deletedAt: expect.any(String) });
    });

    it('HUB property changes are audited with added/removed ids', async () => {
      const { organization, property } = await fx.chain();
      const hub = await fx.hub(organization.id);
      await t
        .http()
        .put(`${V1}/hubs/${hub.id}/properties`)
        .send({ propertyIds: [property.id] })
        .expect(200);
      // Same set again: nothing changed, nothing recorded.
      await t
        .http()
        .put(`${V1}/hubs/${hub.id}/properties`)
        .send({ propertyIds: [property.id] })
        .expect(200);

      const entries = await t.prisma.auditLog.findMany({
        where: { entityId: hub.id, action: AuditAction.HUB_PROPERTIES_REPLACED },
      });
      expect(entries).toHaveLength(1);
      expect(entries[0]?.after).toEqual({
        propertyIds: [property.id],
        added: [property.id],
        removed: [],
      });
    });

    it('failed changes leave no audit entry (same transaction)', async () => {
      const { organization } = await fx.chain();
      const before = await t.prisma.auditLog.count();
      await t.http().delete(`${V1}/organizations/${organization.id}`).expect(409);
      await t
        .http()
        .post(`${V1}/divisions`)
        .send({ organizationId: organization.id, code: '', name: '' })
        .expect(400);
      expect(await t.prisma.auditLog.count()).toBe(before);
    });
  });
});
