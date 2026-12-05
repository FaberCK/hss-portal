import { type GrantInput, type MeAccess } from '@portal/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SubsystemRegistry } from '../src/core/subsystems/subsystem-registry.js';
import { type AccessWorld, buildAccessWorld } from './support/access-world.js';
import { createTestApp, resetState, type TestApp, V1 } from './support/app.js';

type Level = GrantInput['scopeType'];

/**
 * Subsystem registry, grants and permission checks (plan.md Phase 4 acceptance): a user
 * with a grant in `demo` can call its endpoints, without one gets 403, and grants are
 * inherited downwards (organization/division/HUB/property -> departments).
 */
describe('Subsystems and grants (e2e)', () => {
  let t: TestApp;
  let w: AccessWorld;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetState(t);
    w = await buildAccessWorld(t);
  });
  afterAll(async () => {
    await t.prisma.subsystem.deleteMany({ where: { key: 'ghost' } });
    await t.app.close();
  });

  const grant = (roleCode: string, scopeType: Level, scopeId: string): GrantInput => ({
    subsystemKey: 'demo',
    roleCode,
    scopeType,
    scopeId,
  });

  /** Replaces the grants of `w.ids.user` as Super Admin. */
  const setUserGrants = async (...grants: GrantInput[]): Promise<void> => {
    const res = await w.callers.superAdmin
      .put(`${V1}/users/${w.ids.user}/subsystem-grants`)
      .send({ grants });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  };

  /** Status of `w.callers.user` reading the demo notes of a unit. */
  const userReads = async (kind: 'properties' | 'departments', id: string): Promise<number> =>
    (await w.callers.user.get(`${V1}/s/demo/${kind}/${id}`)).status;

  describe('registry', () => {
    it('synchronizes the demo manifest at startup', async () => {
      const list = await w.callers.superAdmin.get(`${V1}/subsystems`).expect(200);
      expect(list.body.items).toContainEqual({
        key: 'demo',
        nameKey: 'subsystems.demo.name',
        descriptionKey: 'subsystems.demo.description',
        icon: 'flask-conical',
        basePath: '/s/demo',
        status: 'ACTIVE',
        supportedScopes: expect.arrayContaining(['PROPERTY', 'DEPARTMENT']) as string[],
      });
      const roles = await w.callers.adminProperty.get(`${V1}/subsystems/demo/roles`).expect(200);
      expect(roles.body.items).toEqual([
        {
          code: 'editor',
          nameKey: 'subsystems.demo.roles.editor',
          isSystem: true,
          permissions: ['notes.read', 'notes.write'],
        },
        {
          code: 'viewer',
          nameKey: 'subsystems.demo.roles.viewer',
          isSystem: true,
          permissions: ['notes.read'],
        },
      ]);
      const permissions = await w.callers.superAdmin
        .get(`${V1}/subsystems/demo/permissions`)
        .expect(200);
      expect(permissions.body.items.map((p: { code: string }) => p.code)).toEqual([
        'notes.read',
        'notes.write',
      ]);
    });

    it('marks subsystems missing from the code as unregistered and hides them', async () => {
      await t.prisma.subsystem.upsert({
        where: { key: 'ghost' },
        create: {
          key: 'ghost',
          nameKey: 'subsystems.ghost.name',
          basePath: '/s/ghost',
          supportedScopes: ['PROPERTY'],
        },
        update: { registered: true },
      });
      await t.app.get(SubsystemRegistry).sync();
      const ghost = await t.prisma.subsystem.findUniqueOrThrow({ where: { key: 'ghost' } });
      expect(ghost.registered).toBe(false);
      const list = await w.callers.superAdmin.get(`${V1}/subsystems`).expect(200);
      expect(list.body.items.map((s: { key: string }) => s.key)).not.toContain('ghost');
      await w.callers.superAdmin.get(`${V1}/subsystems/ghost/roles`).expect(404);
      await w.callers.superAdmin
        .patch(`${V1}/subsystems/ghost`)
        .send({ status: 'DISABLED' })
        .expect(404);
    });

    it('an unchanged sync writes nothing', async () => {
      await t.app.get(SubsystemRegistry).sync();
      const before = await t.prisma.auditLog.count({ where: { action: 'subsystem.synced' } });
      await t.app.get(SubsystemRegistry).sync();
      const after = await t.prisma.auditLog.count({ where: { action: 'subsystem.synced' } });
      expect(after).toBe(before);
    });

    it('rejects invalid and duplicate manifests', () => {
      const registry = t.app.get(SubsystemRegistry);
      expect(() =>
        registry.register({
          key: 'demo',
          nameKey: 'subsystems.demo.name',
          basePath: '/s/demo',
          permissions: [{ code: 'a.read', nameKey: 'subsystems.demo.a' }],
          defaultRoles: [{ code: 'r', nameKey: 'subsystems.demo.r', permissions: ['a.read'] }],
          supportedScopes: ['PROPERTY'],
        }),
      ).toThrow(/registered twice/);
      expect(() =>
        registry.register({
          key: 'broken',
          nameKey: 'name',
          basePath: '/s/other',
          permissions: [],
          defaultRoles: [],
          supportedScopes: [],
        }),
      ).toThrow(/Invalid subsystem manifest/);
    });
  });

  describe('permission checks', () => {
    it('without a grant: 403 for everyone, Super Admins included', async () => {
      for (const caller of Object.values(w.callers)) {
        const res = await caller.get(`${V1}/s/demo/properties/${w.P1.id}`);
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('SUBSYSTEM_PERMISSION_DENIED');
        expect(res.body.details).toEqual({ subsystem: 'demo', permission: 'notes.read' });
      }
    });

    it('with a grant: the endpoints answer; the role limits what is allowed', async () => {
      await setUserGrants(grant('viewer', 'PROPERTY', w.P1.id));
      const read = await w.callers.user.get(`${V1}/s/demo/properties/${w.P1.id}`).expect(200);
      expect(read.body).toEqual({
        subsystem: 'demo',
        unit: { type: 'PROPERTY', id: w.P1.id },
        permission: 'notes.read',
      });
      await w.callers.user.get(`${V1}/s/demo/overview`).expect(200);
      const write = await w.callers.user
        .post(`${V1}/s/demo/properties/${w.P1.id}/notes`)
        .send({ text: 'Hello' });
      expect(write.status).toBe(403);
      expect(write.body.details).toEqual({ subsystem: 'demo', permission: 'notes.write' });

      await setUserGrants(grant('editor', 'PROPERTY', w.P1.id));
      const note = await w.callers.user
        .post(`${V1}/s/demo/properties/${w.P1.id}/notes`)
        .send({ text: 'Hello' })
        .expect(201);
      expect(note.body).toEqual({ propertyId: w.P1.id, text: 'Hello', authorId: w.ids.user });
    });

    it('a Super Admin needs a grant like anyone else', async () => {
      const superAdminId = (
        await t.prisma.user.findFirstOrThrow({ where: { globalRole: 'SUPER_ADMIN' } })
      ).id;
      await w.callers.superAdmin
        .put(`${V1}/users/${superAdminId}/subsystem-grants`)
        .send({ grants: [grant('viewer', 'ORGANIZATION', w.orgA.id)] })
        .expect(200);
      await w.callers.superAdmin.get(`${V1}/s/demo/properties/${w.P3.id}`).expect(200);
      await w.callers.superAdmin.get(`${V1}/s/demo/properties/${w.PB.id}`).expect(403);
    });

    it('rejects malformed unit ids before checking grants', async () => {
      const res = await w.callers.user.get(`${V1}/s/demo/properties/not-a-uuid`);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });

    it('a disabled subsystem refuses every request and leaves /me/access', async () => {
      await setUserGrants(grant('viewer', 'PROPERTY', w.P1.id));
      await w.callers.superAdmin
        .patch(`${V1}/subsystems/demo`)
        .send({ status: 'DISABLED' })
        .expect(200);
      const res = await w.callers.user.get(`${V1}/s/demo/properties/${w.P1.id}`);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('SUBSYSTEM_DISABLED');
      const access = await w.callers.user.get(`${V1}/me/access`).expect(200);
      expect((access.body as MeAccess).subsystems).toEqual([]);

      await w.callers.superAdmin
        .patch(`${V1}/subsystems/demo`)
        .send({ status: 'ACTIVE' })
        .expect(200);
      expect(await userReads('properties', w.P1.id)).toBe(200);
      expect(await t.prisma.auditLog.count({ where: { action: 'subsystem.updated' } })).toBe(2);
    });

    it('expired grants give nothing', async () => {
      const role = await t.prisma.subsystemRole.findFirstOrThrow({
        where: { code: 'viewer', subsystem: { key: 'demo' } },
      });
      await t.prisma.userSubsystemGrant.create({
        data: {
          userId: w.ids.user,
          subsystemId: role.subsystemId,
          roleId: role.id,
          scopeType: 'PROPERTY',
          scopeId: w.P1.id,
          expiresAt: new Date(Date.now() - 1000),
        },
      });
      expect(await userReads('properties', w.P1.id)).toBe(403);
      const access = await w.callers.user.get(`${V1}/me/access`).expect(200);
      expect((access.body as MeAccess).subsystems).toEqual([]);
    });
  });

  describe('downward inheritance', () => {
    it.each<{
      level: Level;
      unit: (w: AccessWorld) => string;
      allowed: string[];
      denied: string[];
    }>([
      {
        level: 'ORGANIZATION',
        unit: (w) => w.orgA.id,
        allowed: ['P1', 'P2', 'P3', 'dep1', 'dep2', 'dep3'],
        denied: ['PB', 'depB'],
      },
      {
        level: 'DIVISION',
        unit: (w) => w.D1.id,
        allowed: ['P1', 'P2', 'dep1', 'dep2'],
        denied: ['P3', 'dep3', 'PB'],
      },
      {
        level: 'HUB',
        unit: (w) => w.H1.id,
        allowed: ['P2', 'dep2'],
        denied: ['P1', 'dep1', 'P3'],
      },
      {
        level: 'PROPERTY',
        unit: (w) => w.P1.id,
        allowed: ['P1', 'dep1'],
        denied: ['P2', 'dep2', 'P3'],
      },
      {
        level: 'DEPARTMENT',
        unit: (w) => w.dep1.id,
        allowed: ['dep1'],
        // No upward inheritance: a department grant does not open its property.
        denied: ['P1', 'dep2'],
      },
    ])('a grant on $level covers $allowed', async ({ level, unit, allowed, denied }) => {
      await setUserGrants(grant('viewer', level, unit(w)));
      const units = w as unknown as Record<string, { id: string }>;
      const statusOf = (name: string): Promise<number> =>
        userReads(name.startsWith('dep') ? 'departments' : 'properties', units[name]!.id);
      for (const name of allowed) expect(await statusOf(name), name).toBe(200);
      for (const name of denied) expect(await statusOf(name), name).toBe(403);
    });

    it('a property removed from a HUB is no longer covered by the HUB grant', async () => {
      await setUserGrants(grant('viewer', 'HUB', w.H1.id));
      expect(await userReads('properties', w.P2.id)).toBe(200);
      await w.callers.superAdmin
        .put(`${V1}/hubs/${w.H1.id}/properties`)
        .send({ propertyIds: [] })
        .expect(200);
      expect(await userReads('properties', w.P2.id)).toBe(403);
    });

    it('removing a department from its property removes the grants on it', async () => {
      const dep = await w.fx.department(w.P1.id);
      await setUserGrants(grant('viewer', 'DEPARTMENT', dep.id));
      expect(await userReads('departments', dep.id)).toBe(200);
      await w.callers.superAdmin
        .put(`${V1}/properties/${w.P1.id}/departments`)
        .send({ departmentIds: [w.dep1.departmentId] })
        .expect(200);
      expect(await t.prisma.userSubsystemGrant.count({ where: { scopeId: dep.id } })).toBe(0);
      expect(await userReads('departments', dep.id)).toBe(403);
      const audit = await t.prisma.auditLog.findFirstOrThrow({
        where: { action: 'property.departments_replaced', entityId: w.P1.id },
        orderBy: { createdAt: 'desc' },
      });
      expect(audit.after).toMatchObject({
        removed: [dep.departmentId],
        removedGrantsFrom: [w.ids.user],
      });
    });
  });

  describe('managing grants', () => {
    it('Super Admins grant anywhere in the user organization; the change is audited', async () => {
      await setUserGrants(grant('viewer', 'DIVISION', w.D2.id), grant('editor', 'HUB', w.H1.id));
      const list = await w.callers.superAdmin
        .get(`${V1}/users/${w.ids.user}/subsystem-grants`)
        .expect(200);
      expect(list.body.items).toHaveLength(2);
      expect(list.body.items[0]).toMatchObject({
        subsystemKey: 'demo',
        grantedById: expect.any(String) as string,
        expiresAt: null,
      });
      const audit = await t.prisma.auditLog.findMany({
        where: { action: 'user.subsystem_grants_replaced', entityId: w.ids.user },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0]!.after).toMatchObject({ added: expect.any(Array) as unknown[] });

      // Same set again: nothing changes, nothing is audited.
      await setUserGrants(grant('viewer', 'DIVISION', w.D2.id), grant('editor', 'HUB', w.H1.id));
      expect(
        await t.prisma.auditLog.count({ where: { action: 'user.subsystem_grants_replaced' } }),
      ).toBe(1);
    });

    it.each<{ name: string; make: (w: AccessWorld) => GrantInput }>([
      { name: 'unknown role', make: (w) => grant('owner', 'PROPERTY', w.P1.id) },
      {
        name: 'unknown subsystem',
        make: (w) => ({ ...grant('viewer', 'PROPERTY', w.P1.id), subsystemKey: 'nope' }),
      },
      { name: 'unit of another organization', make: (w) => grant('viewer', 'PROPERTY', w.PB.id) },
      {
        name: 'missing unit',
        make: () => grant('viewer', 'PROPERTY', '0190e0b0-0000-7000-8000-000000000000'),
      },
      { name: 'unit id of another level', make: (w) => grant('viewer', 'DEPARTMENT', w.P1.id) },
      {
        name: 'expiry in the past',
        make: (w) => ({
          ...grant('viewer', 'PROPERTY', w.P1.id),
          expiresAt: '2020-01-01T00:00:00Z',
        }),
      },
    ])('rejects $name with GRANT_INVALID', async ({ make }) => {
      const res = await w.callers.superAdmin
        .put(`${V1}/users/${w.ids.user}/subsystem-grants`)
        .send({ grants: [make(w)] });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('GRANT_INVALID');
    });

    it('accepts a future expiry and reports it', async () => {
      const expiresAt = new Date(Date.now() + 86_400_000).toISOString();
      await setUserGrants({ ...grant('viewer', 'PROPERTY', w.P1.id), expiresAt });
      expect(await userReads('properties', w.P1.id)).toBe(200);
      const access = await w.callers.user.get(`${V1}/me/access`).expect(200);
      expect((access.body as MeAccess).subsystems[0]!.grants[0]!.expiresAt).toBe(expiresAt);
    });

    it('Admins grant only on units in their scope', async () => {
      const put = (grants: GrantInput[]) =>
        w.callers.adminProperty.put(`${V1}/users/${w.userP1.id}/subsystem-grants`).send({ grants });
      expect((await put([grant('viewer', 'PROPERTY', w.P1.id)])).status).toBe(200);
      expect((await put([grant('viewer', 'DEPARTMENT', w.dep1.id)])).status).toBe(200);
      for (const outside of [
        grant('viewer', 'PROPERTY', w.P2.id),
        grant('viewer', 'DEPARTMENT', w.dep2.id),
        grant('viewer', 'DIVISION', w.D1.id),
        grant('viewer', 'ORGANIZATION', w.orgA.id),
        grant('viewer', 'HUB', w.H1.id),
      ]) {
        const res = await put([outside]);
        expect(res.status, outside.scopeType).toBe(422);
        expect(res.body.code).toBe('GRANT_INVALID');
      }
      // The HUB Admin manages grants on their HUB and its properties.
      const hubUser = await w.callers.superAdmin
        .put(`${V1}/users/${w.userP1.id}/memberships`)
        .send({
          memberships: [{ propertyDepartmentId: w.dep1.id }, { propertyDepartmentId: w.dep2.id }],
        });
      expect(hubUser.status).toBe(200);
      await w.callers.adminHub
        .put(`${V1}/users/${w.userP1.id}/subsystem-grants`)
        .send({ grants: [grant('viewer', 'HUB', w.H1.id), grant('viewer', 'PROPERTY', w.P2.id)] })
        .expect(200);
    });

    it('Admins see and replace only grants in their scope; others are kept', async () => {
      await w.callers.superAdmin
        .put(`${V1}/users/${w.userP1.id}/subsystem-grants`)
        .send({
          grants: [
            grant('viewer', 'DIVISION', w.D1.id),
            grant('viewer', 'PROPERTY', w.P1.id),
            grant('editor', 'PROPERTY', w.P3.id),
          ],
        })
        .expect(200);
      const seen = await w.callers.adminProperty
        .get(`${V1}/users/${w.userP1.id}/subsystem-grants`)
        .expect(200);
      expect(seen.body.items.map((g: { scopeId: string }) => g.scopeId)).toEqual([w.P1.id]);

      await w.callers.adminProperty
        .put(`${V1}/users/${w.userP1.id}/subsystem-grants`)
        .send({ grants: [] })
        .expect(200);
      const left = await t.prisma.userSubsystemGrant.findMany({ where: { userId: w.userP1.id } });
      expect(left.map((g) => g.scopeId).sort()).toEqual([w.D1.id, w.P3.id].sort());
    });
  });

  describe('GET /me/access', () => {
    it('reports management scope and subsystem grants', async () => {
      await setUserGrants(
        grant('viewer', 'PROPERTY', w.P1.id),
        grant('editor', 'DEPARTMENT', w.dep1.id),
      );
      const user = (await w.callers.user.get(`${V1}/me/access`).expect(200)).body as MeAccess;
      expect(user.globalRole).toBe('USER');
      expect(user.management).toEqual({ all: false, propertyIds: [], hubIds: [] });
      expect(user.subsystems).toHaveLength(1);
      expect(user.subsystems[0]).toMatchObject({
        key: 'demo',
        nameKey: 'subsystems.demo.name',
        basePath: '/s/demo',
        permissions: ['notes.read', 'notes.write'],
      });
      expect(user.subsystems[0]!.grants).toEqual(
        expect.arrayContaining([
          {
            roleCode: 'viewer',
            scopeType: 'PROPERTY',
            scopeId: w.P1.id,
            permissions: ['notes.read'],
            expiresAt: null,
          },
          {
            roleCode: 'editor',
            scopeType: 'DEPARTMENT',
            scopeId: w.dep1.id,
            permissions: ['notes.read', 'notes.write'],
            expiresAt: null,
          },
        ]),
      );

      const admin = (await w.callers.adminHub.get(`${V1}/me/access`).expect(200)).body as MeAccess;
      expect(admin.management).toEqual({ all: false, propertyIds: [w.P2.id], hubIds: [w.H1.id] });
      expect(admin.subsystems).toEqual([]);
      const superAdmin = (await w.callers.superAdmin.get(`${V1}/me/access`).expect(200))
        .body as MeAccess;
      expect(superAdmin.management.all).toBe(true);
    });
  });
});
