import { Injectable } from '@nestjs/common';
import { AuditAction, type Division, type Paginated } from '@portal/shared';
import { notFound } from '../../common/errors/app.exception.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  type CreateDivisionDto,
  type ListDivisionsQueryDto,
  type UpdateDivisionDto,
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
import { toDivisionDto } from './org.mappers.js';

const ENTITY = 'DIVISION';

/** Divisions: children of an organization, parents of properties. */
@Injectable()
export class DivisionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  /** Lists non-deleted divisions, optionally of one organization. */
  async list(query: ListDivisionsQueryDto, user: AuthenticatedUser): Promise<Paginated<Division>> {
    const scope = await this.access.scopeOf(user);
    const filters: Prisma.DivisionWhereInput = {
      deletedAt: null,
      organizationId: query.organizationId,
      status: query.status,
      ...searchWhere(query.search),
    };
    const where: Prisma.DivisionWhereInput = { AND: [filters, this.access.divisionWhere(scope)] };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.division.findMany({
        where,
        orderBy: [{ [query.sort]: query.order }, { id: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.division.count({ where }),
    ]);
    return { items: rows.map(toDivisionDto), total, page: query.page, pageSize: query.pageSize };
  }

  /** Returns one division; 404 if missing or deleted. */
  async get(id: string): Promise<Division> {
    const row = await this.prisma.division.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw notFound('Division', id);
    return toDivisionDto(row);
  }

  /** Creates a division under an active organization. */
  async create(input: CreateDivisionDto): Promise<Division> {
    return this.prisma.$transaction(async (tx) => {
      await lockActiveParent(tx, 'organizations', input.organizationId, 'Organization');
      assertCodeFree(
        await tx.division.count({
          where: { organizationId: input.organizationId, code: input.code },
        }),
        input.code,
      );
      const created = await tx.division.create({ data: input });
      await this.audit.record(tx, {
        action: AuditAction.DIVISION_CREATED,
        entityType: ENTITY,
        entityId: created.id,
        after: created,
      });
      return toDivisionDto(created);
    });
  }

  /** Updates fields and/or status (see `org-integrity.ts` for the status rules). */
  async update(id: string, input: UpdateDivisionDto): Promise<Division> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await lockExistingUnit(tx, 'divisions', id, 'Division');
      const before = await tx.division.findUniqueOrThrow({ where: { id } });

      if (input.code !== undefined && input.code !== before.code) {
        assertCodeFree(
          await tx.division.count({
            where: { organizationId: before.organizationId, code: input.code, NOT: { id } },
          }),
          input.code,
        );
      }
      if (isTransition(locked.status, input.status, 'INACTIVE')) {
        assertNoActiveChildren({
          properties: await tx.property.count({
            where: { divisionId: id, deletedAt: null, status: 'ACTIVE' },
          }),
        });
      }
      if (isTransition(locked.status, input.status, 'ACTIVE')) {
        await lockActiveParent(tx, 'organizations', before.organizationId, 'Organization');
      }

      const after = await tx.division.update({ where: { id }, data: input });
      await this.audit.record(tx, {
        action: AuditAction.DIVISION_UPDATED,
        entityType: ENTITY,
        entityId: id,
        before,
        after,
      });
      return toDivisionDto(after);
    });
  }

  /** Soft-deletes a division without properties. */
  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockExistingUnit(tx, 'divisions', id, 'Division');
      assertNoChildren({
        properties: await tx.property.count({ where: { divisionId: id, deletedAt: null } }),
      });
      const before = await tx.division.findUniqueOrThrow({ where: { id } });
      const grantHolders = await removeGrantsOnUnit(tx, 'DIVISION', id);
      const after = await tx.division.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.audit.record(tx, {
        action: AuditAction.DIVISION_DELETED,
        entityType: ENTITY,
        entityId: id,
        before,
        after: { ...after, removedGrantsFrom: grantHolders },
      });
    });
    await this.access.invalidate();
  }
}
