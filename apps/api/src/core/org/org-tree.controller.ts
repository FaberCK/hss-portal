import { Controller, Get, HttpStatus, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type OrgTree } from '@portal/shared';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import { OrgTreeDto, OrgTreeQueryDto } from './org.dto.js';
import { OrgTreeService } from './org-tree.service.js';

/** The whole structure in one call (SUPER_ADMIN / ADMIN filtered by scope from Phase 3). */
@ApiTags('org')
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED)
@Controller('org')
export class OrgTreeController {
  constructor(private readonly tree: OrgTreeService) {}

  /** Returns the organizational tree. */
  @Get('tree')
  @ApiOperation({
    summary: 'Organizational tree',
    description:
      'Organization → Division → Property → Department, plus HUBs with property ids. Includes inactive units, never deleted ones.',
  })
  @ApiOkResponse({ type: OrgTreeDto })
  getTree(@Query() query: OrgTreeQueryDto): Promise<OrgTree> {
    return this.tree.getTree(query.organizationId);
  }
}
