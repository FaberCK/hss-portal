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
import { type Division, type Paginated } from '@portal/shared';
import { CurrentUser, ManagedScope, Roles } from '../../common/auth/auth.decorators.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import { DivisionsService } from './divisions.service.js';
import {
  CreateDivisionDto,
  DivisionDto,
  DivisionPageDto,
  IdParamDto,
  ListDivisionsQueryDto,
  UpdateDivisionDto,
} from './org.dto.js';

/** CRUD of divisions (SUPER_ADMIN; ADMIN reads divisions containing a managed property). */
@ApiTags('divisions')
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN)
@Roles('SUPER_ADMIN')
@Controller('divisions')
export class DivisionsController {
  constructor(private readonly divisions: DivisionsService) {}

  /** Lists divisions. */
  @Get()
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ApiOperation({ summary: 'List divisions' })
  @ApiOkResponse({ type: DivisionPageDto })
  list(
    @Query() query: ListDivisionsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Paginated<Division>> {
    return this.divisions.list(query, user);
  }

  /** Returns one division. */
  @Get(':id')
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ManagedScope('DIVISION', 'param:id')
  @ApiOperation({ summary: 'Get a division' })
  @ApiOkResponse({ type: DivisionDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  get(@Param() { id }: IdParamDto): Promise<Division> {
    return this.divisions.get(id);
  }

  /** Creates a division. */
  @Post()
  @ApiOperation({
    summary: 'Create a division',
    description: 'Errors: ORG_PARENT_NOT_FOUND (422), ORG_PARENT_INACTIVE, ORG_CODE_TAKEN (409).',
  })
  @ApiCreatedResponse({ type: DivisionDto })
  @ApiErrors(HttpStatus.CONFLICT, HttpStatus.UNPROCESSABLE_ENTITY)
  create(@Body() body: CreateDivisionDto): Promise<Division> {
    return this.divisions.create(body);
  }

  /** Updates a division. */
  @Patch(':id')
  @ApiOperation({
    summary: 'Update a division',
    description:
      'Conflicts: ORG_CODE_TAKEN, ORG_UNIT_HAS_ACTIVE_CHILDREN (deactivation), ORG_PARENT_INACTIVE (activation).',
  })
  @ApiOkResponse({ type: DivisionDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT)
  update(@Param() { id }: IdParamDto, @Body() body: UpdateDivisionDto): Promise<Division> {
    return this.divisions.update(id, body);
  }

  /** Soft-deletes a division. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a division (soft)',
    description: 'Conflict: ORG_UNIT_HAS_CHILDREN while properties exist.',
  })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT)
  remove(@Param() { id }: IdParamDto): Promise<void> {
    return this.divisions.remove(id);
  }
}
