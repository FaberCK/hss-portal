import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  type AdminScopeType,
  type CreateUserInput,
  ErrorCode,
  type UpdateUserInput,
} from '@portal/shared';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { AppException, unprocessable } from '../../common/errors/app.exception.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type PrismaTx } from '../../prisma/prisma.service.js';
import { RedisService } from '../../redis/redis.module.js';

/** Entities whose access depends on the caller's management scope. */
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
 * Model (plan.md section 3, Decision log 2026-12-03):
 *  - SUPER_ADMIN manages everything.
 *  - ADMIN manages the union of the properties assigned directly and the properties of
 *    the HUBs assigned to them (`admin_scopes`), always within their own organization.
 *    From that follow: departments of those properties (read + write), divisions that
 *    contain one of them (read), the assigned HUBs (read), and users with a membership in
 *    a department of a managed property (read; write only for USER accounts, so an Admin
 *    can never act on another Admin or a Super Admin).
 *  - USER manages nothing.
 *
 * Two ways to apply it, both ending in a database query:
 *  - lists: services AND the `*Where(scope)` fragments below into their Prisma filters,
 *    so out-of-scope rows are never loaded (plan.md section 7.7);
 *  - single entities: `ScopeGuard` calls {@link canManage} before the handler runs.
 *
 * Caching: an ADMIN's property/HUB ids are cached in Redis per user. Instead of tracking
 * which users a structural change affects, every change that can alter any scope (admin
 * scope edits, HUB membership edits, deleting a property or HUB, role changes) bumps one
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
        { departmentIds: [] },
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

  /** Departments of managed properties. */
  departmentWhere(scope: AccessScope): Prisma.DepartmentWhereInput {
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
        some: { department: { deletedAt: null, propertyId: { in: scope.propertyIds } } },
      },
    };
  }

  /** Memberships the caller can see and change (in departments of managed properties). */
  membershipWhere(scope: AccessScope): Prisma.UserDepartmentMembershipWhereInput {
    if (scope.all) return {};
    return { department: { propertyId: { in: scope.propertyIds } } };
  }

  // --- Internals -----------------------------------------------------------------------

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
