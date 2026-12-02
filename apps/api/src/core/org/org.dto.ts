/**
 * Request/response DTO classes of the org module, generated from the shared Zod schemas
 * (single source of truth for validation, types and Swagger).
 */
import {
  createDepartmentSchema,
  createDivisionSchema,
  createFacilitySchema,
  createHubSchema,
  createOrganizationSchema,
  departmentSchema,
  divisionSchema,
  facilitySchema,
  hubSchema,
  idParamSchema,
  listDepartmentsQuerySchema,
  listDivisionsQuerySchema,
  listFacilitiesQuerySchema,
  listHubsQuerySchema,
  listOrganizationsQuerySchema,
  organizationSchema,
  orgTreeQuerySchema,
  orgTreeSchema,
  paginatedSchema,
  replaceHubFacilitiesSchema,
  updateDepartmentSchema,
  updateDivisionSchema,
  updateFacilitySchema,
  updateHubSchema,
  updateOrganizationSchema,
} from '@portal/shared';
import { createZodDto } from '../../common/zod/zod-dto.js';

/** Path parameter `:id`. */
export class IdParamDto extends createZodDto(idParamSchema) {}

/** Body of `POST /organizations`. */
export class CreateOrganizationDto extends createZodDto(createOrganizationSchema) {}
/** Body of `PATCH /organizations/:id`. */
export class UpdateOrganizationDto extends createZodDto(updateOrganizationSchema) {}
/** Query of `GET /organizations`. */
export class ListOrganizationsQueryDto extends createZodDto(listOrganizationsQuerySchema) {}
/** Organization response. */
export class OrganizationDto extends createZodDto(organizationSchema, 'output') {}
/** Page of organizations. */
export class OrganizationPageDto extends createZodDto(
  paginatedSchema(organizationSchema),
  'output',
) {}

/** Body of `POST /divisions`. */
export class CreateDivisionDto extends createZodDto(createDivisionSchema) {}
/** Body of `PATCH /divisions/:id`. */
export class UpdateDivisionDto extends createZodDto(updateDivisionSchema) {}
/** Query of `GET /divisions`. */
export class ListDivisionsQueryDto extends createZodDto(listDivisionsQuerySchema) {}
/** Division response. */
export class DivisionDto extends createZodDto(divisionSchema, 'output') {}
/** Page of divisions. */
export class DivisionPageDto extends createZodDto(paginatedSchema(divisionSchema), 'output') {}

/** Body of `POST /facilities`. */
export class CreateFacilityDto extends createZodDto(createFacilitySchema) {}
/** Body of `PATCH /facilities/:id`. */
export class UpdateFacilityDto extends createZodDto(updateFacilitySchema) {}
/** Query of `GET /facilities`. */
export class ListFacilitiesQueryDto extends createZodDto(listFacilitiesQuerySchema) {}
/** Facility response. */
export class FacilityDto extends createZodDto(facilitySchema, 'output') {}
/** Page of facilities. */
export class FacilityPageDto extends createZodDto(paginatedSchema(facilitySchema), 'output') {}

/** Body of `POST /departments`. */
export class CreateDepartmentDto extends createZodDto(createDepartmentSchema) {}
/** Body of `PATCH /departments/:id`. */
export class UpdateDepartmentDto extends createZodDto(updateDepartmentSchema) {}
/** Query of `GET /departments`. */
export class ListDepartmentsQueryDto extends createZodDto(listDepartmentsQuerySchema) {}
/** Department response. */
export class DepartmentDto extends createZodDto(departmentSchema, 'output') {}
/** Page of departments. */
export class DepartmentPageDto extends createZodDto(paginatedSchema(departmentSchema), 'output') {}

/** Body of `POST /hubs`. */
export class CreateHubDto extends createZodDto(createHubSchema) {}
/** Body of `PATCH /hubs/:id`. */
export class UpdateHubDto extends createZodDto(updateHubSchema) {}
/** Query of `GET /hubs`. */
export class ListHubsQueryDto extends createZodDto(listHubsQuerySchema) {}
/** Body of `PUT /hubs/:id/facilities`. */
export class ReplaceHubFacilitiesDto extends createZodDto(replaceHubFacilitiesSchema) {}
/** HUB response. */
export class HubDto extends createZodDto(hubSchema, 'output') {}
/** Page of HUBs. */
export class HubPageDto extends createZodDto(paginatedSchema(hubSchema), 'output') {}

/** Query of `GET /org/tree`. */
export class OrgTreeQueryDto extends createZodDto(orgTreeQuerySchema) {}
/** Response of `GET /org/tree`. */
export class OrgTreeDto extends createZodDto(orgTreeSchema, 'output') {}
