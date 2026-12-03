import { Controller, Get, HttpStatus, Param } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequireSubsystemPermission } from '../../common/auth/auth.decorators.js';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import { DemoPropertyParamDto } from '../demo/demo.dto.js';

/**
 * Template controller: every route needs `@RequireSubsystemPermission` (set a default on
 * the class, override per handler). Routes about one unit pass `scope` so the grant is
 * checked on that unit or above it. Replace the param DTO with your own shared schema.
 */
@ApiTags('subsystem: template')
@ApiCookieAuth()
@ApiErrors(
  HttpStatus.BAD_REQUEST,
  HttpStatus.UNAUTHORIZED,
  HttpStatus.FORBIDDEN,
  HttpStatus.NOT_FOUND,
)
@RequireSubsystemPermission('template', 'items.read')
@Controller('s/template')
export class TemplateController {
  /** Example route about one property. */
  @Get('properties/:propertyId/items')
  @RequireSubsystemPermission('template', 'items.read', {
    type: 'PROPERTY',
    from: 'param:propertyId',
  })
  @ApiOperation({ summary: 'Template: list items of a property' })
  items(@Param() { propertyId }: DemoPropertyParamDto): { propertyId: string; items: [] } {
    return { propertyId, items: [] };
  }
}
