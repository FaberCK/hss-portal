import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  type AdminScopeType,
  type CreateUserInput,
  ErrorCode,
  type GrantScopeType,
  type MeAccess,
  type UpdateUserInput,
} from '@portal/shared';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { AppException, unprocessable } from '../../common/errors/app.exception.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type PrismaTx } from '../../prisma/prisma.service.js';
import { RedisService } from '../../redis/redis.module.js';

/**
 * Entities whose access depends on the caller's management scope. `DEPARTMENT` is a
 * catalog department (`/departments/:id`, Phase 6a); departments at properties are
 * addressed through their property.
 */
export type ScopedEntity = 'ORGANIZATION' | 'DIVISION' | 'PROPERTY' | 'DEPARTMENT' | 'HUB' | 'USER';

/** `read` for GET/HEAD requests, `write` for everything that changes data. */
export type AccessMode = 'read' | 'write';

/**
 * What a caller may manage, resolved once per request.
 *
 * - `all`: SUPER_ADMIN; nothing is filtered.
 * - otherwise: the properties the caller manages (ADMIN: direct + via HUBs; USER: none)
 *   and the HUBs assigned to them directly. Everything else an ADMIN can see is derived
 *   from these two lists (divisions containing a managed property, departments of managed
 *   properties, users with a membership in such a department).
 */
export type AccessScope =
  | { all: true }
  | { all: false; organizationId: string | null; propertyIds: string[]; hubIds: string[] };

/** A unit addressed by a subsystem request, for permission checks. */
export interface GrantTarget {
  type: GrantScopeType;
  id: string;
}

/** One live grant with its role's permissions (cached per user). */
export interface EffectiveGrant {
  subsystemKey: string;
  roleCode: string;
  scopeType: GrantScopeType;
  scopeId: string;
  permissions: string[];
  /** ISO date-time or null; checked on every evaluation, so expiry needs no invalidation. */
  expiresAt: string | null;
}

/** The cached part of an ADMIN's scope. */
interface CachedScope {
  propertyIds: string[];
  hubIds: string[];
}

/**
 * Fields an ADMIN may change with `PATCH` on an entity they manage. Entities not listed
 * have no extra restriction beyond the scope check. Properties: an Admin edits the data
 * of their own properties (plan.md section 3) but not the code (an integration key) nor
 * the status (activation follows the structure, which only Super Admins manage).
 */
const ADMIN_EDITABLE_FIELDS: Partial<Record<ScopedEntity, readonly string[]>> = {
  PROPERTY: ['name', 'address'],
};

/** Redis key of the global scope generation (see {@link AccessService.invalidate}). */
const GENERATION_KEY = 'access:generation';
/** Upper bound on staleness if an invalidation is ever lost (e.g. Redis briefly down). */
const CACHE_TTL_SECONDS = 300;
/** Never matches a row; used for callers without an organization. */
const NO_ID = '00000000-0000-0000-0000-000000000000';

/**
 * The single place for permission logic at portal level (plan.md section 7.4).
 *
 * Model (plan.md section 3, Decision log 2026-12-03 and 2026-12-05):
 *  - SUPER_ADMIN manages everything.
 *  - ADMIN manages the union of the properties assigned directly and the properties of
 *    the HUBs assigned to them (`admin_scopes`), always within their own organization.
 *    From that follow: the departments assigned to those properties (`property_departments`:
 *    the Admin chooses which catalog departments a property has), the department catalog
 *    of their organization (read only; Super Admins maintain it), divisions that contain
 *    a managed property (read), the assigned HUBs (read), and users with a membership in
 *    a department of a managed property (read; write only for USER accounts, so an Admin
 *    can never act on another Admin or a Super Admin).
 *  - USER manages nothing.
 *
 * Two ways to apply it, both ending in a database query:
 *  - lists: services AND the `*Where(scope)` fragments below into their Prisma filters,
 *    so out-of-scope rows are never loaded (plan.md section 7.7);
 *  - single entities: `ScopeGuard` calls {@link canManage} before the handler runs.
 *
 * Subsystem permissions (plan.md section 7.2): `hasPermission` evaluates a user's grants
 * with downward inheritance; there is no role-based bypass, so even a Super Admin needs a
 * grant to use a subsystem (section 15 q5).
 *
 * Caching: an ADMIN's property/HUB ids and every user's effective grants are cached in
 * Redis per user. Instead of tracking
 * which users a structural change affects, every change that can alter any scope or grant
 * (admin scope edits, HUB membership edits, deleting a unit, role changes, grant edits,
 * subsystem status changes and manifest synchronization) bumps one
 * global generation number that is part of the cache key, so all cached scopes become
 * unreachable at once. Such changes are rare and recomputing is two small queries.
 * Services call {@link invalidate} after their transaction commits; a reader that raced
 * with the commit can only have written under the old generation, which nobody reads.
 */
