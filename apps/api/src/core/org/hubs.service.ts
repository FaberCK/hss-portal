import { Injectable } from '@nestjs/common';
import { AuditAction, ErrorCode, type Hub, type Paginated } from '@portal/shared';
import { notFound, unprocessable } from '../../common/errors/app.exception.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type PrismaTx } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  type CreateHubDto,
  type ListHubsQueryDto,
  type ReplaceHubFacilitiesDto,
  type UpdateHubDto,
} from './org.dto.js';
import {
  assertCodeFree,
  isTransition,
  lockActiveParent,
  lockExistingUnit,
  pageArgs,
  searchWhere,
} from './org-integrity.js';
import { toHubDto } from './org.mappers.js';

const ENTITY = 'HUB';

/** Include clause that loads the facility ids of a HUB. */
const WITH_FACILITY_IDS = { facilities: { select: { facilityId: true } } } as const;

/**
 * HUBs: auxiliary units grouping facilities of one organization across divisions
 * (plan.md section 6.1). A HUB has no children in the tree; its facility set is managed
 * with {@link HubsService.replaceFacilities}.
 */
@Injectable()
export class HubsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Lists non-deleted HUBs, optionally of one organization. */
  async list(query: ListHubsQueryDto): Promise<Paginated<Hub>> {
    const where: Prisma.HubWhereInput = {
      deletedAt: null,
      organizationId: query.organizationId,
      status: query.status,
      ...searchWhere(query.search),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.hub.findMany({
        where,
        include: WITH_FACILITY_IDS,
        orderBy: [{ [query.sort]: query.order }, { id: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.hub.count({ where }),
    ]);
    return { items: rows.map(toHubDto), total, page: query.page, pageSize: query.pageSize };
  }

  /** Returns one HUB with its facility ids; 404 if missing or deleted. */
  async get(id: string): Promise<Hub> {
    const row = await this.prisma.hub.findFirst({
      where: { id, deletedAt: null },
      include: WITH_FACILITY_IDS,
    });
    if (!row) throw notFound('Hub', id);
    return toHubDto(row);
  }

  /** Creates an empty HUB under an active organization. */
  async create(input: CreateHubDto): Promise<Hub> {
    return this.prisma.$transaction(async (tx) => {
      await lockActiveParent(tx, 'organizations', input.organizationId, 'Organization');
      assertCodeFree(
        await tx.hub.count({ where: { organizationId: input.organizationId, code: input.code } }),
        input.code,
      );
      const created = await tx.hub.create({ data: input, include: WITH_FACILITY_IDS });
      await this.audit.record(tx, {
        action: AuditAction.HUB_CREATED,
        entityType: ENTITY,
        entityId: created.id,
        after: toHubDto(created),
      });
      return toHubDto(created);
    });
  }

  /** Updates fields and/or status; re-activation requires an active organization. */
  async update(id: string, input: UpdateHubDto): Promise<Hub> {
    return this.prisma.$transaction(async (tx) => {
      const locked = await lockExistingUnit(tx, 'hubs', id, 'Hub');
      const before = await tx.hub.findUniqueOrThrow({ where: { id }, include: WITH_FACILITY_IDS });

      if (input.code !== undefined && input.code !== before.code) {
        assertCodeFree(
          await tx.hub.count({
            where: { organizationId: before.organizationId, code: input.code, NOT: { id } },
          }),
          input.code,
        );
      }
      if (isTransition(locked.status, input.status, 'ACTIVE')) {
        await lockActiveParent(tx, 'organizations', before.organizationId, 'Organization');
      }

      const after = await tx.hub.update({ where: { id }, data: input, include: WITH_FACILITY_IDS });
      await this.audit.record(tx, {
        action: AuditAction.HUB_UPDATED,
        entityType: ENTITY,
        entityId: id,
        before: toHubDto(before),
        after: toHubDto(after),
      });
      return toHubDto(after);
    });
  }

  /**
   * Replaces the facility set of a HUB (idempotent PUT semantics).
   *
   * Every facility must be non-deleted and belong to the HUB's organization (a HUB never
   * crosses organizations, which keeps HUB-based admin scopes inside one tenant).
   * Facilities being newly added must also be ACTIVE; inactive facilities already in the
   * HUB may stay, so deactivating a facility does not force editing its HUBs.
   */
  async replaceFacilities(id: string, input: ReplaceHubFacilitiesDto): Promise<Hub> {
    return this.prisma.$transaction(async (tx) => {
      await lockExistingUnit(tx, 'hubs', id, 'Hub');
      const before = await tx.hub.findUniqueOrThrow({ where: { id }, include: WITH_FACILITY_IDS });
      const currentIds = new Set(before.facilities.map((link) => link.facilityId));
      const requestedIds = new Set(input.facilityIds);

      await this.assertFacilitiesAssignable(
        tx,
        before.organizationId,
        input.facilityIds,
        currentIds,
      );

      const removed = [...currentIds].filter((facilityId) => !requestedIds.has(facilityId));
      const added = [...requestedIds].filter((facilityId) => !currentIds.has(facilityId));
      if (removed.length > 0) {
        await tx.hubFacility.deleteMany({ where: { hubId: id, facilityId: { in: removed } } });
      }
      if (added.length > 0) {
        await tx.hubFacility.createMany({
          data: added.map((facilityId) => ({ hubId: id, facilityId })),
        });
      }

      const after = await tx.hub.findUniqueOrThrow({ where: { id }, include: WITH_FACILITY_IDS });
      if (removed.length > 0 || added.length > 0) {
        await this.audit.record(tx, {
          action: AuditAction.HUB_FACILITIES_REPLACED,
          entityType: ENTITY,
          entityId: id,
          before: { facilityIds: toHubDto(before).facilityIds },
          after: { facilityIds: toHubDto(after).facilityIds, added, removed },
        });
      }
      return toHubDto(after);
    });
  }

  /** Soft-deletes a HUB and dissolves its facility memberships. */
  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockExistingUnit(tx, 'hubs', id, 'Hub');
      const before = await tx.hub.findUniqueOrThrow({ where: { id }, include: WITH_FACILITY_IDS });
      await tx.hubFacility.deleteMany({ where: { hubId: id } });
      const after = await tx.hub.update({
        where: { id },
        data: { deletedAt: new Date() },
        include: WITH_FACILITY_IDS,
      });
      await this.audit.record(tx, {
        action: AuditAction.HUB_DELETED,
        entityType: ENTITY,
        entityId: id,
        before: toHubDto(before),
        after: { ...toHubDto(after), deletedAt: after.deletedAt },
      });
    });
  }

  private async assertFacilitiesAssignable(
    tx: PrismaTx,
    organizationId: string,
    facilityIds: string[],
    currentIds: Set<string>,
  ): Promise<void> {
    if (facilityIds.length === 0) return;
    const facilities = await tx.facility.findMany({
      where: { id: { in: facilityIds }, organizationId, deletedAt: null },
      select: { id: true, status: true },
    });
    const usable = new Set(
      facilities
        .filter((facility) => facility.status === 'ACTIVE' || currentIds.has(facility.id))
        .map((facility) => facility.id),
    );
    const invalid = facilityIds.filter((facilityId) => !usable.has(facilityId));
    if (invalid.length > 0) {
      throw unprocessable(
        ErrorCode.ORG_HUB_FACILITY_INVALID,
        'Facilities must exist, be active and belong to the HUB organization',
        { facilityIds: invalid },
      );
    }
  }
}
