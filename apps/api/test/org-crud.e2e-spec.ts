import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, resetState, signInAsSuperAdmin, type TestApp } from './support/app.js';
import { OrgFixtures, V1 } from './support/org-fixtures.js';

/**
 * CRUD round trip for every unit type: create → get → list → update → delete → 404.
 * Parent ids in the create bodies are filled from a fresh chain for each case.
 */
describe('Org units CRUD (e2e)', () => {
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

  type Case = {
    path: string;
    create: (ids: Record<string, string>) => Record<string, unknown>;
    expectOnCreate: (ids: Record<string, string>) => Record<string, unknown>;
    update: Record<string, unknown>;
    listFilter: (ids: Record<string, string>) => string;
  };

  const cases: Case[] = [
    {
      path: 'organizations',
      create: () => ({
        code: ' new-org ',
        name: 'New organization',
        defaultLocale: 'pl',
        defaultTimezone: 'Europe/Warsaw',
      }),
      expectOnCreate: () => ({ code: 'NEW-ORG', defaultLocale: 'pl', status: 'ACTIVE' }),
      update: { name: 'Renamed', defaultTimezone: 'UTC' },
      listFilter: () => 'search=new-org',
    },
    {
      path: 'divisions',
      create: (ids) => ({ organizationId: ids.organization, code: 'east', name: 'East' }),
      expectOnCreate: (ids) => ({ code: 'EAST', organizationId: ids.organization }),
      update: { name: 'East (renamed)' },
      listFilter: (ids) => `organizationId=${ids.organization}`,
    },
    {
      path: 'properties',
      create: (ids) => ({
        divisionId: ids.division,
        code: 'wro',
        name: 'Wroclaw',
        address: '1 Main St',
      }),
      expectOnCreate: (ids) => ({
        code: 'WRO',
        divisionId: ids.division,
        organizationId: ids.organization,
        address: '1 Main St',
      }),
      update: { address: null },
      listFilter: (ids) => `divisionId=${ids.division}`,
    },
    {
      path: 'departments',
      create: (ids) => ({ organizationId: ids.organization, code: 'it', name: 'IT' }),
      expectOnCreate: (ids) => ({
        code: 'IT',
        organizationId: ids.organization,
        propertyIds: [],
      }),
      update: { name: 'Information Technology' },
      listFilter: (ids) => `organizationId=${ids.organization}`,
    },
    {
      path: 'hubs',
      create: (ids) => ({ organizationId: ids.organization, code: 'ops', name: 'Operations' }),
      expectOnCreate: (ids) => ({
        code: 'OPS',
        organizationId: ids.organization,
        propertyIds: [],
      }),
      update: { description: 'Shared operations' },
      listFilter: (ids) => `organizationId=${ids.organization}`,
    },
  ];

  it.each(cases)('$path: create, read, list, update, delete', async (c) => {
    const chain = await fx.chain();
    const ids = {
      organization: chain.organization.id,
      division: chain.division.id,
      property: chain.property.id,
    };

    const created = await t.http().post(`${V1}/${c.path}`).send(c.create(ids)).expect(201);
    expect(created.body).toMatchObject(c.expectOnCreate(ids));
    const id = created.body.id as string;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    const fetched = await t.http().get(`${V1}/${c.path}/${id}`).expect(200);
    expect(fetched.body).toEqual(created.body);

    const list = await t
      .http()
      .get(`${V1}/${c.path}?${c.listFilter(ids)}`)
      .expect(200);
    expect(list.body.items.map((item: { id: string }) => item.id)).toContain(id);
    expect(list.body).toMatchObject({ page: 1, pageSize: 25 });

    const updated = await t.http().patch(`${V1}/${c.path}/${id}`).send(c.update).expect(200);
    expect(updated.body).toMatchObject(c.update);
    expect(updated.body.code).toBe(created.body.code);

    // The new unit has no children, so it can be deleted; deleted units disappear.
    await t.http().delete(`${V1}/${c.path}/${id}`).expect(204);
    await t.http().get(`${V1}/${c.path}/${id}`).expect(404);
    const after = await t
      .http()
      .get(`${V1}/${c.path}?${c.listFilter(ids)}`)
      .expect(200);
    expect(after.body.items.map((item: { id: string }) => item.id)).not.toContain(id);
  });

  it('soft delete keeps the row with deleted_at set', async () => {
    const department = await fx.catalogDepartment((await fx.organization()).id);
    await t.http().delete(`${V1}/departments/${department.id}`).expect(204);
    const row = await t.prisma.department.findUnique({ where: { id: department.id } });
    expect(row?.deletedAt).toBeInstanceOf(Date);
  });

  it('second delete of the same unit is a 404', async () => {
    const department = await fx.catalogDepartment((await fx.organization()).id);
    await t.http().delete(`${V1}/departments/${department.id}`).expect(204);
    const res = await t.http().delete(`${V1}/departments/${department.id}`).expect(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });

  it('lists paginate, sort, search and filter by status', async () => {
    const org = await fx.organization();
    for (const code of ['C', 'A', 'B']) {
      await fx.division(org.id, { code, name: `Division ${code}` });
    }
    const inactive = await fx.division(org.id, { code: 'Z', name: 'Zulu' });
    await t.http().patch(`${V1}/divisions/${inactive.id}`).send({ status: 'INACTIVE' }).expect(200);

    const page1 = await t
      .http()
      .get(`${V1}/divisions?organizationId=${org.id}&sort=code&pageSize=2`)
      .expect(200);
    expect(page1.body.total).toBe(4);
    expect(page1.body.items.map((d: { code: string }) => d.code)).toEqual(['A', 'B']);

    const page2 = await t
      .http()
      .get(`${V1}/divisions?organizationId=${org.id}&sort=code&pageSize=2&page=2&order=desc`)
      .expect(200);
    expect(page2.body.items.map((d: { code: string }) => d.code)).toEqual(['B', 'A']);

    const active = await t
      .http()
      .get(`${V1}/divisions?organizationId=${org.id}&status=ACTIVE`)
      .expect(200);
    expect(active.body.total).toBe(3);

    const search = await t.http().get(`${V1}/divisions?search=zul`).expect(200);
    expect(search.body.items.map((d: { code: string }) => d.code)).toEqual(['Z']);
  });

  it('properties can be filtered by HUB', async () => {
    const { organization, division, property } = await fx.chain();
    const other = await fx.property(division.id);
    const hub = await fx.hub(organization.id);
    await t
      .http()
      .put(`${V1}/hubs/${hub.id}/properties`)
      .send({ propertyIds: [property.id] })
      .expect(200);

    const res = await t.http().get(`${V1}/properties?hubId=${hub.id}`).expect(200);
    expect(res.body.items.map((f: { id: string }) => f.id)).toEqual([property.id]);
    expect(res.body.items.map((f: { id: string }) => f.id)).not.toContain(other.id);
  });

  it('unknown id is a 404 with the standard body', async () => {
    const res = await t
      .http()
      .get(`${V1}/properties/0190a000-0000-7000-8000-000000000000`)
      .expect(404);
    expect(res.body).toEqual({
      code: 'NOT_FOUND',
      message: expect.any(String),
      details: { entity: 'Property', id: '0190a000-0000-7000-8000-000000000000' },
    });
  });
});