@Injectable()
export class AccessService {
  private readonly logger = new Logger(AccessService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  // --- Scope resolution ------------------------------------------------------------

  /**
   * Resolves what the caller manages.
   * @param user The signed-in caller.
   */
  async scopeOf(user: AuthenticatedUser): Promise<AccessScope> {
    if (user.globalRole === 'SUPER_ADMIN') return { all: true };
    if (user.globalRole !== 'ADMIN' || !user.organizationId) {
      return { all: false, organizationId: user.organizationId, propertyIds: [], hubIds: [] };
    }
    const cached = await this.cachedScope(user.id, user.organizationId);
    return { all: false, organizationId: user.organizationId, ...cached };
  }

  /**
   * Properties managed by the caller (plan.md section 7.4), or `'ALL'` for a Super Admin.
   * @param user The signed-in caller.
   */
  async getManagedPropertyIds(user: AuthenticatedUser): Promise<string[] | 'ALL'> {
    const scope = await this.scopeOf(user);
    return scope.all ? 'ALL' : scope.propertyIds;
  }

  /**
   * Expands one scope entry into the live (non-deleted) properties it covers.
   * @param scopeType `PROPERTY` or `HUB`.
   * @param scopeId Id of the property or HUB.
   * @param db Client to use (a transaction client inside a write).
   */
  async resolveScopeProperties(
    scopeType: AdminScopeType,
    scopeId: string,
    db: PrismaTx | PrismaService = this.prisma,
  ): Promise<string[]> {
    const rows = await db.property.findMany({
      where:
        scopeType === 'PROPERTY'
          ? { id: scopeId, deletedAt: null }
          : { deletedAt: null, hubs: { some: { hubId: scopeId, hub: { deletedAt: null } } } },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((row) => row.id);
  }

  /**
   * Makes every cached scope stale. Call after a commit that changed admin scopes, HUB
   * memberships, a user's role, or deleted a property/HUB.
   */
  async invalidate(): Promise<void> {
    try {
      await this.redis.incr(GENERATION_KEY);
    } catch (error) {
      // The TTL bounds how long a stale scope can live; the write itself has succeeded.
      this.logger.warn(`Could not invalidate access cache: ${String(error)}`);
    }
  }

  // --- Single-entity checks (used by ScopeGuard) ------------------------------------

  /**
   * Whether the caller may read or change one entity. Missing and deleted entities count
   * as "not manageable" for Admins; for Super Admins existence is left to the service
   * (which answers 404), so this returns `true`.
   * @param user The signed-in caller.
   * @param entity Kind of entity.
   * @param id Its id (a valid UUID; ScopeGuard checks the format first).
   * @param mode `read` or `write`.
   */
  async canManage(
    user: AuthenticatedUser,
    entity: ScopedEntity,
    id: string,
    mode: AccessMode,
  ): Promise<boolean> {
    const scope = await this.scopeOf(user);
    if (scope.all) return true;

    switch (entity) {
      case 'ORGANIZATION':
        // Organizations are Super Admin territory; Admins see theirs only via the tree.
        return false;
      case 'PROPERTY':
        return scope.propertyIds.includes(id);
      case 'HUB':
        // HUBs are created and edited by Super Admins; an Admin reads the ones assigned.
        return mode === 'read' && scope.hubIds.includes(id);
      case 'DIVISION':
        if (mode === 'write') return false;
        return (
          (await this.prisma.division.count({
            where: { AND: [{ id, deletedAt: null }, this.divisionWhere(scope)] },
          })) > 0
        );
      case 'DEPARTMENT':
        // The catalog is shared by the whole organization: Admins read it to choose
        // departments for their properties, but only Super Admins change it.
        if (mode === 'write') return false;
        return (
          (await this.prisma.department.count({
            where: { AND: [{ id, deletedAt: null }, this.departmentWhere(scope)] },
          })) > 0
        );
      case 'USER':
        return (
          (await this.prisma.user.count({
            where: {
              AND: [
                { id, deletedAt: null },
                this.userWhere(scope),
                // Admins may change USER accounts only, never another administrator.
                mode === 'write' ? { globalRole: 'USER' } : {},
              ],
            },
          })) > 0
        );
    }
  }

  /**
   * Rejects fields an ADMIN may not change on an entity (see `ADMIN_EDITABLE_FIELDS`).
   * Super Admins are not restricted.
   * @param user The signed-in caller.
   * @param entity Entity being patched.
   * @param body Raw request body.
   * @throws 403 `FORBIDDEN` naming the refused fields.
   */
  assertEditableFields(user: AuthenticatedUser, entity: ScopedEntity, body: unknown): void {
    if (user.globalRole === 'SUPER_ADMIN') return;
    const allowed = ADMIN_EDITABLE_FIELDS[entity];
    if (!allowed || typeof body !== 'object' || body === null) return;
    const refused = Object.keys(body).filter((key) => !allowed.includes(key));
    if (refused.length > 0) {
      throw forbidden('These fields can only be changed by a Super Admin', { fields: refused });
    }
  }

  // --- User management rules ---------------------------------------------------------

  /**
   * Checks an ADMIN's `POST /users` against their powers: USER accounts only, in their
   * own organization, with at least one membership (which must lie in their scope; that
   * part is checked with the memberships themselves). Without a membership the new
   * account would immediately fall out of the Admin's scope.
   * @param actor The signed-in caller.
   * @param input Validated request body.
   */
  assertMayCreateUser(actor: AuthenticatedUser, input: CreateUserInput): void {
    if (actor.globalRole === 'SUPER_ADMIN') return;
    if (input.globalRole !== 'USER') {
      throw forbidden('Admins can only create USER accounts', { globalRole: input.globalRole });
    }
    if (!actor.organizationId || input.organizationId !== actor.organizationId) {
      throw forbidden('Admins can only create users in their own organization');
    }
    if (!input.memberships?.length) {
      throw unprocessable(
        ErrorCode.USER_MEMBERSHIP_INVALID,
        'Admins must give at least one membership in their properties',
        { propertyDepartmentIds: [] },
      );
    }
  }

  /**
   * Checks an ADMIN's `PATCH /users/:id`: Admins never change roles (plan.md section 3).
   * @param actor The signed-in caller.
   * @param input Validated request body.
   */
  assertMayUpdateUser(actor: AuthenticatedUser, input: UpdateUserInput): void {
    if (actor.globalRole === 'SUPER_ADMIN') return;
    if (input.globalRole !== undefined && input.globalRole !== 'USER') {
      throw forbidden('Admins cannot assign roles', { globalRole: input.globalRole });
    }
  }

  // --- Query fragments for lists -------------------------------------------------------
  // Each returns a condition to AND with the list's own filters; `{}` for Super Admins.

  /** Organizations visible to the caller (Admins: their own). */
  organizationWhere(scope: AccessScope): Prisma.OrganizationWhereInput {
    if (scope.all) return {};
    return { id: scope.organizationId ?? NO_ID };
  }

  /** Divisions containing at least one managed property. */
  divisionWhere(scope: AccessScope): Prisma.DivisionWhereInput {
    if (scope.all) return {};
    return { properties: { some: { id: { in: scope.propertyIds }, deletedAt: null } } };
  }

  /** Managed properties. */
  propertyWhere(scope: AccessScope): Prisma.PropertyWhereInput {
    if (scope.all) return {};
    return { id: { in: scope.propertyIds } };
  }

  /** Catalog departments of the caller's organization (read-only for Admins). */
  departmentWhere(scope: AccessScope): Prisma.DepartmentWhereInput {
    if (scope.all) return {};
    return { organizationId: scope.organizationId ?? NO_ID };
  }

  /** Departments assigned to managed properties (the units Admins manage members of). */
  propertyDepartmentWhere(scope: AccessScope): Prisma.PropertyDepartmentWhereInput {
    if (scope.all) return {};
    return { propertyId: { in: scope.propertyIds } };
  }

  /** HUBs assigned to the caller. */
  hubWhere(scope: AccessScope): Prisma.HubWhereInput {
    if (scope.all) return {};
    return { id: { in: scope.hubIds } };
  }

  /** Users with a membership in a live department of a managed property. */
  userWhere(scope: AccessScope): Prisma.UserWhereInput {
    if (scope.all) return {};
    return {
      memberships: {
        some: {
          propertyDepartment: { deletedAt: null, propertyId: { in: scope.propertyIds } },
        },
      },
    };
  }

  /** Memberships the caller can see and change (in departments of managed properties). */
  membershipWhere(scope: AccessScope): Prisma.UserDepartmentMembershipWhereInput {
    if (scope.all) return {};
    return { propertyDepartment: { propertyId: { in: scope.propertyIds } } };
  }

  /**
   * Audit entries the caller may read (plan.md section 10: "ADMIN: own scope only").
   *
   * Audit rows only carry `entityType` + `entityId` (no foreign keys, entities may be
   * gone), so the scope is expanded into id lists here:
   *  - the caller's own actions, wherever they happened;
   *  - managed properties and assigned HUBs;
   *  - departments: entries about departments at managed properties (including removed
   *    ones; ids from before Phase 6a point at those assignments) and about the catalog
   *    departments currently assigned to managed properties;
   *  - users currently in scope (see {@link userWhere}).
   * Organization, division and subsystem events are wider than any Admin scope. Scope is
   * evaluated now, not at the time of the event: a property leaving the scope takes its
   * history with it.
   * @param scope The caller's scope.
   * @param actorId The caller's user id.
   */
  async auditLogWhere(scope: AccessScope, actorId: string): Promise<Prisma.AuditLogWhereInput> {
    if (scope.all) return {};
    const [assignments, users] = await Promise.all([
      this.prisma.propertyDepartment.findMany({
        where: { propertyId: { in: scope.propertyIds } },
        select: { id: true, departmentId: true, deletedAt: true },
      }),
      this.prisma.user.findMany({ where: this.userWhere(scope), select: { id: true } }),
    ]);
    const departmentIds = [
      ...assignments.map((a) => a.id),
      ...new Set(assignments.filter((a) => a.deletedAt === null).map((a) => a.departmentId)),
    ];
    return {
      OR: [
        { actorUserId: actorId },
        { entityType: 'PROPERTY', entityId: { in: scope.propertyIds } },
        { entityType: 'HUB', entityId: { in: scope.hubIds } },
        { entityType: 'DEPARTMENT', entityId: { in: departmentIds } },
        { entityType: 'USER', entityId: { in: users.map((u) => u.id) } },
      ],
    };
  }

  // --- Subsystem permissions --------------------------------------------------------------

  /**
   * Whether the user holds `permissionCode` in the subsystem (plan.md section 7.4).
   *
   * Without a target: whether any live grant gives the permission somewhere (for routes
   * that are not about one unit). With a target: whether a live grant gives it on a unit
   * that covers the target. Coverage works downwards (section 6.3): the target itself, its
   * property, division and organization, and every HUB containing its property. A grant on
   * a department covers that department only. Missing or deleted targets are covered by
   * nothing.
   * @param user The signed-in caller.
   * @param subsystemKey Subsystem key.
   * @param permissionCode Permission code from the subsystem's manifest.
   * @param target Unit the request is about, if any.
   */
  async hasPermission(
    user: AuthenticatedUser,
    subsystemKey: string,
    permissionCode: string,
    target?: GrantTarget,
  ): Promise<boolean> {
    const now = Date.now();
    const grants = (await this.effectiveGrants(user.id)).filter(
      (g) =>
        g.subsystemKey === subsystemKey &&
        g.permissions.includes(permissionCode) &&
        (g.expiresAt === null || Date.parse(g.expiresAt) > now),
    );
    if (grants.length === 0) return false;
    if (!target) return true;
    const covering = await this.coveringUnits(target);
    return grants.some((g) => covering.has(`${g.scopeType}:${g.scopeId}`));
  }

  /**
   * Everything the user may do, for `GET /me/access` (plan.md section 7.4): the portal
   * administration scope and every active subsystem with at least one live grant.
   * @param user The signed-in caller.
   */
  async getEffectiveAccess(user: AuthenticatedUser): Promise<MeAccess> {
    const scope = await this.scopeOf(user);
    const now = Date.now();
    const grants = (await this.effectiveGrants(user.id)).filter(
      (g) => g.expiresAt === null || Date.parse(g.expiresAt) > now,
    );
    const keys = [...new Set(grants.map((g) => g.subsystemKey))];
    const subsystems = await this.prisma.subsystem.findMany({
      where: { key: { in: keys }, status: 'ACTIVE', registered: true },
      orderBy: { key: 'asc' },
    });
    return {
      globalRole: user.globalRole,
      management: scope.all
        ? { all: true, propertyIds: [], hubIds: [] }
        : { all: false, propertyIds: scope.propertyIds, hubIds: scope.hubIds },
      subsystems: subsystems.map((subsystem) => {
        const own = grants.filter((g) => g.subsystemKey === subsystem.key);
        return {
          key: subsystem.key,
          nameKey: subsystem.nameKey,
          descriptionKey: subsystem.descriptionKey,
          icon: subsystem.icon,
          basePath: subsystem.basePath,
          permissions: [...new Set(own.flatMap((g) => g.permissions))].sort(),
          grants: own.map(({ roleCode, scopeType, scopeId, permissions, expiresAt }) => ({
            roleCode,
            scopeType,
            scopeId,
            permissions,
            expiresAt,
          })),
        };
      }),
    };
  }

  /**
   * Grants the caller can see and change on other users: all for Super Admins; for
   * Admins, grants on units inside their scope (their properties, their departments, their
   * HUBs). Grants on organizations and divisions are wider than any Admin scope.
   * @param scope The caller's scope.
   */
  async grantWhere(scope: AccessScope): Promise<Prisma.UserSubsystemGrantWhereInput> {
    if (scope.all) return {};
    const departments = await this.prisma.propertyDepartment.findMany({
      where: { propertyId: { in: scope.propertyIds }, deletedAt: null },
      select: { id: true },
    });
    return {
      OR: [
        { scopeType: 'PROPERTY', scopeId: { in: scope.propertyIds } },
        { scopeType: 'HUB', scopeId: { in: scope.hubIds } },
        { scopeType: 'DEPARTMENT', scopeId: { in: departments.map((d) => d.id) } },
      ],
    };
  }

  /**
   * Whether a unit lies inside the caller's scope as a grant target (see {@link grantWhere}).
   * @param scope The caller's scope.
   * @param type Unit level.
   * @param id Unit id.
   * @param propertyId For departments: the department's property.
   */
  isGrantUnitInScope(
    scope: AccessScope,
    type: GrantScopeType,
    id: string,
    propertyId?: string,
  ): boolean {
    if (scope.all) return true;
    switch (type) {
      case 'PROPERTY':
        return scope.propertyIds.includes(id);
      case 'HUB':
        return scope.hubIds.includes(id);
      case 'DEPARTMENT':
        return propertyId !== undefined && scope.propertyIds.includes(propertyId);
      default:
        return false;
    }
  }

  // --- Internals -----------------------------------------------------------------------

  /** The user's grants in active, registered subsystems, from Redis or the database. */
  private async effectiveGrants(userId: string): Promise<EffectiveGrant[]> {
    let key: string | undefined;
    try {
      const generation = (await this.redis.get(GENERATION_KEY)) ?? '0';
      key = `access:grants:${generation}:${userId}`;
      const hit = await this.redis.get(key);
      if (hit) return JSON.parse(hit) as EffectiveGrant[];
    } catch (error) {
      this.logger.warn(`Access cache unavailable: ${String(error)}`);
      key = undefined;
    }
    const rows = await this.prisma.userSubsystemGrant.findMany({
      where: { userId, subsystem: { status: 'ACTIVE', registered: true } },
      include: {
        subsystem: { select: { key: true } },
        role: {
          select: {
            code: true,
            permissions: { select: { permission: { select: { code: true } } } },
          },
        },
      },
      orderBy: [{ subsystemId: 'asc' }, { grantedAt: 'asc' }],
    });
    const grants: EffectiveGrant[] = rows.map((row) => ({
      subsystemKey: row.subsystem.key,
      roleCode: row.role.code,
      scopeType: row.scopeType,
      scopeId: row.scopeId,
      permissions: row.role.permissions.map((p) => p.permission.code).sort(),
      expiresAt: row.expiresAt?.toISOString() ?? null,
    }));
    if (key) {
      await this.redis
        .set(key, JSON.stringify(grants), 'EX', CACHE_TTL_SECONDS)
        .catch((error: unknown) => this.logger.warn(`Access cache write failed: ${String(error)}`));
    }
    return grants;
  }

  /**
   * Units whose grants cover `target` (as `TYPE:id` keys): the target, its ancestors in
   * the tree, and the HUBs of its property. Deleted units cover nothing.
   */
  private async coveringUnits(target: GrantTarget): Promise<Set<string>> {
    const units = new Set<string>();
    const addProperty = async (propertyId: string): Promise<boolean> => {
      const property = await this.prisma.property.findFirst({
        where: { id: propertyId, deletedAt: null },
        select: {
          organizationId: true,
          divisionId: true,
          hubs: { where: { hub: { deletedAt: null } }, select: { hubId: true } },
        },
      });
      if (!property) return false;
      units.add(`PROPERTY:${propertyId}`);
      units.add(`DIVISION:${property.divisionId}`);
      units.add(`ORGANIZATION:${property.organizationId}`);
      property.hubs.forEach((link) => units.add(`HUB:${link.hubId}`));
      return true;
    };

    switch (target.type) {
      case 'ORGANIZATION': {
        const live = await this.prisma.organization.count({
          where: { id: target.id, deletedAt: null },
        });
        if (live) units.add(`ORGANIZATION:${target.id}`);
        break;
      }
      case 'DIVISION': {
        const division = await this.prisma.division.findFirst({
          where: { id: target.id, deletedAt: null },
          select: { organizationId: true },
        });
        if (division) {
          units.add(`DIVISION:${target.id}`);
          units.add(`ORGANIZATION:${division.organizationId}`);
        }
        break;
      }
      case 'HUB': {
        const hub = await this.prisma.hub.findFirst({
          where: { id: target.id, deletedAt: null },
          select: { organizationId: true },
        });
        if (hub) {
          units.add(`HUB:${target.id}`);
          units.add(`ORGANIZATION:${hub.organizationId}`);
        }
        break;
      }
      case 'PROPERTY':
        await addProperty(target.id);
        break;
      case 'DEPARTMENT': {
        // A department target is a department at a property; removing it from the
        // property, or deleting the catalog department, ends every grant's coverage.
        const department = await this.prisma.propertyDepartment.findFirst({
          where: { id: target.id, deletedAt: null, department: { deletedAt: null } },
          select: { propertyId: true },
        });
        if (department && (await addProperty(department.propertyId))) {
          units.add(`DEPARTMENT:${target.id}`);
        }
        break;
      }
    }
    return units;
  }

  /** Reads an ADMIN's scope from Redis, computing and storing it on a miss. */
  private async cachedScope(userId: string, organizationId: string): Promise<CachedScope> {
    let key: string | undefined;
    try {
      const generation = (await this.redis.get(GENERATION_KEY)) ?? '0';
      key = `access:scope:${generation}:${userId}`;
      const hit = await this.redis.get(key);
      if (hit) return JSON.parse(hit) as CachedScope;
    } catch (error) {
      // Redis is an optimization here: fall back to the database.
      this.logger.warn(`Access cache unavailable: ${String(error)}`);
      key = undefined;
    }
    const scope = await this.computeScope(userId, organizationId);
    if (key) {
      await this.redis
        .set(key, JSON.stringify(scope), 'EX', CACHE_TTL_SECONDS)
        .catch((error: unknown) => this.logger.warn(`Access cache write failed: ${String(error)}`));
    }
    return scope;
  }

  /**
   * Computes an ADMIN's properties and HUBs from `admin_scopes`. Deleted units and units
   * of other organizations never count, even if a stale scope row points at them.
   */
  private async computeScope(userId: string, organizationId: string): Promise<CachedScope> {
    const rows = await this.prisma.adminScope.findMany({ where: { userId } });
    const directIds = rows.filter((r) => r.scopeType === 'PROPERTY').map((r) => r.scopeId);
    const hubs = await this.prisma.hub.findMany({
      where: {
        id: { in: rows.filter((r) => r.scopeType === 'HUB').map((r) => r.scopeId) },
        organizationId,
        deletedAt: null,
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    const hubIds = hubs.map((hub) => hub.id);
    const properties = await this.prisma.property.findMany({
      where: {
        organizationId,
        deletedAt: null,
        OR: [{ id: { in: directIds } }, { hubs: { some: { hubId: { in: hubIds } } } }],
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return { propertyIds: properties.map((p) => p.id), hubIds };
  }
}

/** 403 `FORBIDDEN` with an optional explanation for developers. */
function forbidden(message: string, details?: Record<string, unknown>): AppException {
  return new AppException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, message, details);
}
