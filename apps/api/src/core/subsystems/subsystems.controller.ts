import { Body, Controller, Get, HttpStatus, Param, Patch } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type SubsystemInfo,
  type SubsystemList,
  type SubsystemPermissionList,
  type SubsystemRoleList,
} from '@portal/shared';
import { Roles } from '../../common/auth/auth.decorators.js';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import {
  SubsystemDto,
  SubsystemKeyParamDto,
  SubsystemListDto,
  SubsystemPermissionListDto,
  SubsystemRoleListDto,
  UpdateSubsystemDto,
} from './subsystems.dto.js';
import { SubsystemsService } from './subsystems.service.js';

/**
 * The subsystem catalog (plan.md section 10). Admins read it to grant access to their
 * users; only Super Admins switch subsystems on and off. The catalog is the same for
 * every administrator, so the `:key` routes need no scope check.
 */
@ApiTags('subsystems')
@ApiCookieAuth()
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN)
@Roles('SUPER_ADMIN', 'ADMIN')
@Controller('subsystems')
export class SubsystemsController {
  constructor(private readonly subsystems: SubsystemsService) {}

  /** Lists the subsystems. */
  @Get()
  @ApiOperation({ summary: 'List subsystems' })
  @ApiOkResponse({ type: SubsystemListDto })
  list(): Promise<SubsystemList> {
    return this.subsystems.list();
  }

  /** Switches a subsystem on or off. */
  @Patch(':key')
  @Roles('SUPER_ADMIN')
  @ApiOperation({
    summary: 'Enable or disable a subsystem',
    description: 'A disabled subsystem refuses all requests (SUBSYSTEM_DISABLED); grants are kept.',
  })
  @ApiOkResponse({ type: SubsystemDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  update(
    @Param() { key }: SubsystemKeyParamDto,
    @Body() body: UpdateSubsystemDto,
  ): Promise<SubsystemInfo> {
    return this.subsystems.update(key, body);
  }

  /** Lists a subsystem's roles. */
  @Get(':key/roles')
  @ApiOperation({ summary: "List a subsystem's roles and their permissions" })
  @ApiOkResponse({ type: SubsystemRoleListDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  roles(@Param() { key }: SubsystemKeyParamDto): Promise<SubsystemRoleList> {
    return this.subsystems.roles(key);
  }

  /** Lists a subsystem's permissions. */
  @Get(':key/permissions')
  @ApiOperation({ summary: "List a subsystem's permission catalog" })
  @ApiOkResponse({ type: SubsystemPermissionListDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  permissions(@Param() { key }: SubsystemKeyParamDto): Promise<SubsystemPermissionList> {
    return this.subsystems.permissions(key);
  }
}
