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
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { type Paginated, type Property, type PropertyDepartmentList } from '@portal/shared';
import { CurrentUser, ManagedScope, Roles } from '../../common/auth/auth.decorators.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import { PropertiesService } from './properties.service.js';
import { PropertyDepartmentsService } from './property-departments.service.js';
import {
  CreatePropertyDto,
  PropertyDto,
  PropertyPageDto,
  IdParamDto,
  ListPropertiesQueryDto,
  PropertyDepartmentListDto,
  ReplacePropertyDepartmentsDto,
  UpdatePropertyDto,
} from './org.dto.js';

/** CRUD of properties (SUPER_ADMIN write; ADMIN reads and edits name/address of own). */
@ApiTags('properties')
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN)
@Roles('SUPER_ADMIN')
@Controller('properties')
export class PropertiesController {
  constructor(
    private readonly properties: PropertiesService,
    private readonly departments: PropertyDepartmentsService,
  ) {}

  /** Departments assigned to a property (Phase 6a). */
  @Get(':id/departments')
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ManagedScope('PROPERTY', 'param:id')
  @ApiOperation({ summary: 'List the departments of a property' })
  @ApiOkResponse({ type: PropertyDepartmentListDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  listDepartments(@Param() { id }: IdParamDto): Promise<PropertyDepartmentList> {
    return this.departments.list(id);
  }

  /** Replaces the catalog departments assigned to a property (Phase 6a). */
  @Put(':id/departments')
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ManagedScope('PROPERTY', 'param:id')
  @ApiOperation({
    summary: 'Replace the departments of a property',
    description:
      'Errors: ORG_PROPERTY_DEPARTMENT_INVALID (422), ORG_UNIT_HAS_CHILDREN (409, members ' +
      'in a department being removed), ORG_PARENT_INACTIVE (409, adding to an inactive property).',
  })
  @ApiOkResponse({ type: PropertyDepartmentListDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT, HttpStatus.UNPROCESSABLE_ENTITY)
  replaceDepartments(
    @Param() { id }: IdParamDto,
    @Body() body: ReplacePropertyDepartmentsDto,
  ): Promise<PropertyDepartmentList> {
    return this.departments.replace(id, body);
  }

  /** Lists properties. */
  @Get()
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ApiOperation({ summary: 'List properties' })
  @ApiOkResponse({ type: PropertyPageDto })
  list(
    @Query() query: ListPropertiesQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Paginated<Property>> {
    return this.properties.list(query, user);
  }

  /** Returns one property. */
  @Get(':id')
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ManagedScope('PROPERTY', 'param:id')
  @ApiOperation({ summary: 'Get a property' })
  @ApiOkResponse({ type: PropertyDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  get(@Param() { id }: IdParamDto): Promise<Property> {
    return this.properties.get(id);
  }

  /** Creates a property. */
  @Post()
  @ApiOperation({
    summary: 'Create a property',
    description: 'Errors: ORG_PARENT_NOT_FOUND (422), ORG_PARENT_INACTIVE, ORG_CODE_TAKEN (409).',
  })
  @ApiCreatedResponse({ type: PropertyDto })
  @ApiErrors(HttpStatus.CONFLICT, HttpStatus.UNPROCESSABLE_ENTITY)
  create(@Body() body: CreatePropertyDto): Promise<Property> {
    return this.properties.create(body);
  }

  /** Updates a property. */
  @Patch(':id')
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ManagedScope('PROPERTY', 'param:id')
  @ApiOperation({
    summary: 'Update a property',
    description:
      'Admins may change name and address of their properties (other fields: 403). Conflicts: ORG_CODE_TAKEN, ORG_UNIT_HAS_ACTIVE_CHILDREN (deactivation), ORG_PARENT_INACTIVE (activation).',
  })
  @ApiOkResponse({ type: PropertyDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT)
  update(@Param() { id }: IdParamDto, @Body() body: UpdatePropertyDto): Promise<Property> {
    return this.properties.update(id, body);
  }

  /** Soft-deletes a property. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a property (soft)',
    description:
      'Conflict: ORG_UNIT_HAS_CHILDREN while departments exist. Removes the property from its HUBs and from Admin scopes.',
  })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT)
  remove(@Param() { id }: IdParamDto): Promise<void> {
    return this.properties.remove(id);
  }
}
