import { Injectable } from '@nestjs/common';
import { AuditAction, type Organization, type Paginated } from '@portal/shared';
import { notFound } from '../../common/errors/app.exception.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  type CreateOrganizationDto,
  type ListOrganizationsQueryDto,
  type UpdateOrganizationDto,
} from './org.dto.js';
import {
  assertCodeFree,
  assertNoActiveChildren,
  assertNoChildren,
  isTransition,
  lockExistingUnit,
  pageArgs,
  removeGrantsOnUnit,
  searchWhere,
} from './org-integrity.js';
import { toOrganizationDto } from './org.mappers.js';

const ENTITY = 'ORGANIZATION';

/**
 * Organizations: the root of the structure. Children are divisions and HUBs.
 * Rules are described in `org-integrity.ts`.
 */
@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  /** Lists non-deleted organizations. */
  async list(query: ListOrganizationsQueryDto): Promise<Paginated<Organization>> {
    const where: Prisma.OrganizationWhereInput = {
      deletedAt: null,
      status: query.status,
      ...searchWhere(query.search),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.organization.findMany({
        where,
        orderBy: [{ [query.sort]: query.order }, { id: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.organization.count({ where }),
    ]);
    return {
      items: rows.map(toOrganizationDto),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /** Returns one organization; 404 if missing or deleted. */
  async get(id: string): Promise<Organization> {
    const row = await this.prisma.organization.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw notFound('Organization', id);
    return toOrganizationDto(row);
  }

  /** Creates an organization (code unique across the portal). */
  async create(input: CreateOrganizationDto): Promise<Organization> {
    return this.prisma.$transaction(async (tx) => {
      assertCodeFree(await tx.organization.count({ where: { code: input.code } }), input.code);
      const created = await tx.organization.create({ data: input });
      await this.audit.record(tx, {
        action: AuditAction.ORGANIZATION_CREATED,
        entityType: ENTITY,
        entityId: created.id,
        after: created,
      });
      return toOrganizationDto(created);
    });
  }

  /** Updates fields and/or status; deactivation requires no active divisions or HUBs. */
  async update(id: string, input: UpdateOrganizationDto): Promise<Organization> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await lockExistingUnit(tx, 'organizations', id, 'Organization');
      const before = await tx.organization.findUniqueOrThrow({ where: { id } });

      if (input.code !== undefined && input.code !== before.code) {
        assertCodeFree(
          await tx.organization.count({ where: { code: input.code, NOT: { id } } }),
          input.code,
        );
      }
      if (isTransition(locked.status, input.status, 'INACTIVE')) {
        const active = { deletedAt: null, status: 'ACTIVE' as const, organizationId: id };
        assertNoActiveChildren({
          divisions: await tx.division.count({ where: active }),
          hubs: await tx.hub.count({ where: active }),
          departments: await tx.department.count({ where: active }),
        });
      }

      const after = await tx.organization.update({ where: { id }, data: input });
      await this.audit.record(tx, {
        action: AuditAction.ORGANIZATION_UPDATED,
        entityType: ENTITY,
        entityId: id,
        before,
        after,
      });
      return toOrganizationDto(after);
    });
  }

  /** Soft-deletes an organization without divisions, HUBs, catalog departments or users. */
  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockExistingUnit(tx, 'organizations', id, 'Organization');
      const live = { deletedAt: null, organizationId: id };
      assertNoChildren({
        divisions: await tx.division.count({ where: live }),
        hubs: await tx.hub.count({ where: live }),
        departments: await tx.department.count({ where: live }),
        // Users belong to an organization too; deleting it would orphan their accounts.
        users: await tx.user.count({ where: live }),
      });

      const before = await tx.organization.findUniqueOrThrow({ where: { id } });
      const grantHolders = await removeGrantsOnUnit(tx, 'ORGANIZATION', id);
      const after = await tx.organization.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.audit.record(tx, {
        action: AuditAction.ORGANIZATION_DELETED,
        entityType: ENTITY,
        entityId: id,
        before,
        after: { ...after, removedGrantsFrom: grantHolders },
      });
    });
    await this.access.invalidate();
  }
}
