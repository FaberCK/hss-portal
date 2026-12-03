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

/** Department row as locked by {@link MembershipsService.replaceInTx}. */
interface LockedDepartment {
  id: string;
  propertyId: string;
  organizationId: string;
  status: string;
  deletedAt: Date | null;
}

/** Membership snapshot used in audit entries and responses. */
interface MembershipRow {
  departmentId: string;
  isPrimary: boolean;
  position: string | null;
  department: { propertyId: string };
}

/**
 * Department memberships of users ("where the user works", plan.md section 6.2).
 *
 * Memberships are also what puts a user into an Admin's scope, so an Admin works on a
 * partial view: they see and replace only memberships in departments of their own
 * properties; memberships elsewhere are invisible to them and kept as they are.
 *
 * Integrity: the user row and every requested department row are locked for the
 * transaction. Deleting a department also locks its row and refuses while memberships
 * exist, so a membership can never point at a deleted department.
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
      include: { department: { select: { propertyId: true } } },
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
   * A requested department is refused if it is missing or deleted, belongs to another
   * organization than the user, lies outside the caller's scope, or is inactive and not
   * already a membership (inactive departments may keep members but take no new ones,
   * as with HUB properties). Setting a primary clears every other primary of the user,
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

    const requestedIds = memberships.map((m) => m.departmentId);
    const departments =
      requestedIds.length === 0
        ? []
        : await tx.$queryRaw<LockedDepartment[]>`
            SELECT id, property_id AS "propertyId", organization_id AS "organizationId",
                   status::text AS status, deleted_at AS "deletedAt"
            FROM departments WHERE id = ANY(${requestedIds}::uuid[]) FOR UPDATE`;
    const byId = new Map(departments.map((d) => [d.id, d]));

    const current = await tx.userDepartmentMembership.findMany({
      where: { userId },
      include: { department: { select: { propertyId: true } } },
      orderBy: { departmentId: 'asc' },
    });
    const currentIds = new Set(current.map((m) => m.departmentId));
    const inScope = (propertyId: string): boolean =>
      scope.all || scope.propertyIds.includes(propertyId);

    const invalid = requestedIds.filter((id) => {
      const department = byId.get(id);
      return (
        !department ||
        department.deletedAt !== null ||
        department.organizationId !== user.organizationId ||
        !inScope(department.propertyId) ||
        (!currentIds.has(id) && department.status !== 'ACTIVE')
      );
    });
    if (invalid.length > 0) {
      throw unprocessable(ErrorCode.USER_MEMBERSHIP_INVALID, 'Some departments cannot be used', {
        departmentIds: invalid,
      });
    }

    const requested = new Set(requestedIds);
    const removed = current
      .filter((m) => inScope(m.department.propertyId) && !requested.has(m.departmentId))
      .map((m) => m.departmentId);
    if (removed.length > 0) {
      await tx.userDepartmentMembership.deleteMany({
        where: { userId, departmentId: { in: removed } },
      });
    }
    if (memberships.some((m) => m.isPrimary)) {
      await tx.userDepartmentMembership.updateMany({
        where: { userId, departmentId: { notIn: requestedIds } },
        data: { isPrimary: false },
      });
    }
    for (const m of memberships) {
      const data = { isPrimary: m.isPrimary, position: m.position ?? null };
      await tx.userDepartmentMembership.upsert({
        where: { userId_departmentId: { userId, departmentId: m.departmentId } },
        create: { userId, departmentId: m.departmentId, ...data },
        update: data,
      });
    }

    const after = await tx.userDepartmentMembership.findMany({
      where: { userId },
      include: { department: { select: { propertyId: true } } },
      orderBy: { departmentId: 'asc' },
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
    departmentId: row.departmentId,
    propertyId: row.department.propertyId,
    isPrimary: row.isPrimary,
    position: row.position,
  };
}
