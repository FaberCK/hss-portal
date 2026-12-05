import { type Agent, createUser, signIn, signInAsSuperAdmin, type TestApp } from './app.js';
import { OrgFixtures } from './org-fixtures.js';

/** Ids of one unit. */
type Unit = { id: string };
/** A department at a property: the assignment `id` and its catalog `departmentId`. */
type DepartmentUnit = Unit & { departmentId: string; propertyId: string };

/**
 * A small but complete world for authorization tests:
 *
 * ```
 * Organization A
 *   Division D1: property P1 (department dep1), property P2 (dep2)
 *   (each depN is a catalog department assigned to its property; the unit is the
 *   assignment, and `depN.departmentId` the catalog entry)
 *   Division D2: property P3 (dep3)
 *   HUB H1 = { P2 }
 * Organization B
 *   Division DB: property PB (depB)
 * ```
 *
 * Callers: `superAdmin`; `adminProperty` (ADMIN of A, scope = property P1);
 * `adminHub` (ADMIN of A, scope = HUB H1, i.e. P2); `user` (USER of A, member of dep1).
 * Targets: `userP1` (USER in dep1), `userP3` (USER in dep3), `adminInP1` (an ADMIN who is
 * a member of dep1, so readable but not writable by `adminProperty`), `userB` (USER in depB).
 */
export interface AccessWorld {
  orgA: Unit;
  orgB: Unit;
  D1: Unit;
  D2: Unit;
  DB: Unit;
  P1: Unit;
  P2: Unit;
  P3: Unit;
  PB: Unit;
  dep1: DepartmentUnit;
  dep2: DepartmentUnit;
  dep3: DepartmentUnit;
  depB: DepartmentUnit;
  H1: Unit;
  callers: { superAdmin: Agent; adminProperty: Agent; adminHub: Agent; user: Agent };
  ids: { adminProperty: string; adminHub: string; user: string };
  userP1: Unit;
  userP3: Unit;
  adminInP1: Unit;
  userB: Unit;
  fx: OrgFixtures;
}

/** Names of the callers of an {@link AccessWorld}. */
export type Caller = keyof AccessWorld['callers'];

/**
 * Builds the {@link AccessWorld}. Structure goes through the API (as a Super Admin);
 * users, memberships and scopes are inserted directly, since those endpoints are what
 * the tests exercise.
 * @param t Booted test app, freshly reset.
 */
export async function buildAccessWorld(t: TestApp): Promise<AccessWorld> {
  const superAdmin = (await signInAsSuperAdmin(t)).agent;
  const fx = new OrgFixtures(t);

  const orgA = await fx.organization();
  const orgB = await fx.organization();
  const D1 = await fx.division(orgA.id);
  const D2 = await fx.division(orgA.id);
  const DB = await fx.division(orgB.id);
  const P1 = await fx.property(D1.id);
  const P2 = await fx.property(D1.id);
  const P3 = await fx.property(D2.id);
  const PB = await fx.property(DB.id);
  const dep1 = await fx.department(P1.id);
  const dep2 = await fx.department(P2.id);
  const dep3 = await fx.department(P3.id);
  const depB = await fx.department(PB.id);
  const H1 = await fx.hub(orgA.id);
  await t
    .http()
    .put(`/api/v1/hubs/${H1.id}/properties`)
    .send({ propertyIds: [P2.id] })
    .expect(200);

  const member = async (
    role: 'USER' | 'ADMIN',
    organizationId: string,
    propertyDepartmentId: string,
  ) => {
    const created = await createUser(t, { globalRole: role, organizationId });
    await t.prisma.userDepartmentMembership.create({
      data: { userId: created.id, propertyDepartmentId },
    });
    return created;
  };
  const adminProperty = await createUser(t, { globalRole: 'ADMIN', organizationId: orgA.id });
  const adminHub = await createUser(t, { globalRole: 'ADMIN', organizationId: orgA.id });
  await t.prisma.adminScope.createMany({
    data: [
      { userId: adminProperty.id, scopeType: 'PROPERTY', scopeId: P1.id },
      { userId: adminHub.id, scopeType: 'HUB', scopeId: H1.id },
    ],
  });
  const user = await member('USER', orgA.id, dep1.id);
  const userP1 = await member('USER', orgA.id, dep1.id);
  const userP3 = await member('USER', orgA.id, dep3.id);
  const adminInP1 = await member('ADMIN', orgA.id, dep1.id);
  const userB = await member('USER', orgB.id, depB.id);

  return {
    orgA,
    orgB,
    D1,
    D2,
    DB,
    P1,
    P2,
    P3,
    PB,
    dep1,
    dep2,
    dep3,
    depB,
    H1,
    callers: {
      superAdmin,
      adminProperty: await signIn(t, adminProperty.email, adminProperty.password),
      adminHub: await signIn(t, adminHub.email, adminHub.password),
      user: await signIn(t, user.email, user.password),
    },
    ids: { adminProperty: adminProperty.id, adminHub: adminHub.id, user: user.id },
    userP1,
    userP3,
    adminInP1,
    userB,
    fx,
  };
}
