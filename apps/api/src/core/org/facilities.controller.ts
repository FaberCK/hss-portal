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
import { type Facility, type Paginated } from '@portal/shared';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import { FacilitiesService } from './facilities.service.js';
import {
  CreateFacilityDto,
  FacilityDto,
  FacilityPageDto,
  IdParamDto,
  ListFacilitiesQueryDto,
  UpdateFacilityDto,
} from './org.dto.js';

/** CRUD of facilities (SUPER_ADMIN write; ADMIN read + edit own from Phase 3). */
@ApiTags('facilities')
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED)
@Controller('facilities')
export class FacilitiesController {
  constructor(private readonly facilities: FacilitiesService) {}

  /** Lists facilities. */
  @Get()
  @ApiOperation({ summary: 'List facilities' })
  @ApiOkResponse({ type: FacilityPageDto })
  list(@Query() query: ListFacilitiesQueryDto): Promise<Paginated<Facility>> {
    return this.facilities.list(query);
  }

  /** Returns one facility. */
  @Get(':id')
  @ApiOperation({ summary: 'Get a facility' })
  @ApiOkResponse({ type: FacilityDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  get(@Param() { id }: IdParamDto): Promise<Facility> {
    return this.facilities.get(id);
  }

  /** Creates a facility. */
  @Post()
  @ApiOperation({
    summary: 'Create a facility',
    description: 'Errors: ORG_PARENT_NOT_FOUND (422), ORG_PARENT_INACTIVE, ORG_CODE_TAKEN (409).',
  })
  @ApiCreatedResponse({ type: FacilityDto })
  @ApiErrors(HttpStatus.CONFLICT, HttpStatus.UNPROCESSABLE_ENTITY)
  create(@Body() body: CreateFacilityDto): Promise<Facility> {
    return this.facilities.create(body);
  }

  /** Updates a facility. */
  @Patch(':id')
  @ApiOperation({
    summary: 'Update a facility',
    description:
      'Conflicts: ORG_CODE_TAKEN, ORG_UNIT_HAS_ACTIVE_CHILDREN (deactivation), ORG_PARENT_INACTIVE (activation).',
  })
  @ApiOkResponse({ type: FacilityDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT)
  update(@Param() { id }: IdParamDto, @Body() body: UpdateFacilityDto): Promise<Facility> {
    return this.facilities.update(id, body);
  }

  /** Soft-deletes a facility. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a facility (soft)',
    description:
      'Conflict: ORG_UNIT_HAS_CHILDREN while departments exist. Removes the facility from its HUBs.',
  })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT)
  remove(@Param() { id }: IdParamDto): Promise<void> {
    return this.facilities.remove(id);
  }
}
