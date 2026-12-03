import { Controller, Get, HttpStatus, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type AuditLog, type Paginated } from '@portal/shared';
import { CurrentUser, Roles } from '../../common/auth/auth.decorators.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import { AuditLogPageDto, ListAuditLogsQueryDto } from './audit.dto.js';
import { AuditLogsService } from './audit-logs.service.js';

/**
 * Audit log (plan.md section 10). Super Admins read everything; Admins read entries
 * about their scope and their own actions, without other people's IP/User-Agent.
 */
@ApiTags('audit')
@ApiCookieAuth()
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN)
@Roles('SUPER_ADMIN', 'ADMIN')
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly auditLogs: AuditLogsService) {}

  /** Lists audit entries, newest first. */
  @Get()
  @ApiOperation({
    summary: 'List audit entries',
    description: 'Newest first. Admins see entries about their scope and their own actions.',
  })
  @ApiOkResponse({ type: AuditLogPageDto })
  list(
    @Query() query: ListAuditLogsQueryDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<Paginated<AuditLog>> {
    return this.auditLogs.list(query, actor);
  }
}
