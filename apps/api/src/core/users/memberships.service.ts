import { Injectable } from '@nestjs/common';
import {
  AuditAction,
  ErrorCode,
  type MembershipInput,
  type MembershipList,
  type ReplaceMembershipsInput,
} from '@portal/shared';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { notFound, unprocessable } from '../../common/errors/app.exception.js';
import { PrismaService, type PrismaTx } from '../../prisma/prisma.service.js';
import { type AccessScope, AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';

/**
 * Department at a property as locked by {@link MembershipsService.replaceInTx}. `status`
 * is the catalog department's; `usable` is false when the assignment, its catalog
 * department or its property is deleted.
 */
interface LockedDepartment {
  id: string;
  propertyId: string;
  organizationId: string;
  status: string;
  propertyStatus: string;
  usable: boolean;
}

/** Relation loaded with every membership row. */
const MEMBERSHIP_INCLUDE = {
  propertyDepartment: { select: { propertyId: true, departmentId: true } },
} as const;

/** Membership snapshot used in audit entries and responses. */
interface MembershipRow {
  propertyDepartmentId: string;
  isPrimary: boolean;
  position: string | null;
  propertyDepartment: { propertyId: string; departmentId: string };
}

/**
 * Department memberships of users ("where the user works", plan.md section 6.2).
 *
 * Memberships are also what puts a user into an Admin's scope, so an Admin works on a
 * partial view: they see and replace only memberships in departments of their own
 * properties; memberships elsewhere are invisible to them and kept as they are.
 *
 * A membership is in a department at a property (`property_departments`, Phase 6a).
 *
 * Integrity: the user row and every requested assignment row are locked for the
 * transaction. Removing a department from a property also locks the assignment and
 * refuses while memberships exist, so a membership never points at a removed one.
 */
@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  /**
   * Lists the memberships of a user that the caller can see.
   * @param userId Target user (scope already checked by `ScopeGuard`).
   * @param actor The signed-in caller.
   */
  async list(userId: string, actor: AuthenticatedUser): Promise<MembershipList> {
    const exists = await this.prisma.user.count({ where: { id: userId, deletedAt: null } });
    if (!exists) throw notFound('User', userId);
    const scope = await this.access.scopeOf(actor);
    const rows = await this.prisma.userDepartmentMembership.findMany({
      where: { AND: [{ userId }, this.access.membershipWhere(scope)] },
      include: MEMBERSHIP_INCLUDE,
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    });
    return { items: rows.map(toMembership) };
  }

  /**
   * Replaces the memberships the caller can see.
   * @param userId Target user (scope already checked by `ScopeGuard`).
   * @param input Validated body.
   * @param actor The signed-in caller.
   */
  async replace(
    userId: string,
    input: ReplaceMembershipsInput,
    actor: AuthenticatedUser,
  ): Promise<MembershipList> {
    const scope = await this.access.scopeOf(actor);
    await this.prisma.$transaction((tx) => this.replaceInTx(tx, userId, input.memberships, scope));
    return this.list(userId, actor);
  }

  /**
   * Core of {@link replace}, reusable inside another transaction (user creation).
   *
   * A requested department is refused if it is missing or removed from its property (or
   * the catalog department or property is deleted), belongs to another organization
   * than the user, lies outside the caller's scope, or is not already a membership while
   * its catalog department or property is inactive (inactive units may keep members but
   * take no new ones, as with HUB properties). Setting a primary clears every other primary of the user,
   * including ones the caller cannot see: the flag is about the user, not the property.
   * @param tx Transaction client.
   * @param userId Target user.
   * @param memberships The complete new set of visible memberships.
   * @param scope The caller's scope.
   */
  async replaceInTx(
    tx: PrismaTx,
    userId: string,
    memberships: MembershipInput[],
    scope: AccessScope,
  ): Promise<void> {
    const [user] = await tx.$queryRaw<Array<{ organizationId: string | null }>>`
      SELECT organization_id AS "organizationId" FROM users
      WHERE id = ${userId}::uuid AND deleted_at IS NULL FOR UPDATE`;
    if (!user) throw notFound('User', userId);

    const requestedIds = memberships.map((m) => m.propertyDepartmentId);
    const departments =
      requestedIds.length === 0
        ? []
        : await tx.$queryRaw<LockedDepartment[]>`
            SELECT pd.id, pd.property_id AS "propertyId", pd.organization_id AS "organizationId",
                   d.status::text AS status, p.status::text AS "propertyStatus",
                   (pd.deleted_at IS NULL AND d.deleted_at IS NULL AND p.deleted_at IS NULL)
                     AS usable
            FROM property_departments pd
            JOIN departments d ON d.id = pd.department_id
            JOIN properties p ON p.id = pd.property_id
            WHERE pd.id = ANY(${requestedIds}::uuid[])
            ORDER BY pd.id FOR UPDATE OF pd`;
    const byId = new Map(departments.map((d) => [d.id, d]));

    const current = await tx.userDepartmentMembership.findMany({
      where: { userId },
      include: MEMBERSHIP_INCLUDE,
      orderBy: { propertyDepartmentId: 'asc' },
    });
    const currentIds = new Set(current.map((m) => m.propertyDepartmentId));
    const inScope = (propertyId: string): boolean =>
      scope.all || scope.propertyIds.includes(propertyId);

    const invalid = requestedIds.filter((id) => {
      const department = byId.get(id);
      return (
        !department ||
        !department.usable ||
        department.organizationId !== user.organizationId ||
        !inScope(department.propertyId) ||
        (!currentIds.has(id) &&
          (department.status !== 'ACTIVE' || department.propertyStatus !== 'ACTIVE'))
      );
    });
    if (invalid.length > 0) {
      throw unprocessable(ErrorCode.USER_MEMBERSHIP_INVALID, 'Some departments cannot be used', {
        propertyDepartmentIds: invalid,
      });
    }

    const requested = new Set(requestedIds);
    const removed = current
      .filter(
        (m) => inScope(m.propertyDepartment.propertyId) && !requested.has(m.propertyDepartmentId),
      )
      .map((m) => m.propertyDepartmentId);
    if (removed.length > 0) {
      await tx.userDepartmentMembership.deleteMany({
        where: { userId, propertyDepartmentId: { in: removed } },
      });
    }
    if (memberships.some((m) => m.isPrimary)) {
      await tx.userDepartmentMembership.updateMany({
        where: { userId, propertyDepartmentId: { notIn: requestedIds } },
        data: { isPrimary: false },
      });
    }
    for (const m of memberships) {
      const data = { isPrimary: m.isPrimary, position: m.position ?? null };
      await tx.userDepartmentMembership.upsert({
        where: {
          userId_propertyDepartmentId: { userId, propertyDepartmentId: m.propertyDepartmentId },
        },
        create: { userId, propertyDepartmentId: m.propertyDepartmentId, ...data },
        update: data,
      });
    }

    const after = await tx.userDepartmentMembership.findMany({
      where: { userId },
      include: MEMBERSHIP_INCLUDE,
      orderBy: { propertyDepartmentId: 'asc' },
    });
    const beforeSnapshot = current.map(toMembership);
    const afterSnapshot = after.map(toMembership);
    // Same set again: nothing changed, nothing recorded (as for HUB properties).
    if (JSON.stringify(beforeSnapshot) === JSON.stringify(afterSnapshot)) return;
    await this.audit.record(tx, {
      action: AuditAction.USER_MEMBERSHIPS_REPLACED,
      entityType: 'USER',
      entityId: userId,
      before: { memberships: beforeSnapshot },
      after: {
        memberships: afterSnapshot,
        added: requestedIds.filter((id) => !currentIds.has(id)),
        removed,
      },
    });
  }
}

/** Maps a membership row to its API shape. */
function toMembership(row: MembershipRow) {
  return {
    propertyDepartmentId: row.propertyDepartmentId,
    departmentId: row.propertyDepartment.departmentId,
    propertyId: row.propertyDepartment.propertyId,
    isPrimary: row.isPrimary,
    position: row.position,
  };
}
