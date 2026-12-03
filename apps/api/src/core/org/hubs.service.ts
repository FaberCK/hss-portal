import { Injectable } from '@nestjs/common';
import { AuditAction, ErrorCode, type Hub, type Paginated } from '@portal/shared';
import { notFound, unprocessable } from '../../common/errors/app.exception.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { PrismaService, type PrismaTx } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  type CreateHubDto,
  type ListHubsQueryDto,
  type ReplaceHubPropertiesDto,
  type UpdateHubDto,
} from './org.dto.js';
import {
  assertCodeFree,
  isTransition,
  lockActiveParent,
  lockExistingUnit,
  pageArgs,
  removeGrantsOnUnit,
  searchWhere,
} from './org-integrity.js';
import { toHubDto } from './org.mappers.js';

const ENTITY = 'HUB';

/** Include clause that loads the property ids of a HUB. */
const WITH_PROPERTY_IDS = { properties: { select: { propertyId: true } } } as const;

/**
 * HUBs: auxiliary units grouping properties of one organization across divisions
 * (plan.md section 6.1). A HUB has no children in the tree; its property set is managed
 * with {@link HubsService.replaceProperties}.
 */
@Injectable()
export class HubsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  /** Lists non-deleted HUBs, optionally of one organization. */
  async list(query: ListHubsQueryDto, user: AuthenticatedUser): Promise<Paginated<Hub>> {
    const scope = await this.access.scopeOf(user);
    const filters: Prisma.HubWhereInput = {
      deletedAt: null,
      organizationId: query.organizationId,
      status: query.status,
      ...searchWhere(query.search),
    };
    const where: Prisma.HubWhereInput = { AND: [filters, this.access.hubWhere(scope)] };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.hub.findMany({
        where,
        include: WITH_PROPERTY_IDS,
        orderBy: [{ [query.sort]: query.order }, { id: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.hub.count({ where }),
    ]);
    return { items: rows.map(toHubDto), total, page: query.page, pageSize: query.pageSize };
  }

  /** Returns one HUB with its property ids; 404 if missing or deleted. */
  async get(id: string): Promise<Hub> {
    const row = await this.prisma.hub.findFirst({
      where: { id, deletedAt: null },
      include: WITH_PROPERTY_IDS,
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
      const created = await tx.hub.create({ data: input, include: WITH_PROPERTY_IDS });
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
      const before = await tx.hub.findUniqueOrThrow({ where: { id }, include: WITH_PROPERTY_IDS });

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

      const after = await tx.hub.update({ where: { id }, data: input, include: WITH_PROPERTY_IDS });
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
   * Replaces the property set of a HUB (idempotent PUT semantics).
   *
   * Every property must be non-deleted and belong to the HUB's organization (a HUB never
   * crosses organizations, which keeps HUB-based admin scopes inside one tenant).
   * Properties being newly added must also be ACTIVE; inactive properties already in the
   * HUB may stay, so deactivating a property does not force editing its HUBs.
   */
  async replaceProperties(id: string, input: ReplaceHubPropertiesDto): Promise<Hub> {
    // HUB membership defines HUB-based Admin scopes: refresh the access cache afterwards.
    const hub = await this.prisma.$transaction(async (tx) => {
      await lockExistingUnit(tx, 'hubs', id, 'Hub');
      const before = await tx.hub.findUniqueOrThrow({ where: { id }, include: WITH_PROPERTY_IDS });
      const currentIds = new Set(before.properties.map((link) => link.propertyId));
      const requestedIds = new Set(input.propertyIds);

      await this.assertPropertiesAssignable(
        tx,
        before.organizationId,
        input.propertyIds,
        currentIds,
      );

      const removed = [...currentIds].filter((propertyId) => !requestedIds.has(propertyId));
      const added = [...requestedIds].filter((propertyId) => !currentIds.has(propertyId));
      if (removed.length > 0) {
        await tx.hubProperty.deleteMany({ where: { hubId: id, propertyId: { in: removed } } });
      }
      if (added.length > 0) {
        await tx.hubProperty.createMany({
          data: added.map((propertyId) => ({ hubId: id, propertyId })),
        });
      }

      const after = await tx.hub.findUniqueOrThrow({ where: { id }, include: WITH_PROPERTY_IDS });
      if (removed.length > 0 || added.length > 0) {
        await this.audit.record(tx, {
          action: AuditAction.HUB_PROPERTIES_REPLACED,
          entityType: ENTITY,
          entityId: id,
          before: { propertyIds: toHubDto(before).propertyIds },
          after: { propertyIds: toHubDto(after).propertyIds, added, removed },
        });
      }
      return toHubDto(after);
    });
    await this.access.invalidate();
    return hub;
  }

  /** Soft-deletes a HUB, dissolves its property memberships and the Admin scopes on it. */
  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockExistingUnit(tx, 'hubs', id, 'Hub');
      const before = await tx.hub.findUniqueOrThrow({ where: { id }, include: WITH_PROPERTY_IDS });
      await tx.hubProperty.deleteMany({ where: { hubId: id } });
      const scopes = await tx.adminScope.findMany({
        where: { scopeType: 'HUB', scopeId: id },
        select: { id: true, userId: true },
      });
      await tx.adminScope.deleteMany({ where: { id: { in: scopes.map((s) => s.id) } } });
      const grantHolders = await removeGrantsOnUnit(tx, 'HUB', id);
      const after = await tx.hub.update({
        where: { id },
        data: { deletedAt: new Date() },
        include: WITH_PROPERTY_IDS,
      });
      await this.audit.record(tx, {
        action: AuditAction.HUB_DELETED,
        entityType: ENTITY,
        entityId: id,
        before: toHubDto(before),
        after: {
          ...toHubDto(after),
          deletedAt: after.deletedAt,
          removedFromAdmins: scopes.map((s) => s.userId),
          removedGrantsFrom: grantHolders,
        },
      });
    });
    await this.access.invalidate();
  }

  private async assertPropertiesAssignable(
    tx: PrismaTx,
    organizationId: string,
    propertyIds: string[],
    currentIds: Set<string>,
  ): Promise<void> {
    if (propertyIds.length === 0) return;
    const properties = await tx.property.findMany({
      where: { id: { in: propertyIds }, organizationId, deletedAt: null },
      select: { id: true, status: true },
    });
    const usable = new Set(
      properties
        .filter((property) => property.status === 'ACTIVE' || currentIds.has(property.id))
        .map((property) => property.id),
    );
    const invalid = propertyIds.filter((propertyId) => !usable.has(propertyId));
    if (invalid.length > 0) {
      throw unprocessable(
        ErrorCode.ORG_HUB_PROPERTY_INVALID,
        'Properties must exist, be active and belong to the HUB organization',
        { propertyIds: invalid },
      );
    }
  }
}
