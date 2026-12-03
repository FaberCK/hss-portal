import { Injectable } from '@nestjs/common';
import {
  type AdminScopeEntry,
  type AdminScopeList,
  AuditAction,
  ErrorCode,
  type ReplaceAdminScopesInput,
} from '@portal/shared';
import { conflict, notFound, unprocessable } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';

/** Unit row as locked by {@link AdminScopesService.replace}. */
interface LockedUnit {
  id: string;
  organizationId: string;
  status: string;
  deletedAt: Date | null;
}

/** Stable key of a scope entry. */
const keyOf = (scope: AdminScopeEntry): string => `${scope.scopeType}:${scope.scopeId}`;

/**
 * Admin scopes (plan.md sections 3 and 6.2): which properties and HUBs an ADMIN manages.
 * Only Super Admins edit them (`@Roles('SUPER_ADMIN')`); Admins cannot widen their own or
 * anyone else's scope.
 *
 * Rules: only ADMIN accounts have scopes; every unit must exist, be live and belong to
 * the Admin's organization; newly added units must be ACTIVE (existing inactive ones may
 * stay). The units are locked for the transaction, so a concurrent deletion of a
 * property/HUB (which removes its scope rows) cannot interleave. After the commit the
 * access cache is invalidated, so the new scope applies to the Admin's next request.
 */
@Injectable()
export class AdminScopesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  /**
   * Lists the scopes of a user.
   * @param userId Target user.
   */
  async list(userId: string): Promise<AdminScopeList> {
    const exists = await this.prisma.user.count({ where: { id: userId, deletedAt: null } });
    if (!exists) throw notFound('User', userId);
    const rows = await this.prisma.adminScope.findMany({
      where: { userId },
      orderBy: [{ scopeType: 'asc' }, { scopeId: 'asc' }],
    });
    return { items: rows.map(({ scopeType, scopeId }) => ({ scopeType, scopeId })) };
  }

  /**
   * Replaces the scopes of an ADMIN.
   * @param userId Target user.
   * @param input Validated body: the complete new set.
   */
  async replace(userId: string, input: ReplaceAdminScopesInput): Promise<AdminScopeList> {
    const changed = await this.prisma.$transaction(async (tx) => {
      const [user] = await tx.$queryRaw<
        Array<{ organizationId: string | null; globalRole: string }>
      >`
        SELECT organization_id AS "organizationId", global_role::text AS "globalRole"
        FROM users WHERE id = ${userId}::uuid AND deleted_at IS NULL FOR UPDATE`;
      if (!user) throw notFound('User', userId);
      if (user.globalRole !== 'ADMIN') {
        throw conflict(ErrorCode.USER_NOT_ADMIN, 'Only ADMIN accounts have scopes', {
          globalRole: user.globalRole,
        });
      }

      const idsOf = (type: string): string[] =>
        input.scopes.filter((s) => s.scopeType === type).map((s) => s.scopeId);
      const propertyIds = idsOf('PROPERTY');
      const hubIds = idsOf('HUB');
      const units = new Map<string, LockedUnit>();
      if (propertyIds.length > 0) {
        const rows = await tx.$queryRaw<LockedUnit[]>`
          SELECT id, organization_id AS "organizationId", status::text AS status,
                 deleted_at AS "deletedAt"
          FROM properties WHERE id = ANY(${propertyIds}::uuid[]) FOR UPDATE`;
        rows.forEach((row) => units.set(`PROPERTY:${row.id}`, row));
      }
      if (hubIds.length > 0) {
        const rows = await tx.$queryRaw<LockedUnit[]>`
          SELECT id, organization_id AS "organizationId", status::text AS status,
                 deleted_at AS "deletedAt"
          FROM hubs WHERE id = ANY(${hubIds}::uuid[]) FOR UPDATE`;
        rows.forEach((row) => units.set(`HUB:${row.id}`, row));
      }

      const current = await tx.adminScope.findMany({ where: { userId } });
      const currentKeys = new Set(current.map(keyOf));
      const invalid = input.scopes.filter((scope) => {
        const unit = units.get(keyOf(scope));
        return (
          !unit ||
          unit.deletedAt !== null ||
          unit.organizationId !== user.organizationId ||
          (!currentKeys.has(keyOf(scope)) && unit.status !== 'ACTIVE')
        );
      });
      if (invalid.length > 0) {
        throw unprocessable(ErrorCode.ADMIN_SCOPE_INVALID, 'Some scopes cannot be used', {
          scopes: invalid,
        });
      }

      const requestedKeys = new Set(input.scopes.map(keyOf));
      const removed = current.filter((row) => !requestedKeys.has(keyOf(row)));
      const added = input.scopes.filter((scope) => !currentKeys.has(keyOf(scope)));
      if (removed.length === 0 && added.length === 0) return false;

      if (removed.length > 0) {
        await tx.adminScope.deleteMany({ where: { id: { in: removed.map((row) => row.id) } } });
      }
      if (added.length > 0) {
        await tx.adminScope.createMany({ data: added.map((scope) => ({ userId, ...scope })) });
      }
      const strip = ({ scopeType, scopeId }: AdminScopeEntry): AdminScopeEntry => ({
        scopeType,
        scopeId,
      });
      await this.audit.record(tx, {
        action: AuditAction.USER_ADMIN_SCOPES_REPLACED,
        entityType: 'USER',
        entityId: userId,
        before: { scopes: current.map(strip) },
        after: { scopes: input.scopes, added, removed: removed.map(strip) },
      });
      return true;
    });
    if (changed) await this.access.invalidate();
    return this.list(userId);
  }
}
