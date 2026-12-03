import { Body, Controller, Get, HttpStatus, Param, Post } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { type DemoNote, type DemoUnitView } from '@portal/shared';
import { CurrentUser, RequireSubsystemPermission } from '../../common/auth/auth.decorators.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import {
  CreateDemoNoteDto,
  DemoDepartmentParamDto,
  DemoNoteDto,
  DemoPropertyParamDto,
  DemoUnitViewDto,
} from './demo.dto.js';

/**
 * API of the `demo` subsystem under `/api/v1/s/demo`. Every route is guarded by a
 * permission from the manifest; routes about one unit name it in `scope`, so the grant
 * must be on that unit or above it. Nothing is stored: the handlers only echo what was
 * authorized, which is all the grant tests need.
 */
@ApiTags('subsystem: demo')
@ApiCookieAuth()
@ApiErrors(
  HttpStatus.BAD_REQUEST,
  HttpStatus.UNAUTHORIZED,
  HttpStatus.FORBIDDEN,
  HttpStatus.NOT_FOUND,
)
@RequireSubsystemPermission('demo', 'notes.read')
@Controller('s/demo')
export class DemoController {
  /** Readable anywhere the caller holds `notes.read`. */
  @Get('overview')
  @ApiOperation({ summary: 'Demo: requires notes.read anywhere' })
  @ApiOkResponse({ type: DemoUnitViewDto })
  overview(): DemoUnitView {
    return { subsystem: 'demo', unit: null, permission: 'notes.read' };
  }

  /** Reads a property's (imaginary) notes. */
  @Get('properties/:propertyId')
  @RequireSubsystemPermission('demo', 'notes.read', {
    type: 'PROPERTY',
    from: 'param:propertyId',
  })
  @ApiOperation({ summary: 'Demo: requires notes.read on the property or above' })
  @ApiOkResponse({ type: DemoUnitViewDto })
  property(@Param() { propertyId }: DemoPropertyParamDto): DemoUnitView {
    return {
      subsystem: 'demo',
      unit: { type: 'PROPERTY', id: propertyId },
      permission: 'notes.read',
    };
  }

  /** Reads a department's (imaginary) notes. */
  @Get('departments/:departmentId')
  @RequireSubsystemPermission('demo', 'notes.read', {
    type: 'DEPARTMENT',
    from: 'param:departmentId',
  })
  @ApiOperation({ summary: 'Demo: requires notes.read on the department or above' })
  @ApiOkResponse({ type: DemoUnitViewDto })
  department(@Param() { departmentId }: DemoDepartmentParamDto): DemoUnitView {
    return {
      subsystem: 'demo',
      unit: { type: 'DEPARTMENT', id: departmentId },
      permission: 'notes.read',
    };
  }

  /** "Creates" a note on a property (echoed, not stored). */
  @Post('properties/:propertyId/notes')
  @RequireSubsystemPermission('demo', 'notes.write', {
    type: 'PROPERTY',
    from: 'param:propertyId',
  })
  @ApiOperation({ summary: 'Demo: requires notes.write on the property or above' })
  @ApiCreatedResponse({ type: DemoNoteDto })
  createNote(
    @Param() { propertyId }: DemoPropertyParamDto,
    @Body() body: CreateDemoNoteDto,
    @CurrentUser() user: AuthenticatedUser,
  ): DemoNote {
    return { propertyId, text: body.text, authorId: user.id };
  }
}
