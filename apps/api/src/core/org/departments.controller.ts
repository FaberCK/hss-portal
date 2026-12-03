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

/** CRUD of departments (SUPER_ADMIN; ADMIN in own properties from Phase 3). */
@ApiTags('departments')
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED)
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  /** Lists departments. */
  @Get()
  @ApiOperation({ summary: 'List departments' })
  @ApiOkResponse({ type: DepartmentPageDto })
  list(@Query() query: ListDepartmentsQueryDto): Promise<Paginated<Department>> {
    return this.departments.list(query);
  }

  /** Returns one department. */
  @Get(':id')
  @ApiOperation({ summary: 'Get a department' })
  @ApiOkResponse({ type: DepartmentDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  get(@Param() { id }: IdParamDto): Promise<Department> {
    return this.departments.get(id);
  }

  /** Creates a department. */
  @Post()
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
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a department (soft)' })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.NOT_FOUND)
  remove(@Param() { id }: IdParamDto): Promise<void> {
    return this.departments.remove(id);
  }
}
