import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAccessWorld, type AccessWorld, type Caller } from './support/access-world.js';
import { createTestApp, resetState, type TestApp, V1 } from './support/app.js';

/** Expected status per caller: [superAdmin, adminProperty, adminHub, user]. */
type Expected = [number, number, number, number];

/** One row of the matrix. */
interface Case {
  name: string;
  method: 'get' | 'post' | 'patch' | 'put' | 'delete';
  /** Path (and optional body) for a caller; may prepare data first. */
  request: (
    w: AccessWorld,
    caller: Caller,
  ) => Promise<{ path: string; body?: object }> | { path: string; body?: object };
  expected: Expected;
}

const CALLERS: Caller[] = ['superAdmin', 'adminProperty', 'adminHub', 'user'];
let seq = 0;
const code = (prefix: string): string => `${prefix}M${++seq}`;

/**
 * Role x scope matrix (plan.md Phase 3 acceptance): SUPER_ADMIN, ADMIN with a property
 * scope, ADMIN with a HUB scope, and USER against every kind of operation, on targets in
 * and out of scope. 403 = the role may never do this; 404 = the target is outside the
 * caller's scope (indistinguishable from a missing one).
 *
 * Scopes (see `AccessWorld`): adminProperty = P1; adminHub = H1 = P2.
 */
