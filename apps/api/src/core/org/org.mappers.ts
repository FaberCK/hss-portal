/**
 * Mapping from database rows to API response shapes. Keeps Prisma types out of the HTTP
 * contract (e.g. `deletedAt` is internal, dates become ISO strings).
 */
import {
  type Department as DepartmentResponse,
  type Division as DivisionResponse,
  type Property as PropertyResponse,
  type Hub as HubResponse,
  type Organization as OrganizationResponse,
} from '@portal/shared';
import {
  type Department,
  type Division,
  type Property,
  type Hub,
  type Organization,
} from '../../generated/prisma/client.js';

/** Converts an organization row. */
export function toOrganizationDto(row: Organization): OrganizationResponse {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    status: row.status,
    defaultLocale: row.defaultLocale,
    defaultTimezone: row.defaultTimezone,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Converts a division row. */
export function toDivisionDto(row: Division): DivisionResponse {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    code: row.code,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Converts a property row. */
export function toPropertyDto(row: Property): PropertyResponse {
  return {
    id: row.id,
    organizationId: row.organizationId,
    divisionId: row.divisionId,
    name: row.name,
    code: row.code,
    address: row.address,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Converts a catalog department row with the properties it is assigned to. */
export function toDepartmentDto(
  row: Department & { assignments: { propertyId: string }[] },
): DepartmentResponse {
  return {
    id: row.id,
    organizationId: row.organizationId,
    propertyIds: row.assignments.map((a) => a.propertyId).sort(),
    name: row.name,
    code: row.code,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Converts a HUB row together with the ids of its properties. */
export function toHubDto(row: Hub & { properties: { propertyId: string }[] }): HubResponse {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    code: row.code,
    description: row.description,
    status: row.status,
    propertyIds: row.properties.map((link) => link.propertyId).sort(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
