import { Injectable } from '@nestjs/common';
import {
  AuditAction,
  ErrorCode,
  type Grant,
  type GrantInput,
  type GrantList,
  type GrantScopeType,
  type ReplaceGrantsInput,
} from '@portal/shared';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { notFound, unprocessable } from '../../common/errors/app.exception.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type PrismaTx } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';

/** A unit row locked while grants on it are written. */
interface LockedUnit {
  id: string;
  organizationId: string;
  /** Departments only: their property (for the Admin scope check). */
  propertyId: string | null;
  status: string;
  deletedAt: Date | null;
}

/** Table and column names per grant level (fixed strings, never user input). */
const UNIT_TABLES: Record<GrantScopeType, { table: string; organization: string }> = {
  ORGANIZATION: { table: 'organizations', organization: 'id' },
  DIVISION: { table: 'divisions', organization: 'organization_id' },
  PROPERTY: { table: 'properties', organization: 'organization_id' },
  HUB: { table: 'hubs', organization: 'organization_id' },
  // Locked by its own query: a department unit is a department at a property (Phase 6a).
  DEPARTMENT: { table: 'property_departments', organization: 'organization_id' },
};

/** Lock order of the unit tables, so concurrent writers never wait on each other in a cycle. */
const LOCK_ORDER: GrantScopeType[] = ['ORGANIZATION', 'DIVISION', 'PROPERTY', 'HUB', 'DEPARTMENT'];

/** Grant row as loaded for listing and diffing. */
const GRANT_INCLUDE = {
  subsystem: { select: { key: true } },
  role: { select: { code: true } },
} as const;

/** Grant row with its subsystem key and role code. */
type GrantRow = Prisma.UserSubsystemGrantGetPayload<{ include: typeof GRANT_INCLUDE }>;

/** Identity of a grant (one role on one unit). */
const keyOf = (roleId: string, scopeType: string, scopeId: string): string =>
  `${roleId}|${scopeType}|${scopeId}`;

/** Maps a grant row to its API shape. */
function toGrantDto(row: GrantRow): Grant {
  return {
    subsystemKey: row.subsystem.key,
    roleCode: row.role.code,
    scopeType: row.scopeType,
    scopeId: row.scopeId,
    grantedById: row.grantedById,
    grantedAt: row.grantedAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
  };
}

/**
 * Subsystem grants of users (plan.md section 6.3): "user X has role R in subsystem Y on
 * unit Z", inherited downwards by `AccessService.hasPermission`.
 *
 * Like memberships, an Admin works on a partial view (`AccessService.grantWhere`): grants
 * on their properties, the departments of those properties and their HUBs. Grants
 * elsewhere (other properties, divisions, the organization) are invisible to them and kept
 * by a replace. Grants of subsystems the code no longer registers are hidden and kept too.
 *
 * Rules for every grant in a replace: the subsystem is registered and has the role; the
 * level is one the subsystem supports; the unit exists, is not deleted, belongs to the
 * user's organization and lies in the caller's scope; newly added grants need an ACTIVE
 * unit and a future expiry. The user row and the units are locked for the transaction,
 * so a concurrent unit deletion (which removes grants on the unit) cannot interleave.
 * The access cache is invalidated after the commit.
 */
