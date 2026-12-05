import { Injectable } from '@nestjs/common';
import { type AuditLog, type ListAuditLogsQuery, type Paginated } from '@portal/shared';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { pageArgs } from '../org/org-integrity.js';

/** An audit row with its actor, as loaded for the list. */
type AuditRow = Prisma.AuditLogGetPayload<{
  include: { actor: { select: { id: true; email: true; firstName: true; lastName: true } } };
}>;

/**
 * Reads the audit log (`GET /audit-logs`). Super Admins see everything; Admins see the
 * entries `AccessService.auditLogWhere` allows, filtered in the database query.
 */
@Injectable()
export class AuditLogsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  /**
   * Lists audit entries, newest first.
   * @param query Filters and page.
   * @param actor The signed-in caller.
   */
  async list(query: ListAuditLogsQuery, actor: AuthenticatedUser): Promise<Paginated<AuditLog>> {
    const scope = await this.access.scopeOf(actor);
    const filters: Prisma.AuditLogWhereInput = {
      action: query.action,
      entityType: query.entityType,
      entityId: query.entityId,
      actorUserId: query.actorUserId,
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lt: new Date(query.to) } : {}),
            },
          }
        : {}),
    };
    const where: Prisma.AuditLogWhereInput = {
      AND: [filters, await this.access.auditLogWhere(scope, actor.id)],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        include: { actor: { select: { id: true, email: true, firstName: true, lastName: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    const names = await this.entityNames(rows);
    // Where a change came from (IP, browser) is personal data of whoever made it; Admins
    // see what happened in their scope, not where other people were.
    const showOrigin = scope.all;
    return {
      items: rows.map((row) => ({
        id: row.id,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        entityName: row.entityId ? (names.get(`${row.entityType}:${row.entityId}`) ?? null) : null,
        actor: row.actor,
        before: row.before ?? null,
        after: row.after ?? null,
        ip: showOrigin ? row.ip : null,
        userAgent: showOrigin ? row.userAgent : null,
        createdAt: row.createdAt.toISOString(),
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /**
   * Current names of the entities of one page, keyed `TYPE:id`. One query per entity
   * type present; deleted entities keep their names (soft delete), so old entries stay
   * readable.
   */
  private async entityNames(rows: AuditRow[]): Promise<Map<string, string>> {
    const idsOf = (type: string): string[] => [
      ...new Set(rows.filter((r) => r.entityType === type && r.entityId).map((r) => r.entityId!)),
    ];
    const byId = { where: {}, select: { id: true, name: true } } as const;
    const lookups: Array<Promise<Array<[string, string]>>> = [
      ['ORGANIZATION', 'DIVISION', 'PROPERTY', 'DEPARTMENT', 'HUB'].map(async (type) => {
        const ids = idsOf(type);
        if (ids.length === 0) return [];
        const where = { id: { in: ids } };
        const units =
          type === 'ORGANIZATION'
            ? await this.prisma.organization.findMany({ ...byId, where })
            : type === 'DIVISION'
              ? await this.prisma.division.findMany({ ...byId, where })
              : type === 'PROPERTY'
                ? await this.prisma.property.findMany({ ...byId, where })
                : type === 'DEPARTMENT'
                  ? await this.departmentNames(ids)
                  : await this.prisma.hub.findMany({ ...byId, where });
        return units.map((u): [string, string] => [`${type}:${u.id}`, u.name]);
      }),
      (async () => {
        const ids = idsOf('USER');
        if (ids.length === 0) return [];
        const users = await this.prisma.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, firstName: true, lastName: true },
        });
        return users.map((u): [string, string] => [`USER:${u.id}`, `${u.firstName} ${u.lastName}`]);
      })(),
      (async () => {
        const ids = idsOf('SUBSYSTEM');
        if (ids.length === 0) return [];
        const subsystems = await this.prisma.subsystem.findMany({
          where: { id: { in: ids } },
          select: { id: true, key: true },
        });
        return subsystems.map((s): [string, string] => [`SUBSYSTEM:${s.id}`, s.key]);
      })(),
    ].flat();
    return new Map((await Promise.all(lookups)).flat());
  }

  /**
   * Names of `DEPARTMENT` entities. Catalog departments are named directly; entries
   * written before Phase 6a point at what is now a department at a property, named
   * "<department> (<property>)" so the history stays readable.
   */
  private async departmentNames(ids: string[]): Promise<Array<{ id: string; name: string }>> {
    const [catalog, assignments] = await Promise.all([
      this.prisma.department.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true },
      }),
      this.prisma.propertyDepartment.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          department: { select: { name: true } },
          property: { select: { name: true } },
        },
      }),
    ]);
    return [
      ...catalog,
      ...assignments.map((a) => ({
        id: a.id,
        name: `${a.department.name} (${a.property.name})`,
      })),
    ];
  }
}
