/**
 * Integrity helpers shared by the org services.
 *
 * Rules (plan.md section 13, Phase 1; decision log):
 *  - a child can only be created or activated under an existing, ACTIVE parent;
 *  - a unit with ACTIVE children cannot be deactivated (no silent cascades);
 *  - a unit with non-deleted children cannot be deleted (soft-delete is blocked);
 *  - codes are unique in their scope, including soft-deleted units.
 *
 * Concurrency: every rule that compares a parent with its children runs in a transaction
 * that first locks the parent row (`SELECT ... FOR UPDATE`). Creating a child and
 * deleting/deactivating its parent therefore serialize on the same row, so a child can
 * never slip in between the "no children" check and the parent's update.
 */
import { type GrantScopeType, type ListQuery, ErrorCode, type UnitStatus } from '@portal/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { type PrismaTx } from '../../prisma/prisma.service.js';
import { conflict, notFound, unprocessable } from '../../common/errors/app.exception.js';

/** Tables of lockable units. A closed set, so the name can be inlined in SQL safely. */
export type UnitTable = 'organizations' | 'divisions' | 'properties' | 'departments' | 'hubs';

/** Minimal unit row returned by {@link lockUnit}. */
export interface LockedUnit {
  id: string;
  status: UnitStatus;
  deletedAt: Date | null;
}

/**
 * Locks a unit row for the rest of the transaction and returns its state.
 * @param tx Transaction client.
 * @param table Unit table.
 * @param id Unit id.
 * @returns The row, or `undefined` if it does not exist.
 */
export async function lockUnit(
  tx: PrismaTx,
  table: UnitTable,
  id: string,
): Promise<LockedUnit | undefined> {
  const rows = await tx.$queryRaw<LockedUnit[]>`
    SELECT id, status::text AS status, deleted_at AS "deletedAt"
    FROM ${Prisma.raw(`"${table}"`)}
    WHERE id = ${id}::uuid
    FOR UPDATE`;
  return rows[0];
}

/**
 * Locks a unit the caller wants to modify; fails with 404 if it is missing or deleted.
 * @param tx Transaction client.
 * @param table Unit table.
 * @param id Unit id from the path.
 * @param entity Entity name for the error.
 */
export async function lockExistingUnit(
  tx: PrismaTx,
  table: UnitTable,
  id: string,
  entity: string,
): Promise<LockedUnit> {
  const unit = await lockUnit(tx, table, id);
  if (!unit || unit.deletedAt) throw notFound(entity, id);
  return unit;
}

/**
 * Locks the parent referenced by a request body and checks it can take a new or
 * re-activated child.
 * @param tx Transaction client.
 * @param table Parent table.
 * @param id Parent id from the request.
 * @param entity Parent entity name for errors.
 * @throws 422 `ORG_PARENT_NOT_FOUND` if missing/deleted, 409 `ORG_PARENT_INACTIVE` if inactive.
 */
export async function lockActiveParent(
  tx: PrismaTx,
  table: UnitTable,
  id: string,
  entity: string,
): Promise<LockedUnit> {
  const parent = await lockUnit(tx, table, id);
  if (!parent || parent.deletedAt) {
    throw unprocessable(ErrorCode.ORG_PARENT_NOT_FOUND, `${entity} does not exist`, {
      parent: entity,
      parentId: id,
    });
  }
  if (parent.status !== 'ACTIVE') {
    throw conflict(ErrorCode.ORG_PARENT_INACTIVE, `${entity} is inactive`, {
      parent: entity,
      parentId: id,
    });
  }
  return parent;
}

/**
 * Fails with `ORG_CODE_TAKEN` if another unit in the scope already uses `code`.
 * @param existing Number of other units (including soft-deleted) with that code.
 * @param code The requested code.
 */
export function assertCodeFree(existing: number, code: string): void {
  if (existing > 0) {
    throw conflict(ErrorCode.ORG_CODE_TAKEN, `Code "${code}" is already used`, { code });
  }
}

/**
 * Fails if a unit about to be deleted still has children.
 * @param children Number of non-deleted children per kind, e.g. `{ properties: 2 }`.
 */
export function assertNoChildren(children: Record<string, number>): void {
  const remaining = Object.fromEntries(Object.entries(children).filter(([, count]) => count > 0));
  if (Object.keys(remaining).length > 0) {
    throw conflict(ErrorCode.ORG_UNIT_HAS_CHILDREN, 'Unit still has children', {
      children: remaining,
    });
  }
}

/**
 * Fails if a unit about to be deactivated still has active children.
 * @param children Number of ACTIVE, non-deleted children per kind.
 */
export function assertNoActiveChildren(children: Record<string, number>): void {
  const remaining = Object.fromEntries(Object.entries(children).filter(([, count]) => count > 0));
  if (Object.keys(remaining).length > 0) {
    throw conflict(ErrorCode.ORG_UNIT_HAS_ACTIVE_CHILDREN, 'Unit still has active children', {
      children: remaining,
    });
  }
}

/**
 * Whether a PATCH changes the status in the given direction.
 * @param current Current status.
 * @param requested Requested status (undefined = unchanged).
 * @param target Direction to test.
 */
export function isTransition(
  current: UnitStatus,
  requested: UnitStatus | undefined,
  target: UnitStatus,
): boolean {
  return requested === target && current !== target;
}

/**
 * `skip`/`take` for offset pagination.
 * @param query Parsed list query.
 */
export function pageArgs(query: Pick<ListQuery, 'page' | 'pageSize'>): {
  skip: number;
  take: number;
} {
  return { skip: (query.page - 1) * query.pageSize, take: query.pageSize };
}

/**
 * Case-insensitive name/code search condition (empty when no search term).
 * @param search Search term from the query.
 */
export function searchWhere(search: string | undefined): {
  OR?: ({ name: Prisma.StringFilter } | { code: Prisma.StringFilter })[];
} {
  if (!search) return {};
  return {
    OR: [
      { name: { contains: search, mode: 'insensitive' } },
      { code: { contains: search, mode: 'insensitive' } },
    ],
  };
}

/**
 * Removes every subsystem grant on a unit that is being deleted (plan.md section 6.3).
 * `user_subsystem_grants.scope_id` has no foreign key, so the deleting service does it in
 * its transaction, while it holds the unit's row lock (grant changes lock the unit too).
 * The caller must invalidate the access cache after the commit.
 * @param tx Transaction client.
 * @param scopeType Level of the unit.
 * @param id Unit id.
 * @returns Ids of the users who lost a grant (for the audit snapshot).
 */
export async function removeGrantsOnUnit(
  tx: PrismaTx,
  scopeType: GrantScopeType,
  id: string,
): Promise<string[]> {
  const grants = await tx.userSubsystemGrant.findMany({
    where: { scopeType, scopeId: id },
    select: { id: true, userId: true },
  });
  if (grants.length > 0) {
    await tx.userSubsystemGrant.deleteMany({ where: { id: { in: grants.map((g) => g.id) } } });
  }
  return [...new Set(grants.map((g) => g.userId))];
}
