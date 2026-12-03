/** Nest DTO classes of the audit log read API, generated from the shared Zod schemas. */
import { auditLogSchema, listAuditLogsQuerySchema, paginatedSchema } from '@portal/shared';
import { createZodDto } from '../../common/zod/zod-dto.js';

/** Query of `GET /audit-logs`. */
export class ListAuditLogsQueryDto extends createZodDto(listAuditLogsQuerySchema) {}
/** One page of audit entries. */
export class AuditLogPageDto extends createZodDto(paginatedSchema(auditLogSchema), 'output') {}
