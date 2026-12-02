import { Injectable } from '@nestjs/common';
import { AuditAction, type Facility, type Paginated } from '@portal/shared';
import { notFound } from '../../common/errors/app.exception.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  type CreateFacilityDto,
  type ListFacilitiesQueryDto,
  type UpdateFacilityDto,
} from './org.dto.js';
import {
  assertCodeFree,
  assertNoActiveChildren,
  assertNoChildren,
  isTransition,
  lockActiveParent,
  lockExistingUnit,
  pageArgs,
  searchWhere,
} from './org-integrity.js';
import { toFacilityDto } from './org.mappers.js';

const ENTITY = 'FACILITY';

/**
 * Facilities: children of a division, parents of departments, members of HUBs.
 * The organization id is copied from the division at creation (denormalization for
 * filtering, plan.md section 6.1) and never changes, because facilities do not move.
 */
@Injectable()
export class FacilitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Lists non-deleted facilities, filtered by organization, division or HUB. */
  async list(query: ListFacilitiesQueryDto): Promise<Paginated<Facility>> {
    const where: Prisma.FacilityWhereInput = {
      deletedAt: null,
      organizationId: query.organizationId,
      divisionId: query.divisionId,
      status: query.status,
      ...(query.hubId && { hubs: { some: { hubId: query.hubId } } }),
      ...searchWhere(query.search),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.facility.findMany({
        where,
        orderBy: [{ [query.sort]: query.order }, { id: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.facility.count({ where }),
    ]);
    return { items: rows.map(toFacilityDto), total, page: query.page, pageSize: query.pageSize };
  }

  /** Returns one facility; 404 if missing or deleted. */
  async get(id: string): Promise<Facility> {
    const row = await this.prisma.facility.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw notFound('Facility', id);
    return toFacilityDto(row);
  }

  /** Creates a facility under an active division. */
  async create(input: CreateFacilityDto): Promise<Facility> {
    return this.prisma.$transaction(async (tx) => {
      await lockActiveParent(tx, 'divisions', input.divisionId, 'Division');
      const division = await tx.division.findUniqueOrThrow({ where: { id: input.divisionId } });
      assertCodeFree(
        await tx.facility.count({ where: { divisionId: input.divisionId, code: input.code } }),
        input.code,
      );
      const created = await tx.facility.create({
        data: { ...input, organizationId: division.organizationId },
      });
      await this.audit.record(tx, {
        action: AuditAction.FACILITY_CREATED,
        entityType: ENTITY,
        entityId: created.id,
        after: created,
      });
      return toFacilityDto(created);
    });
  }

  /** Updates fields and/or status (see `org-integrity.ts` for the status rules). */
  async update(id: string, input: UpdateFacilityDto): Promise<Facility> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await lockExistingUnit(tx, 'facilities', id, 'Facility');
      const before = await tx.facility.findUniqueOrThrow({ where: { id } });

      if (input.code !== undefined && input.code !== before.code) {
        assertCodeFree(
          await tx.facility.count({
            where: { divisionId: before.divisionId, code: input.code, NOT: { id } },
          }),
          input.code,
        );
      }
      if (isTransition(locked.status, input.status, 'INACTIVE')) {
        assertNoActiveChildren({
          departments: await tx.department.count({
            where: { facilityId: id, deletedAt: null, status: 'ACTIVE' },
          }),
        });
      }
      if (isTransition(locked.status, input.status, 'ACTIVE')) {
        await lockActiveParent(tx, 'divisions', before.divisionId, 'Division');
      }

      const after = await tx.facility.update({ where: { id }, data: input });
      await this.audit.record(tx, {
        action: AuditAction.FACILITY_UPDATED,
        entityType: ENTITY,
        entityId: id,
        before,
        after,
      });
      return toFacilityDto(after);
    });
  }

  /**
   * Soft-deletes a facility without departments. Its HUB memberships are removed in the
   * same transaction: they are associations, not children, and a deleted facility must
   * not keep widening any HUB-based admin scope. The removed HUB ids are part of the
   * audit snapshot.
   */
  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockExistingUnit(tx, 'facilities', id, 'Facility');
      assertNoChildren({
        departments: await tx.department.count({ where: { facilityId: id, deletedAt: null } }),
      });

      const before = await tx.facility.findUniqueOrThrow({
        where: { id },
        include: { hubs: { select: { hubId: true } } },
      });
      await tx.hubFacility.deleteMany({ where: { facilityId: id } });
      const after = await tx.facility.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.audit.record(tx, {
        action: AuditAction.FACILITY_DELETED,
        entityType: ENTITY,
        entityId: id,
        before: { ...before, hubs: undefined, hubIds: before.hubs.map((h) => h.hubId) },
        after: { ...after, hubIds: [] },
      });
    });
  }
}
