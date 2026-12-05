import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, resetState, signInAsSuperAdmin, type TestApp } from './support/app.js';
import { OrgFixtures, V1 } from './support/org-fixtures.js';

const MISSING_ID = '0190a000-0000-7000-8000-000000000000';

/** Integrity rules of the structure (plan.md Phase 1): codes, parents, children, HUBs. */
describe('Org integrity rules (e2e)', () => {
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

  describe('unique codes', () => {
    it('organization codes are globally unique (case-insensitive input)', async () => {
      await fx.organization({ code: 'ACME' });
      const res = await t
        .http()
        .post(`${V1}/organizations`)
        .send({ code: 'acme', name: 'Other', defaultLocale: 'en', defaultTimezone: 'UTC' })
        .expect(409);
      expect(res.body).toMatchObject({ code: 'ORG_CODE_TAKEN', details: { code: 'ACME' } });
    });

    it('division codes are unique per organization only', async () => {
      const a = await fx.organization();
      const b = await fx.organization();
      await fx.division(a.id, { code: 'NORTH' });
      await fx.division(b.id, { code: 'NORTH' });
      const res = await t
        .http()
        .post(`${V1}/divisions`)
        .send({ organizationId: a.id, code: 'north', name: 'Dup' })
        .expect(409);
      expect(res.body.code).toBe('ORG_CODE_TAKEN');
    });

    it('property, department and HUB codes are unique within their parent', async () => {
      const { organization, division } = await fx.chain();
      await fx.property(division.id, { code: 'F1' });
      await t
        .http()
        .post(`${V1}/properties`)
        .send({ divisionId: division.id, code: 'F1', name: 'x' })
        .expect(409);
      await fx.catalogDepartment(organization.id, { code: 'D1' });
      await t
        .http()
        .post(`${V1}/departments`)
        .send({ organizationId: organization.id, code: 'D1', name: 'x' })
        .expect(409);
      // The same code in another organization's catalog is fine.
      await fx.catalogDepartment((await fx.organization()).id, { code: 'D1' });
      await fx.hub(organization.id, { code: 'H1' });
      await t
        .http()
        .post(`${V1}/hubs`)
        .send({ organizationId: organization.id, code: 'H1', name: 'x' })
        .expect(409);
    });

    it('renaming a code onto a taken one is rejected; keeping it is fine', async () => {
      const org = await fx.organization();
      await fx.division(org.id, { code: 'A' });
      const b = await fx.division(org.id, { code: 'B' });
      await t.http().patch(`${V1}/divisions/${b.id}`).send({ code: 'a' }).expect(409);
      await t.http().patch(`${V1}/divisions/${b.id}`).send({ code: 'B', name: 'Same' }).expect(200);
    });

    it('codes of deleted units stay reserved', async () => {
      const org = await fx.organization();
      const division = await fx.division(org.id, { code: 'OLD' });
      await t.http().delete(`${V1}/divisions/${division.id}`).expect(204);
      await t
        .http()
        .post(`${V1}/divisions`)
        .send({ organizationId: org.id, code: 'OLD', name: 'Again' })
        .expect(409);
    });
  });

  describe('parents', () => {
    it.each([
      ['divisions', { organizationId: MISSING_ID }],
      ['properties', { divisionId: MISSING_ID }],
      ['departments', { organizationId: MISSING_ID }],
      ['hubs', { organizationId: MISSING_ID }],
    ])('%s: missing parent is 422 ORG_PARENT_NOT_FOUND', async (path, parent) => {
      const res = await t
        .http()
        .post(`${V1}/${path}`)
        .send({ ...parent, code: 'X', name: 'x' })
        .expect(422);
      expect(res.body.code).toBe('ORG_PARENT_NOT_FOUND');
    });

    it('deleted parent counts as missing', async () => {
      const org = await fx.organization();
      const division = await fx.division(org.id);
      await t.http().delete(`${V1}/divisions/${division.id}`).expect(204);
      const res = await t
        .http()
        .post(`${V1}/properties`)
        .send({ divisionId: division.id, code: 'X', name: 'x' })
        .expect(422);
      expect(res.body.code).toBe('ORG_PARENT_NOT_FOUND');
    });

    it('inactive parent blocks creating children (409 ORG_PARENT_INACTIVE)', async () => {
      const org = await fx.organization();
      const division = await fx.division(org.id);
      await t
        .http()
        .patch(`${V1}/divisions/${division.id}`)
        .send({ status: 'INACTIVE' })
        .expect(200);
      const res = await t
        .http()
        .post(`${V1}/properties`)
        .send({ divisionId: division.id, code: 'X', name: 'x' })
        .expect(409);
      expect(res.body.code).toBe('ORG_PARENT_INACTIVE');
    });

    it('parent ids cannot be changed by PATCH (units do not move)', async () => {
      const { property } = await fx.chain();
      const other = await fx.chain();
      const res = await t
        .http()
        .patch(`${V1}/properties/${property.id}`)
        .send({ divisionId: other.division.id, name: 'Moved?' })
        .expect(200);
      expect(res.body.divisionId).not.toBe(other.division.id);
    });
  });

  describe('deleting units with children is blocked', () => {
    it('organization with divisions', async () => {
      const { organization } = await fx.chain();
      const res = await t.http().delete(`${V1}/organizations/${organization.id}`).expect(409);
      expect(res.body).toMatchObject({
        code: 'ORG_UNIT_HAS_CHILDREN',
        details: { children: { divisions: 1 } },
      });
    });

    it('organization with only a HUB', async () => {
      const org = await fx.organization();
      await fx.hub(org.id);
      const res = await t.http().delete(`${V1}/organizations/${org.id}`).expect(409);
      expect(res.body).toMatchObject({
        code: 'ORG_UNIT_HAS_CHILDREN',
        details: { children: { hubs: 1 } },
      });
    });

    it('division with properties, property with departments, used catalog department', async () => {
      const { division, property, department } = await fx.chain();
      await t.http().delete(`${V1}/divisions/${division.id}`).expect(409);
      const res = await t.http().delete(`${V1}/properties/${property.id}`).expect(409);
      expect(res.body.details).toEqual({ children: { departments: 1 } });
      await t.http().delete(`${V1}/departments/${department.departmentId}`).expect(409);
    });

    it('organization with only a catalog department', async () => {
      const org = await fx.organization();
      await fx.catalogDepartment(org.id);
      const res = await t.http().delete(`${V1}/organizations/${org.id}`).expect(409);
      expect(res.body).toMatchObject({
        code: 'ORG_UNIT_HAS_CHILDREN',
        details: { children: { departments: 1 } },
      });
    });

    it('bottom-up deletion of the whole chain succeeds', async () => {
      const { organization, division, property, department } = await fx.chain();
      await t
        .http()
        .put(`${V1}/properties/${property.id}/departments`)
        .send({ departmentIds: [] })
        .expect(200);
      await t.http().delete(`${V1}/properties/${property.id}`).expect(204);
      await t.http().delete(`${V1}/divisions/${division.id}`).expect(204);
      await t.http().delete(`${V1}/departments/${department.departmentId}`).expect(204);
      await t.http().delete(`${V1}/organizations/${organization.id}`).expect(204);
    });
  });

  describe('status changes', () => {
    it('deactivation is blocked while active children exist', async () => {
      const { organization, division } = await fx.chain();
      for (const [path, id] of [
        ['organizations', organization.id],
        ['divisions', division.id],
      ]) {
        const res = await t
          .http()
          .patch(`${V1}/${path}/${id}`)
          .send({ status: 'INACTIVE' })
          .expect(409);
        expect(res.body.code).toBe('ORG_UNIT_HAS_ACTIVE_CHILDREN');
      }
    });

    it('top-down deactivation is possible bottom-up, reactivation top-down', async () => {
      const { organization, division, property, department } = await fx.chain();
      const chain: Array<[string, string]> = [
        ['departments', department.departmentId],
        ['properties', property.id],
        ['divisions', division.id],
        ['organizations', organization.id],
      ];
      for (const [path, id] of chain) {
        await t.http().patch(`${V1}/${path}/${id}`).send({ status: 'INACTIVE' }).expect(200);
      }

      // A child cannot be reactivated under an inactive parent.
      const blocked = await t
        .http()
        .patch(`${V1}/departments/${department.departmentId}`)
        .send({ status: 'ACTIVE' })
        .expect(409);
      expect(blocked.body.code).toBe('ORG_PARENT_INACTIVE');

      for (const [path, id] of [...chain].reverse()) {
        await t.http().patch(`${V1}/${path}/${id}`).send({ status: 'ACTIVE' }).expect(200);
      }
    });

    it('inactive children do not block deactivation; deleted ones do not block deletion', async () => {
      const { division, property, department } = await fx.chain();
      await t
        .http()
        .patch(`${V1}/departments/${department.departmentId}`)
        .send({ status: 'INACTIVE' })
        .expect(200);
      await t
        .http()
        .patch(`${V1}/properties/${property.id}`)
        .send({ status: 'INACTIVE' })
        .expect(200);
      // Removing a department from an inactive property is allowed (adding is not).
      await t
        .http()
        .put(`${V1}/properties/${property.id}/departments`)
        .send({ departmentIds: [] })
        .expect(200);
      await t.http().delete(`${V1}/properties/${property.id}`).expect(204);
      await t.http().delete(`${V1}/divisions/${division.id}`).expect(204);
    });
  });

  describe('HUB properties', () => {
    it('HUB spans divisions; replacing the set adds and removes links', async () => {
      const org = await fx.organization();
      const north = await fx.division(org.id);
      const south = await fx.division(org.id);
      const a = await fx.property(north.id);
      const b = await fx.property(south.id);
      const c = await fx.property(south.id);
      const hub = await fx.hub(org.id);

      const first = await t
        .http()
        .put(`${V1}/hubs/${hub.id}/properties`)
        .send({ propertyIds: [a.id, b.id] })
        .expect(200);
      expect(first.body.propertyIds).toEqual([a.id, b.id].sort());

      const second = await t
        .http()
        .put(`${V1}/hubs/${hub.id}/properties`)
        .send({ propertyIds: [b.id, c.id] })
        .expect(200);
      expect(second.body.propertyIds).toEqual([b.id, c.id].sort());

      const cleared = await t
        .http()
        .put(`${V1}/hubs/${hub.id}/properties`)
        .send({ propertyIds: [] })
        .expect(200);
      expect(cleared.body.propertyIds).toEqual([]);
    });

    it('rejects properties that are missing, deleted or in another organization', async () => {
      const { organization, division } = await fx.chain();
      const deleted = await fx.property(division.id);
      await t.http().delete(`${V1}/properties/${deleted.id}`).expect(204);
      const foreign = await fx.chain();
      const hub = await fx.hub(organization.id);

      for (const propertyId of [MISSING_ID, deleted.id, foreign.property.id]) {
        const res = await t
          .http()
          .put(`${V1}/hubs/${hub.id}/properties`)
          .send({ propertyIds: [propertyId] })
          .expect(422);
        expect(res.body).toMatchObject({
          code: 'ORG_HUB_PROPERTY_INVALID',
          details: { propertyIds: [propertyId] },
        });
      }
    });

    it('inactive properties cannot be added but may stay', async () => {
      const { organization, division } = await fx.chain();
      const member = await fx.property(division.id);
      const outsider = await fx.property(division.id);
      const hub = await fx.hub(organization.id);
      await t
        .http()
        .put(`${V1}/hubs/${hub.id}/properties`)
        .send({ propertyIds: [member.id] })
        .expect(200);
      for (const f of [member, outsider]) {
        await t.http().patch(`${V1}/properties/${f.id}`).send({ status: 'INACTIVE' }).expect(200);
      }

      await t
        .http()
        .put(`${V1}/hubs/${hub.id}/properties`)
        .send({ propertyIds: [member.id] })
        .expect(200);
      const res = await t
        .http()
        .put(`${V1}/hubs/${hub.id}/properties`)
        .send({ propertyIds: [member.id, outsider.id] })
        .expect(422);
      expect(res.body.details).toEqual({ propertyIds: [outsider.id] });
    });

    it('duplicate ids are a validation error', async () => {
      const { organization, property } = await fx.chain();
      const hub = await fx.hub(organization.id);
      const res = await t
        .http()
        .put(`${V1}/hubs/${hub.id}/properties`)
        .send({ propertyIds: [property.id, property.id] })
        .expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });

    it('deleting a property removes it from its HUBs', async () => {
      const { organization, division } = await fx.chain();
      const property = await fx.property(division.id);
      const hub = await fx.hub(organization.id);
      await t
        .http()
        .put(`${V1}/hubs/${hub.id}/properties`)
        .send({ propertyIds: [property.id] })
        .expect(200);
      await t.http().delete(`${V1}/properties/${property.id}`).expect(204);
      const res = await t.http().get(`${V1}/hubs/${hub.id}`).expect(200);
      expect(res.body.propertyIds).toEqual([]);
    });

    it('deleting a HUB dissolves its links but keeps the properties', async () => {
      const { organization, property } = await fx.chain();
      const hub = await fx.hub(organization.id);
      await t
        .http()
        .put(`${V1}/hubs/${hub.id}/properties`)
        .send({ propertyIds: [property.id] })
        .expect(200);
      await t.http().delete(`${V1}/hubs/${hub.id}`).expect(204);
      expect(await t.prisma.hubProperty.count({ where: { hubId: hub.id } })).toBe(0);
      await t.http().get(`${V1}/properties/${property.id}`).expect(200);
    });

    it('replacing properties of a deleted HUB is a 404', async () => {
      const org = await fx.organization();
      const hub = await fx.hub(org.id);
      await t.http().delete(`${V1}/hubs/${hub.id}`).expect(204);
      await t.http().put(`${V1}/hubs/${hub.id}/properties`).send({ propertyIds: [] }).expect(404);
    });
  });

  it('concurrent child creation and parent deletion never leave orphans', async () => {
    const org = await fx.organization();
    const division = await fx.division(org.id);
    const [create, remove] = await Promise.all([
      t
        .http()
        .post(`${V1}/properties`)
        .send({ divisionId: division.id, code: 'RACE', name: 'Race' }),
      t.http().delete(`${V1}/divisions/${division.id}`),
    ]);
    // Exactly one of them wins; never both.
    const outcomes = [create.status, remove.status].sort();
    expect([
      [201, 409],
      [204, 422],
    ]).toContainEqual(outcomes);
  });
});
