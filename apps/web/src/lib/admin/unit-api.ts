import {
  type Department,
  type Division,
  type Hub,
  type Organization,
  type OrgUnitType,
  type Property,
} from '@portal/shared';
import { api, unwrap } from '@/lib/api/client';

/** Any unit as returned by the API. */
export type UnitRecord = Organization | Division | Property | Department | Hub;

/** Editable fields of any unit (each level uses a subset; see `UnitDialog`). */
export interface UnitFields {
  name?: string;
  code?: string;
  status?: 'ACTIVE' | 'INACTIVE';
  address?: string | null;
  description?: string | null;
  defaultLocale?: string;
  defaultTimezone?: string;
}

/*
 * One function per verb that switches over the level. openapi-fetch types every path
 * separately, so the switch keeps each call fully typed instead of building paths from
 * strings. Bodies are validated by the form and again by the API.
 */

/**
 * Loads one unit.
 * @param type Unit level.
 * @param id Unit id.
 */
export function getUnit(type: OrgUnitType, id: string): Promise<UnitRecord> {
  const params = { path: { id } };
  switch (type) {
    case 'ORGANIZATION':
      return unwrap(api.GET('/api/v1/organizations/{id}', { params }));
    case 'DIVISION':
      return unwrap(api.GET('/api/v1/divisions/{id}', { params }));
    case 'PROPERTY':
      return unwrap(api.GET('/api/v1/properties/{id}', { params }));
    case 'DEPARTMENT':
      return unwrap(api.GET('/api/v1/departments/{id}', { params }));
    case 'HUB':
      return unwrap(api.GET('/api/v1/hubs/{id}', { params }));
  }
}

/**
 * Creates a unit.
 * @param type Unit level.
 * @param parentId Organization (divisions, HUBs, catalog departments) or division
 *   (properties); ignored for organizations.
 * @param fields Values from the form.
 */
export function createUnit(
  type: OrgUnitType,
  parentId: string | undefined,
  fields: UnitFields,
): Promise<UnitRecord> {
  const name = fields.name ?? '';
  const code = fields.code ?? '';
  const parent = parentId ?? '';
  switch (type) {
    case 'ORGANIZATION':
      return unwrap(
        api.POST('/api/v1/organizations', {
          body: {
            name,
            code,
            defaultLocale: (fields.defaultLocale ?? 'en') as 'en',
            defaultTimezone: fields.defaultTimezone ?? 'UTC',
          },
        }),
      );
    case 'DIVISION':
      return unwrap(
        api.POST('/api/v1/divisions', { body: { organizationId: parent, name, code } }),
      );
    case 'PROPERTY':
      return unwrap(
        api.POST('/api/v1/properties', {
          body: { divisionId: parent, name, code, address: fields.address ?? null },
        }),
      );
    case 'DEPARTMENT':
      return unwrap(
        api.POST('/api/v1/departments', { body: { organizationId: parent, name, code } }),
      );
    case 'HUB':
      return unwrap(
        api.POST('/api/v1/hubs', {
          body: { organizationId: parent, name, code, description: fields.description ?? null },
        }),
      );
  }
}

/**
 * Changes a unit; send only the fields that changed (Admins may change only some).
 * @param type Unit level.
 * @param id Unit id.
 * @param fields Changed values.
 */
export function updateUnit(type: OrgUnitType, id: string, fields: UnitFields): Promise<UnitRecord> {
  const params = { path: { id } };
  const body = fields as never;
  switch (type) {
    case 'ORGANIZATION':
      return unwrap(api.PATCH('/api/v1/organizations/{id}', { params, body }));
    case 'DIVISION':
      return unwrap(api.PATCH('/api/v1/divisions/{id}', { params, body }));
    case 'PROPERTY':
      return unwrap(api.PATCH('/api/v1/properties/{id}', { params, body }));
    case 'DEPARTMENT':
      return unwrap(api.PATCH('/api/v1/departments/{id}', { params, body }));
    case 'HUB':
      return unwrap(api.PATCH('/api/v1/hubs/{id}', { params, body }));
  }
}

/**
 * Soft-deletes a unit (the API refuses units that still have children or members).
 * @param type Unit level.
 * @param id Unit id.
 */
export function deleteUnit(type: OrgUnitType, id: string): Promise<unknown> {
  const params = { path: { id } };
  switch (type) {
    case 'ORGANIZATION':
      return unwrap(api.DELETE('/api/v1/organizations/{id}', { params }));
    case 'DIVISION':
      return unwrap(api.DELETE('/api/v1/divisions/{id}', { params }));
    case 'PROPERTY':
      return unwrap(api.DELETE('/api/v1/properties/{id}', { params }));
    case 'DEPARTMENT':
      return unwrap(api.DELETE('/api/v1/departments/{id}', { params }));
    case 'HUB':
      return unwrap(api.DELETE('/api/v1/hubs/{id}', { params }));
  }
}
