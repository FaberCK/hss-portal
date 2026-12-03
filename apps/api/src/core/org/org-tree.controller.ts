import { Controller, Get, HttpStatus, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type OrgTree } from '@portal/shared';
import { CurrentUser, Roles } from '../../common/auth/auth.decorators.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import { OrgTreeDto, OrgTreeQueryDto } from './org.dto.js';
import { OrgTreeService } from './org-tree.service.js';

/** The whole structure in one call (SUPER_ADMIN; ADMIN sees the part they manage). */
@ApiTags('org')
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN)
@Roles('SUPER_ADMIN', 'ADMIN')
@Controller('org')
export class OrgTreeController {
  constructor(private readonly tree: OrgTreeService) {}

  /** Returns the organizational tree. */
  @Get('tree')
  @ApiOperation({
    summary: 'Organizational tree',
    description:
      'Organization → Division → Property → Department, plus HUBs with property ids. Includes inactive units, never deleted ones. Admins get their organization with the divisions, properties and departments they manage and their HUBs.',
  })
  @ApiOkResponse({ type: OrgTreeDto })
  getTree(
    @Query() query: OrgTreeQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OrgTree> {
    return this.tree.getTree(query.organizationId, user);
  }
}
