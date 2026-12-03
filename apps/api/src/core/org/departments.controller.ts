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
import { type Department, type Paginated } from '@portal/shared';
import { CurrentUser, ManagedScope, Roles } from '../../common/auth/auth.decorators.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import { DepartmentsService } from './departments.service.js';
import {
  CreateDepartmentDto,
  DepartmentDto,
  DepartmentPageDto,
  IdParamDto,
  ListDepartmentsQueryDto,
  UpdateDepartmentDto,
} from './org.dto.js';

/** CRUD of departments (SUPER_ADMIN; ADMIN in departments of their properties). */
@ApiTags('departments')
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN)
@Roles('SUPER_ADMIN')
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  /** Lists departments. */
  @Get()
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ApiOperation({ summary: 'List departments' })
  @ApiOkResponse({ type: DepartmentPageDto })
  list(
    @Query() query: ListDepartmentsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Paginated<Department>> {
    return this.departments.list(query, user);
  }

  /** Returns one department. */
  @Get(':id')
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ManagedScope('DEPARTMENT', 'param:id')
  @ApiOperation({ summary: 'Get a department' })
  @ApiOkResponse({ type: DepartmentDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  get(@Param() { id }: IdParamDto): Promise<Department> {
    return this.departments.get(id);
  }

  /** Creates a department. */
  @Post()
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ManagedScope('PROPERTY', 'body:propertyId', 'parent')
  @ApiOperation({
    summary: 'Create a department',
    description: 'Errors: ORG_PARENT_NOT_FOUND (422), ORG_PARENT_INACTIVE, ORG_CODE_TAKEN (409).',
  })
  @ApiCreatedResponse({ type: DepartmentDto })
  @ApiErrors(HttpStatus.CONFLICT, HttpStatus.UNPROCESSABLE_ENTITY)
  create(@Body() body: CreateDepartmentDto): Promise<Department> {
    return this.departments.create(body);
  }

  /** Updates a department. */
  @Patch(':id')
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ManagedScope('DEPARTMENT', 'param:id')
  @ApiOperation({
    summary: 'Update a department',
    description: 'Conflicts: ORG_CODE_TAKEN, ORG_PARENT_INACTIVE (activation).',
  })
  @ApiOkResponse({ type: DepartmentDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT)
  update(@Param() { id }: IdParamDto, @Body() body: UpdateDepartmentDto): Promise<Department> {
    return this.departments.update(id, body);
  }

  /** Soft-deletes a department. */
  @Delete(':id')
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ManagedScope('DEPARTMENT', 'param:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a department (soft)' })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.NOT_FOUND)
  remove(@Param() { id }: IdParamDto): Promise<void> {
    return this.departments.remove(id);
  }
}
