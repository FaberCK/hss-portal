import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { type Organization, type Paginated } from '@portal/shared';
import { Roles } from '../../common/auth/auth.decorators.js';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import {
  CreateOrganizationDto,
  IdParamDto,
  ListOrganizationsQueryDto,
  OrganizationDto,
  OrganizationPageDto,
  UpdateOrganizationDto,
} from './org.dto.js';
import { OrganizationsService } from './organizations.service.js';

/** CRUD of organizations (SUPER_ADMIN only). */
@ApiTags('organizations')
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN)
@Roles('SUPER_ADMIN')
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  /** Lists organizations. */
  @Get()
  @ApiOperation({ summary: 'List organizations' })
  @ApiOkResponse({ type: OrganizationPageDto })
  list(@Query() query: ListOrganizationsQueryDto): Promise<Paginated<Organization>> {
    return this.organizations.list(query);
  }

  /** Returns one organization. */
  @Get(':id')
  @ApiOperation({ summary: 'Get an organization' })
  @ApiOkResponse({ type: OrganizationDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  get(@Param() { id }: IdParamDto): Promise<Organization> {
    return this.organizations.get(id);
  }

  /** Creates an organization. */
  @Post()
  @ApiOperation({ summary: 'Create an organization', description: 'Conflict: ORG_CODE_TAKEN.' })
  @ApiCreatedResponse({ type: OrganizationDto })
  @ApiErrors(HttpStatus.CONFLICT)
  create(@Body() body: CreateOrganizationDto): Promise<Organization> {
    return this.organizations.create(body);
  }

  /** Updates an organization. */
  @Patch(':id')
  @ApiOperation({
    summary: 'Update an organization',
    description: 'Conflicts: ORG_CODE_TAKEN, ORG_UNIT_HAS_ACTIVE_CHILDREN (deactivation).',
  })
  @ApiOkResponse({ type: OrganizationDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT)
  update(@Param() { id }: IdParamDto, @Body() body: UpdateOrganizationDto): Promise<Organization> {
    return this.organizations.update(id, body);
  }

  /** Soft-deletes an organization. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete an organization (soft)',
    description: 'Conflict: ORG_UNIT_HAS_CHILDREN while divisions or HUBs exist.',
  })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT)
  remove(@Param() { id }: IdParamDto): Promise<void> {
    return this.organizations.remove(id);
  }
}
