/**
 * Zod schemas of the audit log read API (`GET /audit-logs`, plan.md section 10). Entries
 * carry codes (`action`, `entityType`) that clients translate; nothing here is localized.
 */
import { z } from 'zod';
import { listQuerySchema } from '../common/pagination.js';
import { idSchema } from '../org/org.schemas.js';

/** Kinds of entities audit entries are about. */
export const auditEntityTypeSchema = z.enum([
  'ORGANIZATION',
  'DIVISION',
  'PROPERTY',
  'DEPARTMENT',
  'HUB',
  'USER',
  'SUBSYSTEM',
  'SYSTEM',
]);
/** Kind of entity an audit entry is about. */
export type AuditEntityType = z.infer<typeof auditEntityTypeSchema>;

/** Action code filter: `<entity>.<verb>` as written by the API (see `AuditAction`). */
const auditActionFilterSchema = z
  .string()
  .max(60)
  .regex(/^[a-z_]+\.[a-z_]+$/, 'audit action code');

/** Query of `GET /audit-logs`; newest entries first. */
export const listAuditLogsQuerySchema = listQuerySchema.omit({ search: true, order: true }).extend({
  action: auditActionFilterSchema.optional(),
  entityType: auditEntityTypeSchema.optional(),
  entityId: idSchema.optional(),
  actorUserId: idSchema.optional(),
  /** Inclusive lower bound (ISO date-time). */
  from: z.iso.datetime({ offset: true }).optional(),
  /** Exclusive upper bound (ISO date-time). */
  to: z.iso.datetime({ offset: true }).optional(),
});
/** Query of `GET /audit-logs`. */
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;

/** The user who made a change, as shown in the audit log. */
export const auditActorSchema = z.object({
  id: idSchema,
  email: z.string(),
  firstName: z.string(),
  lastName: z.string(),
});

/** One audit entry as returned by the API. */
export const auditLogSchema = z.object({
  id: idSchema,
  action: z.string(),
  entityType: z.string(),
  entityId: idSchema.nullable(),
  /**
   * Current display name of the entity (unit name, user's full name, subsystem key), also
   * for deleted entities; null when it no longer exists.
   */
  entityName: z.string().nullable(),
  actor: auditActorSchema.nullable(),
  /** Snapshots of the change (JSON); their fields are entity fields, not text. */
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
  /** Client address and User-Agent of the change: Super Admins only (null for Admins). */
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
/** One audit entry as returned by the API. */
export type AuditLog = z.infer<typeof auditLogSchema>;
