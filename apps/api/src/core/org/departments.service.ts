import { Injectable } from '@nestjs/common';
import { AuditAction, type Department, type Paginated } from '@portal/shared';
import { notFound } from '../../common/errors/app.exception.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { type AccessScope, AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  type CreateDepartmentDto,
  type ListDepartmentsQueryDto,
  type UpdateDepartmentDto,
} from './org.dto.js';
import {
  assertCodeFree,
  assertNoChildren,
  isTransition,
  lockActiveParent,
  lockExistingUnit,
  pageArgs,
  searchWhere,
} from './org-integrity.js';
import { toDepartmentDto } from './org.mappers.js';

const ENTITY = 'DEPARTMENT';

/**
 * The department catalog of an organization (plan.md Phase 6a): one list of departments
 * ("Housekeeping", "Front Office") shared by all properties. Super Admins maintain it;
 * Admins read it to assign departments to their properties (`PropertyDepartmentsService`).
 *
 * A catalog department has no members itself. Its status applies to all its assignments
 * (inactive: existing members stay, no new ones), and it cannot be deleted while any
 * property uses it: removing it from a property is the explicit step that checks members.
 */
@Injectable()
export class DepartmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  /** Lists non-deleted catalog departments, optionally of one organization or property. */
  async list(
    query: ListDepartmentsQueryDto,
    user: AuthenticatedUser,
  ): Promise<Paginated<Department>> {
    const scope = await this.access.scopeOf(user);
    const filters: Prisma.DepartmentWhereInput = {
      deletedAt: null,
      organizationId: query.organizationId,
      status: query.status,
      ...(query.propertyId
        ? { assignments: { some: { propertyId: query.propertyId, deletedAt: null } } }
        : {}),
      ...searchWhere(query.search),
    };
    const where: Prisma.DepartmentWhereInput = {
      AND: [filters, this.access.departmentWhere(scope)],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.department.findMany({
        where,
        include: this.assignmentsInclude(scope),
        orderBy: [{ [query.sort]: query.order }, { id: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.department.count({ where }),
    ]);
    return { items: rows.map(toDepartmentDto), total, page: query.page, pageSize: query.pageSize };
  }

  /** Returns one catalog department; 404 if missing or deleted. */
  async get(id: string, user: AuthenticatedUser): Promise<Department> {
    const scope = await this.access.scopeOf(user);
    const row = await this.prisma.department.findFirst({
      where: { id, deletedAt: null },
      include: this.assignmentsInclude(scope),
    });
    if (!row) throw notFound('Department', id);
    return toDepartmentDto(row);
  }

  /** Adds a department to the catalog of an active organization. */
  async create(input: CreateDepartmentDto): Promise<Department> {
    return this.prisma.$transaction(async (tx) => {
      await lockActiveParent(tx, 'organizations', input.organizationId, 'Organization');
      assertCodeFree(
        await tx.department.count({
          where: { organizationId: input.organizationId, code: input.code },
        }),
        input.code,
      );
      const created = await tx.department.create({ data: input });
      await this.audit.record(tx, {
        action: AuditAction.DEPARTMENT_CREATED,
        entityType: ENTITY,
        entityId: created.id,
        after: created,
      });
      return toDepartmentDto({ ...created, assignments: [] });
    });
  }

  /** Updates fields and/or status; re-activation requires an active organization. */
  async update(id: string, input: UpdateDepartmentDto): Promise<Department> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await lockExistingUnit(tx, 'departments', id, 'Department');
      const before = await tx.department.findUniqueOrThrow({ where: { id } });

      if (input.code !== undefined && input.code !== before.code) {
        assertCodeFree(
          await tx.department.count({
            where: { organizationId: before.organizationId, code: input.code, NOT: { id } },
          }),
          input.code,
        );
      }
      if (isTransition(locked.status, input.status, 'ACTIVE')) {
        await lockActiveParent(tx, 'organizations', before.organizationId, 'Organization');
      }

      const after = await tx.department.update({
        where: { id },
        data: input,
        include: this.assignmentsInclude({ all: true }),
      });
      await this.audit.record(tx, {
        action: AuditAction.DEPARTMENT_UPDATED,
        entityType: ENTITY,
        entityId: id,
        before,
        after: { ...after, assignments: undefined },
      });
      return toDepartmentDto(after);
    });
  }

  /**
   * Soft-deletes a catalog department that no property uses. Assignments are its
   * children (block, not cascade): taking a department away from a property is an
   * explicit step that checks for members. Assignment changes lock the department row
   * too, so none can slip in concurrently.
   */
  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockExistingUnit(tx, 'departments', id, 'Department');
      assertNoChildren({
        properties: await tx.propertyDepartment.count({
          where: { departmentId: id, deletedAt: null },
        }),
      });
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

  /** Live assignments to include, limited to the caller's properties for Admins. */
  private assignmentsInclude(scope: AccessScope) {
    return {
      assignments: {
        where: { AND: [{ deletedAt: null }, this.access.propertyDepartmentWhere(scope)] },
        select: { propertyId: true },
      },
    } satisfies Prisma.DepartmentInclude;
  }
}
