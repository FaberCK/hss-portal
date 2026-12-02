import { Injectable } from '@nestjs/common';
import { type AuditAction } from '@portal/shared';
import { getRequestContext } from '../../common/context/request-context.js';
import { Prisma } from '../../generated/prisma/client.js';
import { type PrismaTx } from '../../prisma/prisma.service.js';

/** One audit entry to record. */
export interface AuditEntry {
  action: AuditAction;
  /** Entity kind, e.g. `DIVISION`. */
  entityType: string;
  entityId: string | null;
  /** State before the change; omit for creations. */
  before?: object | null;
  /** State after the change. */
  after?: object | null;
  /**
   * Overrides the actor from the request context: for events where the request has no
   * authenticated user yet but the actor is known (a successful sign-in, an accepted
   * invitation).
   */
  actorUserId?: string | null;
}

/**
 * Writes the append-only audit log (plan.md sections 6.2 and 8).
 *
 * Entries are written with the transaction client of the change they describe, so a
 * change and its audit record commit or roll back together: there is never a change
 * without a record or a record of a change that did not happen. The actor, IP and
 * User-Agent come from the request context captured by `RequestContextInterceptor`.
 */
@Injectable()
export class AuditService {
  /**
   * Records an entry inside the caller's transaction.
   * @param tx Transaction client of the change being audited.
   * @param entry What changed.
   */
  async record(tx: PrismaTx, entry: AuditEntry): Promise<void> {
    const context = getRequestContext();
    await tx.auditLog.create({
      data: {
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        before: toJson(entry.before),
        after: toJson(entry.after),
        actorUserId:
          entry.actorUserId !== undefined ? entry.actorUserId : (context?.actorUserId ?? null),
        ip: context?.ip ?? null,
        userAgent: context?.userAgent ?? null,
      },
    });
  }
}

/** Serializes a snapshot (dates become ISO strings); null becomes SQL NULL. */
function toJson(value: object | null | undefined): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (value === null || value === undefined) return Prisma.DbNull;
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
