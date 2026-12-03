import { Injectable } from '@nestjs/common';
import { AuditAction, type Department, type Paginated } from '@portal/shared';
import { notFound } from '../../common/errors/app.exception.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  type CreateDepartmentDto,
  type ListDepartmentsQueryDto,
  type UpdateDepartmentDto,
} from './org.dto.js';
import {
  assertCodeFree,
  isTransition,
  lockActiveParent,
  lockExistingUnit,
  pageArgs,
  searchWhere,
} from './org-integrity.js';
import { toDepartmentDto } from './org.mappers.js';

const ENTITY = 'DEPARTMENT';

/**
 * Departments: leaves of the tree, children of a property. Nested departments
 * (`parentDepartmentId`) are reserved in the schema but unused in the MVP, so a
 * department has no children to check.
 */
@Injectable()
export class DepartmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Lists non-deleted departments, optionally of one organization or property. */
  async list(query: ListDepartmentsQueryDto): Promise<Paginated<Department>> {
    const where: Prisma.DepartmentWhereInput = {
      deletedAt: null,
      organizationId: query.organizationId,
      propertyId: query.propertyId,
      status: query.status,
      ...searchWhere(query.search),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.department.findMany({
        where,
        orderBy: [{ [query.sort]: query.order }, { id: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.department.count({ where }),
    ]);
    return { items: rows.map(toDepartmentDto), total, page: query.page, pageSize: query.pageSize };
  }

  /** Returns one department; 404 if missing or deleted. */
  async get(id: string): Promise<Department> {
    const row = await this.prisma.department.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw notFound('Department', id);
    return toDepartmentDto(row);
  }

  /** Creates a department under an active property. */
  async create(input: CreateDepartmentDto): Promise<Department> {
    return this.prisma.$transaction(async (tx) => {
      await lockActiveParent(tx, 'properties', input.propertyId, 'Property');
      const property = await tx.property.findUniqueOrThrow({ where: { id: input.propertyId } });
      assertCodeFree(
        await tx.department.count({ where: { propertyId: input.propertyId, code: input.code } }),
        input.code,
      );
      const created = await tx.department.create({
        data: { ...input, organizationId: property.organizationId },
      });
      await this.audit.record(tx, {
        action: AuditAction.DEPARTMENT_CREATED,
        entityType: ENTITY,
        entityId: created.id,
        after: created,
      });
      return toDepartmentDto(created);
    });
  }

  /** Updates fields and/or status; re-activation requires an active property. */
  async update(id: string, input: UpdateDepartmentDto): Promise<Department> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await lockExistingUnit(tx, 'departments', id, 'Department');
      const before = await tx.department.findUniqueOrThrow({ where: { id } });

      if (input.code !== undefined && input.code !== before.code) {
        assertCodeFree(
          await tx.department.count({
            where: { propertyId: before.propertyId, code: input.code, NOT: { id } },
          }),
          input.code,
        );
      }
      if (isTransition(locked.status, input.status, 'ACTIVE')) {
        await lockActiveParent(tx, 'properties', before.propertyId, 'Property');
      }

      const after = await tx.department.update({ where: { id }, data: input });
      await this.audit.record(tx, {
        action: AuditAction.DEPARTMENT_UPDATED,
        entityType: ENTITY,
        entityId: id,
        before,
        after,
      });
      return toDepartmentDto(after);
    });
  }

  /** Soft-deletes a department. */
  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockExistingUnit(tx, 'departments', id, 'Department');
      const before = await tx.department.findUniqueOrThrow({ where: { id } });
      const after = await tx.department.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.audit.record(tx, {
        action: AuditAction.DEPARTMENT_DELETED,
        entityType: ENTITY,
        entityId: id,
        before,
        after,
      });
    });
  }
}
