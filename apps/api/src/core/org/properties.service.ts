import { Injectable } from '@nestjs/common';
import { AuditAction, type Property, type Paginated } from '@portal/shared';
import { notFound } from '../../common/errors/app.exception.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  type CreatePropertyDto,
  type ListPropertiesQueryDto,
  type UpdatePropertyDto,
} from './org.dto.js';
import {
  assertCodeFree,
  assertNoActiveChildren,
  assertNoChildren,
  isTransition,
  lockActiveParent,
  lockExistingUnit,
  pageArgs,
  removeGrantsOnUnit,
  searchWhere,
} from './org-integrity.js';
import { toPropertyDto } from './org.mappers.js';

const ENTITY = 'PROPERTY';

/**
 * Properties: children of a division, parents of departments, members of HUBs.
 * The organization id is copied from the division at creation (denormalization for
 * filtering, plan.md section 6.1) and never changes, because properties do not move.
 */
@Injectable()
export class PropertiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  /** Lists non-deleted properties, filtered by organization, division or HUB. */
  async list(query: ListPropertiesQueryDto, user: AuthenticatedUser): Promise<Paginated<Property>> {
    const scope = await this.access.scopeOf(user);
    const filters: Prisma.PropertyWhereInput = {
      deletedAt: null,
      organizationId: query.organizationId,
      divisionId: query.divisionId,
      status: query.status,
      ...(query.hubId && { hubs: { some: { hubId: query.hubId } } }),
      ...searchWhere(query.search),
    };
    const where: Prisma.PropertyWhereInput = { AND: [filters, this.access.propertyWhere(scope)] };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.property.findMany({
        where,
        orderBy: [{ [query.sort]: query.order }, { id: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.property.count({ where }),
    ]);
    return { items: rows.map(toPropertyDto), total, page: query.page, pageSize: query.pageSize };
  }

  /** Returns one property; 404 if missing or deleted. */
  async get(id: string): Promise<Property> {
    const row = await this.prisma.property.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw notFound('Property', id);
    return toPropertyDto(row);
  }

  /** Creates a property under an active division. */
  async create(input: CreatePropertyDto): Promise<Property> {
    return this.prisma.$transaction(async (tx) => {
      await lockActiveParent(tx, 'divisions', input.divisionId, 'Division');
      const division = await tx.division.findUniqueOrThrow({ where: { id: input.divisionId } });
      assertCodeFree(
        await tx.property.count({ where: { divisionId: input.divisionId, code: input.code } }),
        input.code,
      );
      const created = await tx.property.create({
        data: { ...input, organizationId: division.organizationId },
      });
      await this.audit.record(tx, {
        action: AuditAction.PROPERTY_CREATED,
        entityType: ENTITY,
        entityId: created.id,
        after: created,
      });
      return toPropertyDto(created);
    });
  }

  /** Updates fields and/or status (see `org-integrity.ts` for the status rules). */
  async update(id: string, input: UpdatePropertyDto): Promise<Property> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await lockExistingUnit(tx, 'properties', id, 'Property');
      const before = await tx.property.findUniqueOrThrow({ where: { id } });

      if (input.code !== undefined && input.code !== before.code) {
        assertCodeFree(
          await tx.property.count({
            where: { divisionId: before.divisionId, code: input.code, NOT: { id } },
          }),
          input.code,
        );
      }
      if (isTransition(locked.status, input.status, 'INACTIVE')) {
        assertNoActiveChildren({
          departments: await tx.department.count({
            where: { propertyId: id, deletedAt: null, status: 'ACTIVE' },
          }),
        });
      }
      if (isTransition(locked.status, input.status, 'ACTIVE')) {
        await lockActiveParent(tx, 'divisions', before.divisionId, 'Division');
      }

      const after = await tx.property.update({ where: { id }, data: input });
      await this.audit.record(tx, {
        action: AuditAction.PROPERTY_UPDATED,
        entityType: ENTITY,
        entityId: id,
        before,
        after,
      });
      return toPropertyDto(after);
    });
  }

  /**
   * Soft-deletes a property without departments. Its HUB memberships and the Admin
   * scopes pointing at it are removed in the same transaction: they are associations,
   * not children, and a deleted property must not keep widening any admin scope. The
   * removed HUB ids and Admin user ids are part of the audit snapshot; the access cache
   * is invalidated after the commit.
   */
  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockExistingUnit(tx, 'properties', id, 'Property');
      assertNoChildren({
        departments: await tx.department.count({ where: { propertyId: id, deletedAt: null } }),
      });

      const before = await tx.property.findUniqueOrThrow({
        where: { id },
        include: { hubs: { select: { hubId: true } } },
      });
      await tx.hubProperty.deleteMany({ where: { propertyId: id } });
      const scopes = await tx.adminScope.findMany({
        where: { scopeType: 'PROPERTY', scopeId: id },
        select: { id: true, userId: true },
      });
      await tx.adminScope.deleteMany({ where: { id: { in: scopes.map((s) => s.id) } } });
      const grantHolders = await removeGrantsOnUnit(tx, 'PROPERTY', id);
      const after = await tx.property.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.audit.record(tx, {
        action: AuditAction.PROPERTY_DELETED,
        entityType: ENTITY,
        entityId: id,
        before: { ...before, hubs: undefined, hubIds: before.hubs.map((h) => h.hubId) },
        after: {
          ...after,
          hubIds: [],
          removedFromAdmins: scopes.map((s) => s.userId),
          removedGrantsFrom: grantHolders,
        },
      });
    });
    await this.access.invalidate();
  }
}