@Injectable()
export class GrantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  /**
   * Lists the grants of a user that the caller can see.
   * @param userId Target user (scope already checked by `ScopeGuard`).
   * @param actor The signed-in caller.
   */
  async list(userId: string, actor: AuthenticatedUser): Promise<GrantList> {
    const exists = await this.prisma.user.count({ where: { id: userId, deletedAt: null } });
    if (!exists) throw notFound('User', userId);
    const rows = await this.prisma.userSubsystemGrant.findMany({
      where: await this.visibleWhere(userId, actor),
      include: GRANT_INCLUDE,
      orderBy: [{ subsystem: { key: 'asc' } }, { grantedAt: 'asc' }],
    });
    return { items: rows.map(toGrantDto) };
  }

  /**
   * Replaces the grants the caller can see with the given set.
   * @param userId Target user (scope already checked by `ScopeGuard`).
   * @param input Validated body: the complete new visible set.
   * @param actor The signed-in caller.
   */
  async replace(
    userId: string,
    input: ReplaceGrantsInput,
    actor: AuthenticatedUser,
  ): Promise<GrantList> {
    const scope = await this.access.scopeOf(actor);
    const visible = await this.visibleWhere(userId, actor);
    const changed = await this.prisma.$transaction(async (tx) => {
      const [user] = await tx.$queryRaw<Array<{ organizationId: string | null }>>`
        SELECT organization_id AS "organizationId"
        FROM users WHERE id = ${userId}::uuid AND deleted_at IS NULL FOR UPDATE`;
      if (!user) throw notFound('User', userId);

      // Resolve subsystems and roles.
      const keys = [...new Set(input.grants.map((g) => g.subsystemKey))];
      const subsystems = await tx.subsystem.findMany({
        where: { key: { in: keys }, registered: true },
        include: { roles: { select: { id: true, code: true } } },
      });
      const subsystemByKey = new Map(subsystems.map((s) => [s.key, s]));

      const units = await this.lockUnits(tx, input.grants);
      const current = await tx.userSubsystemGrant.findMany({
        where: visible,
        include: GRANT_INCLUDE,
      });
      const currentByKey = new Map(
        current.map((g) => [keyOf(g.roleId, g.scopeType, g.scopeId), g]),
      );

      const now = Date.now();
      const invalid: GrantInput[] = [];
      const requested = new Map<
        string,
        { input: GrantInput; subsystemId: string; roleId: string; expiresAt: Date | null }
      >();
      for (const grant of input.grants) {
        const subsystem = subsystemByKey.get(grant.subsystemKey);
        const role = subsystem?.roles.find((r) => r.code === grant.roleCode);
        const unit = units.get(`${grant.scopeType}:${grant.scopeId}`);
        const expiresAt = grant.expiresAt ? new Date(grant.expiresAt) : null;
        const existing = role && currentByKey.get(keyOf(role.id, grant.scopeType, grant.scopeId));
        const isNew = !existing;
        const expiryChanged =
          (existing?.expiresAt?.getTime() ?? null) !== (expiresAt?.getTime() ?? null);
        const ok =
          subsystem !== undefined &&
          role !== undefined &&
          subsystem.supportedScopes.includes(grant.scopeType) &&
          unit !== undefined &&
          unit.deletedAt === null &&
          (user.organizationId === null || unit.organizationId === user.organizationId) &&
          this.access.isGrantUnitInScope(
            scope,
            grant.scopeType,
            grant.scopeId,
            unit.propertyId ?? undefined,
          ) &&
          (!isNew || unit.status === 'ACTIVE') &&
          (expiresAt === null || !expiryChanged || expiresAt.getTime() > now);
        if (!ok || !subsystem || !role) {
          invalid.push(grant);
          continue;
        }
        requested.set(keyOf(role.id, grant.scopeType, grant.scopeId), {
          input: grant,
          subsystemId: subsystem.id,
          roleId: role.id,
          expiresAt,
        });
      }
      if (invalid.length > 0) {
        throw unprocessable(ErrorCode.GRANT_INVALID, 'Some grants cannot be given', {
          grants: invalid,
        });
      }

      const removed = current.filter(
        (g) => !requested.has(keyOf(g.roleId, g.scopeType, g.scopeId)),
      );
      const added = [...requested.entries()].filter(([key]) => !currentByKey.has(key));
      const updated = [...requested.entries()].filter(([key, r]) => {
        const existing = currentByKey.get(key);
        return (
          existing !== undefined &&
          (existing.expiresAt?.getTime() ?? null) !== (r.expiresAt?.getTime() ?? null)
        );
      });
      if (removed.length === 0 && added.length === 0 && updated.length === 0) return false;

      if (removed.length > 0) {
        await tx.userSubsystemGrant.deleteMany({ where: { id: { in: removed.map((g) => g.id) } } });
      }
      if (added.length > 0) {
        await tx.userSubsystemGrant.createMany({
          data: added.map(([, r]) => ({
            userId,
            subsystemId: r.subsystemId,
            roleId: r.roleId,
            scopeType: r.input.scopeType,
            scopeId: r.input.scopeId,
            grantedById: actor.id,
            expiresAt: r.expiresAt,
          })),
        });
      }
      for (const [key, r] of updated) {
        await tx.userSubsystemGrant.update({
          where: { id: (currentByKey.get(key) as GrantRow).id },
          data: { expiresAt: r.expiresAt },
        });
      }
      const strip = (g: Grant): Omit<Grant, 'grantedById' | 'grantedAt'> => ({
        subsystemKey: g.subsystemKey,
        roleCode: g.roleCode,
        scopeType: g.scopeType,
        scopeId: g.scopeId,
        expiresAt: g.expiresAt,
      });
      await this.audit.record(tx, {
        action: AuditAction.USER_SUBSYSTEM_GRANTS_REPLACED,
        entityType: 'USER',
        entityId: userId,
        before: { grants: current.map((g) => strip(toGrantDto(g))) },
        after: {
          grants: input.grants,
          added: added.map(([, r]) => r.input),
          updated: updated.map(([, r]) => r.input),
          removed: removed.map((g) => strip(toGrantDto(g))),
        },
      });
      return true;
    });
    if (changed) await this.access.invalidate();
    return this.list(userId, actor);
  }

  /** Grants of the user that the caller can see (registered subsystems, caller's scope). */
  private async visibleWhere(
    userId: string,
    actor: AuthenticatedUser,
  ): Promise<Prisma.UserSubsystemGrantWhereInput> {
    const scope = await this.access.scopeOf(actor);
    return {
      AND: [{ userId, subsystem: { registered: true } }, await this.access.grantWhere(scope)],
    };
  }

  /** Locks the units named by the grants, table by table in a fixed order. */
  private async lockUnits(tx: PrismaTx, grants: GrantInput[]): Promise<Map<string, LockedUnit>> {
    const units = new Map<string, LockedUnit>();
    for (const type of LOCK_ORDER) {
      const ids = [...new Set(grants.filter((g) => g.scopeType === type).map((g) => g.scopeId))];
      if (ids.length === 0) continue;
      const { table, organization } = UNIT_TABLES[type];
      // A department at a property has no status of its own: it takes the catalog
      // department's, and counts as deleted when either row is.
      const rows =
        type === 'DEPARTMENT'
          ? await tx.$queryRaw<LockedUnit[]>`
              SELECT pd.id, pd.organization_id AS "organizationId", pd.property_id AS "propertyId",
                     d.status::text AS status, COALESCE(pd.deleted_at, d.deleted_at) AS "deletedAt"
              FROM property_departments pd JOIN departments d ON d.id = pd.department_id
              WHERE pd.id = ANY(${ids}::uuid[]) ORDER BY pd.id FOR UPDATE OF pd`
          : await tx.$queryRaw<LockedUnit[]>(Prisma.sql`
              SELECT id, ${Prisma.raw(organization)} AS "organizationId",
                     NULL::uuid AS "propertyId",
                     status::text AS status, deleted_at AS "deletedAt"
              FROM ${Prisma.raw(table)} WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`);
      rows.forEach((row) => units.set(`${type}:${row.id}`, row));
    }
    return units;
  }
}