const CASES: Case[] = [
  // Organizations: Super Admin only.
  {
    name: 'list organizations',
    method: 'get',
    request: () => ({ path: '/organizations' }),
    expected: [200, 403, 403, 403],
  },
  {
    name: 'get own organization',
    method: 'get',
    request: (w) => ({ path: `/organizations/${w.orgA.id}` }),
    expected: [200, 403, 403, 403],
  },
  {
    name: 'create organization',
    method: 'post',
    request: () => ({
      path: '/organizations',
      body: { code: code('ORG'), name: 'X', defaultLocale: 'en', defaultTimezone: 'UTC' },
    }),
    expected: [201, 403, 403, 403],
  },

  // Divisions: Super Admin writes; Admins read divisions containing a managed property.
  {
    name: 'list divisions',
    method: 'get',
    request: () => ({ path: '/divisions' }),
    expected: [200, 200, 200, 403],
  },
  {
    name: 'get division with managed property',
    method: 'get',
    request: (w) => ({ path: `/divisions/${w.D1.id}` }),
    expected: [200, 200, 200, 403],
  },
  {
    name: 'get division outside scope',
    method: 'get',
    request: (w) => ({ path: `/divisions/${w.D2.id}` }),
    expected: [200, 404, 404, 403],
  },
  {
    name: 'get division of another organization',
    method: 'get',
    request: (w) => ({ path: `/divisions/${w.DB.id}` }),
    expected: [200, 404, 404, 403],
  },
  {
    name: 'create division',
    method: 'post',
    request: (w) => ({
      path: '/divisions',
      body: { organizationId: w.orgA.id, code: code('DIV'), name: 'X' },
    }),
    expected: [201, 403, 403, 403],
  },
  {
    name: 'update division',
    method: 'patch',
    request: (w) => ({ path: `/divisions/${w.D1.id}`, body: { name: 'Division one' } }),
    expected: [200, 403, 403, 403],
  },

  // Properties: Super Admin writes; Admins read and edit (name, address) their own.
  {
    name: 'list properties',
    method: 'get',
    request: () => ({ path: '/properties' }),
    expected: [200, 200, 200, 403],
  },
  {
    name: 'get P1 (direct scope)',
    method: 'get',
    request: (w) => ({ path: `/properties/${w.P1.id}` }),
    expected: [200, 200, 404, 403],
  },
  {
    name: 'get P2 (HUB scope)',
    method: 'get',
    request: (w) => ({ path: `/properties/${w.P2.id}` }),
    expected: [200, 404, 200, 403],
  },
  {
    name: 'get property of another organization',
    method: 'get',
    request: (w) => ({ path: `/properties/${w.PB.id}` }),
    expected: [200, 404, 404, 403],
  },
  {
    name: 'rename P1',
    method: 'patch',
    request: (w) => ({
      path: `/properties/${w.P1.id}`,
      body: { name: 'Property one', address: 'Main St 1' },
    }),
    expected: [200, 200, 404, 403],
  },
  {
    name: 'rename P2',
    method: 'patch',
    request: (w) => ({ path: `/properties/${w.P2.id}`, body: { name: 'Property two' } }),
    expected: [200, 404, 200, 403],
  },
  {
    name: 'change P1 code (Super Admin field)',
    method: 'patch',
    request: (w) => ({ path: `/properties/${w.P1.id}`, body: { code: 'P1CODE' } }),
    expected: [200, 403, 404, 403],
  },
  {
    name: 'create property',
    method: 'post',
    request: (w) => ({
      path: '/properties',
      body: { divisionId: w.D1.id, code: code('PROP'), name: 'X' },
    }),
    expected: [201, 403, 403, 403],
  },
  {
    name: 'delete property with departments',
    method: 'delete',
    request: (w) => ({ path: `/properties/${w.P3.id}` }),
    expected: [409, 403, 403, 403],
  },

  // Department catalog (Phase 6a): Super Admin writes; Admins read their organization's.
  {
    name: 'list departments',
    method: 'get',
    request: () => ({ path: '/departments' }),
    expected: [200, 200, 200, 403],
  },
  {
    name: 'get catalog department of own organization',
    method: 'get',
    request: (w) => ({ path: `/departments/${w.dep3.departmentId}` }),
    expected: [200, 200, 200, 403],
  },
  {
    name: 'get catalog department of another organization',
    method: 'get',
    request: (w) => ({ path: `/departments/${w.depB.departmentId}` }),
    expected: [200, 404, 404, 403],
  },
  {
    name: 'create catalog department',
    method: 'post',
    request: (w) => ({
      path: '/departments',
      body: { organizationId: w.orgA.id, code: code('DEP'), name: 'X' },
    }),
    expected: [201, 403, 403, 403],
  },
  {
    name: 'update catalog department',
    method: 'patch',
    request: (w) => ({
      path: `/departments/${w.dep2.departmentId}`,
      body: { name: 'Department two' },
    }),
    expected: [200, 403, 403, 403],
  },
  {
    name: 'delete an unused catalog department',
    method: 'delete',
    request: async (w) => ({
      path: `/departments/${(await w.fx.catalogDepartment(w.orgA.id)).id}`,
    }),
    expected: [204, 403, 403, 403],
  },
  {
    name: 'delete a catalog department used by a property',
    method: 'delete',
    request: (w) => ({ path: `/departments/${w.dep3.departmentId}` }),
    expected: [409, 403, 403, 403],
  },

  // Departments of a property: Super Admin; Admins for their own properties.
  {
    name: 'list departments of P1',
    method: 'get',
    request: (w) => ({ path: `/properties/${w.P1.id}/departments` }),
    expected: [200, 200, 404, 403],
  },
  {
    name: 'list departments of P2',
    method: 'get',
    request: (w) => ({ path: `/properties/${w.P2.id}/departments` }),
    expected: [200, 404, 200, 403],
  },
  {
    name: 'assign a department to P1',
    method: 'put',
    request: async (w) => {
      const extra = await w.fx.catalogDepartment(w.orgA.id);
      return {
        path: `/properties/${w.P1.id}/departments`,
        body: { departmentIds: [w.dep1.departmentId, extra.id] },
      };
    },
    expected: [200, 200, 404, 403],
  },
  {
    name: 'replace departments of P3 (outside both scopes)',
    method: 'put',
    request: (w) => ({
      path: `/properties/${w.P3.id}/departments`,
      body: { departmentIds: [w.dep3.departmentId] },
    }),
    expected: [200, 404, 404, 403],
  },

  // HUBs: Super Admin writes; Admins read the HUBs assigned to them.
  {
    name: 'list hubs',
    method: 'get',
    request: () => ({ path: '/hubs' }),
    expected: [200, 200, 200, 403],
  },
  {
    name: 'get H1',
    method: 'get',
    request: (w) => ({ path: `/hubs/${w.H1.id}` }),
    expected: [200, 404, 200, 403],
  },
  {
    name: 'update H1',
    method: 'patch',
    request: (w) => ({ path: `/hubs/${w.H1.id}`, body: { name: 'Hub one' } }),
    expected: [200, 403, 403, 403],
  },
  {
    name: 'replace H1 properties',
    method: 'put',
    request: (w) => ({ path: `/hubs/${w.H1.id}/properties`, body: { propertyIds: [w.P2.id] } }),
    expected: [200, 403, 403, 403],
  },
  {
    name: 'create hub',
    method: 'post',
    request: (w) => ({
      path: '/hubs',
      body: { organizationId: w.orgA.id, code: code('HUB'), name: 'X' },
    }),
    expected: [201, 403, 403, 403],
  },

  // Tree.
  {
    name: 'org tree',
    method: 'get',
    request: () => ({ path: '/org/tree' }),
    expected: [200, 200, 200, 403],
  },

  // Audit log: Super Admin and Admins (entries filtered by scope, see audit-logs e2e).
  {
    name: 'list audit entries',
    method: 'get',
    request: () => ({ path: '/audit-logs' }),
    expected: [200, 200, 200, 403],
  },

  // Users: Super Admin; Admins read users of their properties, change USER accounts only.
  {
    name: 'list users',
    method: 'get',
    request: () => ({ path: '/users' }),
    expected: [200, 200, 200, 403],
  },
  {
    name: 'get user of P1',
    method: 'get',
    request: (w) => ({ path: `/users/${w.userP1.id}` }),
    expected: [200, 200, 404, 403],
  },
  {
    name: 'get user of P3',
    method: 'get',
    request: (w) => ({ path: `/users/${w.userP3.id}` }),
    expected: [200, 404, 404, 403],
  },
  {
    name: 'get user of another organization',
    method: 'get',
    request: (w) => ({ path: `/users/${w.userB.id}` }),
    expected: [200, 404, 404, 403],
  },
  {
    name: 'get an Admin who works in P1',
    method: 'get',
    request: (w) => ({ path: `/users/${w.adminInP1.id}` }),
    expected: [200, 200, 404, 403],
  },
  {
    name: 'update user of P1',
    method: 'patch',
    request: (w) => ({ path: `/users/${w.userP1.id}`, body: { firstName: 'Ann' } }),
    expected: [200, 200, 404, 403],
  },
  {
    name: 'update an Admin who works in P1',
    method: 'patch',
    request: (w) => ({ path: `/users/${w.adminInP1.id}`, body: { firstName: 'Bob' } }),
    expected: [200, 404, 404, 403],
  },
  {
    name: 'reset password of user of P1',
    method: 'post',
    request: (w) => ({ path: `/users/${w.userP1.id}/reset-password` }),
    expected: [202, 202, 404, 403],
  },
  {
    name: 'reset password of an Admin who works in P1',
    method: 'post',
    request: (w) => ({ path: `/users/${w.adminInP1.id}/reset-password` }),
    expected: [202, 404, 404, 403],
  },
  {
    name: 'change e-mail of user of P1',
    method: 'post',
    request: (w) => ({
      path: `/users/${w.userP1.id}/email-change`,
      body: { newEmail: 'moved-p1@example.test' },
    }),
    expected: [202, 202, 404, 403],
  },
  {
    name: 'change e-mail of an Admin who works in P1',
    method: 'post',
    request: (w) => ({
      path: `/users/${w.adminInP1.id}/email-change`,
      body: { newEmail: 'moved-admin@example.test' },
    }),
    expected: [202, 404, 404, 403],
  },
  {
    name: 'get memberships of user of P1',
    method: 'get',
    request: (w) => ({ path: `/users/${w.userP1.id}/memberships` }),
    expected: [200, 200, 404, 403],
  },
  {
    name: 'get memberships of user of P3',
    method: 'get',
    request: (w) => ({ path: `/users/${w.userP3.id}/memberships` }),
    expected: [200, 404, 404, 403],
  },
  {
    name: "get an Admin's scopes",
    method: 'get',
    request: (w) => ({ path: `/users/${w.ids.adminProperty}/admin-scopes` }),
    expected: [200, 403, 403, 403],
  },
  {
    name: "replace an Admin's scopes",
    method: 'put',
    request: (w) => ({
      path: `/users/${w.ids.adminProperty}/admin-scopes`,
      body: { scopes: [{ scopeType: 'PROPERTY', scopeId: w.P1.id }] },
    }),
    expected: [200, 403, 403, 403],
  },

  // Subsystem catalog: administrators read, Super Admins switch.
  {
    name: 'list subsystems',
    method: 'get',
    request: () => ({ path: '/subsystems' }),
    expected: [200, 200, 200, 403],
  },
  {
    name: 'demo roles',
    method: 'get',
    request: () => ({ path: '/subsystems/demo/roles' }),
    expected: [200, 200, 200, 403],
  },
  {
    name: 'demo permissions',
    method: 'get',
    request: () => ({ path: '/subsystems/demo/permissions' }),
    expected: [200, 200, 200, 403],
  },
  {
    name: 'switch demo (to its current status)',
    method: 'patch',
    request: () => ({ path: '/subsystems/demo', body: { status: 'ACTIVE' } }),
    expected: [200, 403, 403, 403],
  },

  // Grants: like memberships, by user scope.
  {
    name: 'get grants of user of P1',
    method: 'get',
    request: (w) => ({ path: `/users/${w.userP1.id}/subsystem-grants` }),
    expected: [200, 200, 404, 403],
  },
  {
    name: 'get grants of user of P3',
    method: 'get',
    request: (w) => ({ path: `/users/${w.userP3.id}/subsystem-grants` }),
    expected: [200, 404, 404, 403],
  },
  {
    name: 'grant on P1 to user of P1',
    method: 'put',
    request: (w) => ({
      path: `/users/${w.userP1.id}/subsystem-grants`,
      body: {
        grants: [
          { subsystemKey: 'demo', roleCode: 'viewer', scopeType: 'PROPERTY', scopeId: w.P1.id },
        ],
      },
    }),
    expected: [200, 200, 404, 403],
  },
  {
    name: 'grant to an Admin who works in P1',
    method: 'put',
    request: (w) => ({
      path: `/users/${w.adminInP1.id}/subsystem-grants`,
      body: { grants: [] },
    }),
    expected: [200, 404, 404, 403],
  },

  // Own profile and access: everyone.
  {
    name: 'own profile',
    method: 'get',
    request: () => ({ path: '/me' }),
    expected: [200, 200, 200, 200],
  },
  {
    name: 'own access',
    method: 'get',
    request: () => ({ path: '/me/access' }),
    expected: [200, 200, 200, 200],
  },

  // Subsystem routes: grants only, portal roles give nothing (nobody here has a grant).
  {
    name: 'demo overview without grants',
    method: 'get',
    request: () => ({ path: '/s/demo/overview' }),
    expected: [403, 403, 403, 403],
  },
];

describe('Access matrix (e2e)', () => {
  let t: TestApp;
  let w: AccessWorld;

  beforeAll(async () => {
    t = await createTestApp();
    await resetState(t);
    w = await buildAccessWorld(t);
  });
  afterAll(async () => {
    await t.app.close();
  });

  it.each(CASES)('$name', async (c) => {
    const actual: number[] = [];
    for (const caller of CALLERS) {
      const { path, body } = await c.request(w, caller);
      const req = w.callers[caller][c.method](`${V1}${path}`);
      const res = body ? await req.send(body) : await req;
      actual.push(res.status);
    }
    expect(
      actual,
      `[superAdmin, adminProperty, adminHub, user] for ${c.method.toUpperCase()} ${c.name}`,
    ).toEqual(c.expected);
  });
});
