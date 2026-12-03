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
import { type Property, type Paginated } from '@portal/shared';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import { PropertiesService } from './properties.service.js';
import {
  CreatePropertyDto,
  PropertyDto,
  PropertyPageDto,
  IdParamDto,
  ListPropertiesQueryDto,
  UpdatePropertyDto,
} from './org.dto.js';

/** CRUD of properties (SUPER_ADMIN write; ADMIN read + edit own from Phase 3). */
@ApiTags('properties')
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED)
@Controller('properties')
export class PropertiesController {
  constructor(private readonly properties: PropertiesService) {}

  /** Lists properties. */
  @Get()
  @ApiOperation({ summary: 'List properties' })
  @ApiOkResponse({ type: PropertyPageDto })
  list(@Query() query: ListPropertiesQueryDto): Promise<Paginated<Property>> {
    return this.properties.list(query);
  }

  /** Returns one property. */
  @Get(':id')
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
  @ApiOperation({
    summary: 'Update a property',
    description:
      'Conflicts: ORG_CODE_TAKEN, ORG_UNIT_HAS_ACTIVE_CHILDREN (deactivation), ORG_PARENT_INACTIVE (activation).',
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
      'Conflict: ORG_UNIT_HAS_CHILDREN while departments exist. Removes the property from its HUBs.',
  })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT)
  remove(@Param() { id }: IdParamDto): Promise<void> {
    return this.properties.remove(id);
  }
}
