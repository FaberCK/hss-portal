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
import { type Hub, type Paginated } from '@portal/shared';
import { CurrentUser, ManagedScope, Roles } from '../../common/auth/auth.decorators.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import { HubsService } from './hubs.service.js';
import {
  CreateHubDto,
  HubDto,
  HubPageDto,
  IdParamDto,
  ListHubsQueryDto,
  ReplaceHubPropertiesDto,
  UpdateHubDto,
} from './org.dto.js';

/** CRUD of HUBs and their property sets (SUPER_ADMIN write; ADMIN reads assigned HUBs). */
@ApiTags('hubs')
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN)
@Roles('SUPER_ADMIN')
@Controller('hubs')
export class HubsController {
  constructor(private readonly hubs: HubsService) {}

  /** Lists HUBs. */
  @Get()
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ApiOperation({ summary: 'List HUBs' })
  @ApiOkResponse({ type: HubPageDto })
  list(
    @Query() query: ListHubsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Paginated<Hub>> {
    return this.hubs.list(query, user);
  }

  /** Returns one HUB. */
  @Get(':id')
  @Roles('SUPER_ADMIN', 'ADMIN')
  @ManagedScope('HUB', 'param:id')
  @ApiOperation({ summary: 'Get a HUB' })
  @ApiOkResponse({ type: HubDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  get(@Param() { id }: IdParamDto): Promise<Hub> {
    return this.hubs.get(id);
  }

  /** Creates a HUB. */
  @Post()
  @ApiOperation({
    summary: 'Create a HUB',
    description: 'Errors: ORG_PARENT_NOT_FOUND (422), ORG_PARENT_INACTIVE, ORG_CODE_TAKEN (409).',
  })
  @ApiCreatedResponse({ type: HubDto })
  @ApiErrors(HttpStatus.CONFLICT, HttpStatus.UNPROCESSABLE_ENTITY)
  create(@Body() body: CreateHubDto): Promise<Hub> {
    return this.hubs.create(body);
  }

  /** Updates a HUB. */
  @Patch(':id')
  @ApiOperation({
    summary: 'Update a HUB',
    description: 'Conflicts: ORG_CODE_TAKEN, ORG_PARENT_INACTIVE (activation).',
  })
  @ApiOkResponse({ type: HubDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT)
  update(@Param() { id }: IdParamDto, @Body() body: UpdateHubDto): Promise<Hub> {
    return this.hubs.update(id, body);
  }

  /** Replaces the properties of a HUB. */
  @Put(':id/properties')
  @ApiOperation({
    summary: 'Replace the properties of a HUB',
    description:
      'Sets the complete property list. Error: ORG_HUB_PROPERTY_INVALID (422) for properties that are missing, deleted, newly added while inactive, or from another organization.',
  })
  @ApiOkResponse({ type: HubDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.UNPROCESSABLE_ENTITY)
  replaceProperties(
    @Param() { id }: IdParamDto,
    @Body() body: ReplaceHubPropertiesDto,
  ): Promise<Hub> {
    return this.hubs.replaceProperties(id, body);
  }

  /** Soft-deletes a HUB. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a HUB (soft)', description: 'Removes all property links.' })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.NOT_FOUND)
  remove(@Param() { id }: IdParamDto): Promise<void> {
    return this.hubs.remove(id);
  }
}
