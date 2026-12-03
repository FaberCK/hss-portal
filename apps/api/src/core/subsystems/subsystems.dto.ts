/**
 * DTO classes of the subsystem and grant endpoints, generated from the shared Zod schemas.
 */
import {
  grantListSchema,
  meAccessSchema,
  replaceGrantsSchema,
  subsystemKeyParamSchema,
  subsystemListSchema,
  subsystemPermissionListSchema,
  subsystemRoleListSchema,
  subsystemSchema,
  updateSubsystemSchema,
} from '@portal/shared';
import { createZodDto } from '../../common/zod/zod-dto.js';

/** Path parameter `:key`. */
export class SubsystemKeyParamDto extends createZodDto(subsystemKeyParamSchema) {}
/** A subsystem. */
export class SubsystemDto extends createZodDto(subsystemSchema, 'output') {}
/** List of subsystems. */
export class SubsystemListDto extends createZodDto(subsystemListSchema, 'output') {}
/** Body of `PATCH /subsystems/:key`. */
export class UpdateSubsystemDto extends createZodDto(updateSubsystemSchema) {}
/** A subsystem's permission catalog. */
export class SubsystemPermissionListDto extends createZodDto(
  subsystemPermissionListSchema,
  'output',
) {}
/** A subsystem's roles. */
export class SubsystemRoleListDto extends createZodDto(subsystemRoleListSchema, 'output') {}
/** Body of `PUT /users/:id/subsystem-grants`. */
export class ReplaceGrantsDto extends createZodDto(replaceGrantsSchema) {}
/** A user's subsystem grants. */
export class GrantListDto extends createZodDto(grantListSchema, 'output') {}
/** Response of `GET /me/access`. */
export class MeAccessDto extends createZodDto(meAccessSchema, 'output') {}
