import { Injectable } from '@nestjs/common';
import {
  AuditAction,
  ErrorCode,
  type PropertyDepartmentList,
  type ReplacePropertyDepartmentsInput,
} from '@portal/shared';
import { conflict, notFound, unprocessable } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';
import { lockActiveParent, lockExistingUnit, removeGrantsOnUnit } from './org-integrity.js';

/** Catalog department row as locked by {@link PropertyDepartmentsService.replace}. */
interface LockedDepartment {
  id: string;
  organizationId: string;
  status: string;
  deletedAt: Date | null;
}

/** Assignment row as locked by {@link PropertyDepartmentsService.replace}. */
interface LockedAssignment {
  id: string;
  departmentId: string;
  deletedAt: Date | null;
}

/**
 * Which catalog departments a property has (plan.md Phase 6a). A "department at a
 * property" (`property_departments`) is the unit users are members of and grants point
 * to, so the rules mirror the ones that applied to per-property departments before:
 *
 *  - adding: the department must belong to the property's organization, not be deleted,
 *    and be ACTIVE; the property must be ACTIVE. A department assigned before and removed
 *    gets its old row (and id) back, so its history continues.
 *  - removing: blocked while users are members there (`ORG_UNIT_HAS_CHILDREN`), like
 *    deleting a department used to be; grants on the assignment are removed in the same
 *    transaction and the access cache is invalidated afterwards.
 *
 * Super Admins and the Admins of the property may do this (`ScopeGuard`, PROPERTY).
 *
 * Locking: the property row, then the requested catalog rows, then the property's
 * assignment rows. Membership changes lock assignment rows and catalog deletion locks the
 * catalog row, so neither can interleave with a replace.
 */
@Injectable()
export class PropertyDepartmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  /**
   * Departments assigned to a property, by name.
   * @param propertyId Property (scope already checked by `ScopeGuard`).
   */
  async list(propertyId: string): Promise<PropertyDepartmentList> {
    const exists = await this.prisma.property.count({
      where: { id: propertyId, deletedAt: null },
    });
    if (!exists) throw notFound('Property', propertyId);
    const rows = await this.prisma.propertyDepartment.findMany({
      where: { propertyId, deletedAt: null, department: { deletedAt: null } },
      include: {
        department: { select: { name: true, code: true, status: true } },
        _count: { select: { memberships: true } },
      },
      orderBy: { department: { name: 'asc' } },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        propertyId: row.propertyId,
        departmentId: row.departmentId,
        name: row.department.name,
        code: row.department.code,
        status: row.department.status,
        memberCount: row._count.memberships,
      })),
    };
  }

  /**
   * Replaces the set of catalog departments assigned to a property.
   * @param propertyId Property (scope already checked by `ScopeGuard`).
   * @param input The complete new set of catalog department ids.
   */
  async replace(
    propertyId: string,
    input: ReplacePropertyDepartmentsInput,
  ): Promise<PropertyDepartmentList> {
    const changed = await this.prisma.$transaction(async (tx) => {
      const property = await lockExistingUnit(tx, 'properties', propertyId, 'Property');
      const { organizationId } = await tx.property.findUniqueOrThrow({
        where: { id: propertyId },
        select: { organizationId: true },
      });
      const requested = input.departmentIds;
      const departments =
        requested.length === 0
          ? []
          : await tx.$queryRaw<LockedDepartment[]>`
              SELECT id, organization_id AS "organizationId", status::text AS status,
                     deleted_at AS "deletedAt"
              FROM departments WHERE id = ANY(${requested}::uuid[]) ORDER BY id FOR UPDATE`;
      const byId = new Map(departments.map((d) => [d.id, d]));
      const assignments = await tx.$queryRaw<LockedAssignment[]>`
        SELECT id, department_id AS "departmentId", deleted_at AS "deletedAt"
        FROM property_departments WHERE property_id = ${propertyId}::uuid
        ORDER BY id FOR UPDATE`;
      const live = assignments.filter((a) => a.deletedAt === null);
      const liveIds = new Set(live.map((a) => a.departmentId));

      const invalid = requested.filter((id) => {
        const department = byId.get(id);
        return (
          !department ||
          department.deletedAt !== null ||
          department.organizationId !== organizationId ||
          (!liveIds.has(id) && department.status !== 'ACTIVE')
        );
      });
      if (invalid.length > 0) {
        throw unprocessable(
          ErrorCode.ORG_PROPERTY_DEPARTMENT_INVALID,
          'Some departments cannot be assigned to this property',
          { departmentIds: invalid },
        );
      }

      const wanted = new Set(requested);
      const added = requested.filter((id) => !liveIds.has(id));
      const removed = live.filter((a) => !wanted.has(a.departmentId));
      if (added.length === 0 && removed.length === 0) return false;
      // A new department needs an active property, like any new child unit.
      if (added.length > 0 && property.status !== 'ACTIVE') {
        await lockActiveParent(tx, 'properties', propertyId, 'Property');
      }

      if (removed.length > 0) {
        const members = await tx.userDepartmentMembership.groupBy({
          by: ['propertyDepartmentId'],
          where: { propertyDepartmentId: { in: removed.map((a) => a.id) } },
          _count: true,
        });
        if (members.length > 0) {
          throw conflict(ErrorCode.ORG_UNIT_HAS_CHILDREN, 'Some departments still have members', {
            children: { memberships: members.reduce((sum, m) => sum + m._count, 0) },
            departmentIds: removed
              .filter((a) => members.some((m) => m.propertyDepartmentId === a.id))
              .map((a) => a.departmentId),
          });
        }
      }

      const now = new Date();
      const removedGrantsFrom: string[] = [];
      for (const assignment of removed) {
        removedGrantsFrom.push(...(await removeGrantsOnUnit(tx, 'DEPARTMENT', assignment.id)));
        await tx.propertyDepartment.update({
          where: { id: assignment.id },
          data: { deletedAt: now },
        });
      }
      const previous = new Map(assignments.map((a) => [a.departmentId, a]));
      for (const departmentId of added) {
        const earlier = previous.get(departmentId);
        if (earlier) {
          await tx.propertyDepartment.update({
            where: { id: earlier.id },
            data: { deletedAt: null },
          });
        } else {
          await tx.propertyDepartment.create({
            data: { propertyId, organizationId, departmentId },
          });
        }
      }

      await this.audit.record(tx, {
        action: AuditAction.PROPERTY_DEPARTMENTS_REPLACED,
        entityType: 'PROPERTY',
        entityId: propertyId,
        before: { departmentIds: [...liveIds].sort() },
        after: {
          departmentIds: [...wanted].sort(),
          added,
          removed: removed.map((a) => a.departmentId),
          removedGrantsFrom: [...new Set(removedGrantsFrom)],
        },
      });
      return removed.length > 0;
    });
    // Removing an assignment removed grants on it and changes which users are in scope.
    if (changed) await this.access.invalidate();
    return this.list(propertyId);
  }
}
