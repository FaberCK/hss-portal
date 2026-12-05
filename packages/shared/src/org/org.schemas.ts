/**
 * Zod schemas of the organizational structure (plan.md section 6.1): request bodies,
 * list filters and response shapes. Shared so the API validates and the web forms
 * validate with exactly the same rules.
 */
import { z } from 'zod';
import { listQuerySchema } from '../common/pagination.js';
import { SUPPORTED_LOCALES } from '../i18n/locales.js';

/** Lifecycle state of an organizational unit. Deletion is a separate soft-delete. */
export const unitStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);

/** Lifecycle state of an organizational unit. */
export type UnitStatus = z.infer<typeof unitStatusSchema>;

/** Kinds of organizational units; also used as audit `entityType`. */
export const orgUnitTypeSchema = z.enum([
  'ORGANIZATION',
  'DIVISION',
  'PROPERTY',
  'DEPARTMENT',
  'HUB',
]);

/** Kind of organizational unit. */
export type OrgUnitType = z.infer<typeof orgUnitTypeSchema>;

/**
 * Unit code: a short, stable identifier (used in integrations and imports). Normalized to
 * upper case so `gdn` and `GDN` cannot coexist.
 */
export const unitCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(1)
  .max(32)
  .regex(/^[A-Z0-9][A-Z0-9_-]*$/, 'letters, digits, "-" and "_" only');

/** Display name of a unit (single language in MVP, see docs/ideas.md). */
export const unitNameSchema = z.string().trim().min(1).max(200);

/** UUID of an entity. */
export const idSchema = z.uuid();

/** IANA time zone, validated against the runtime's time zone database. */
export const timeZoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(isValidTimeZone, 'unknown IANA time zone');

/**
 * Checks whether `zone` is a time zone known to `Intl`.
 * @param zone Candidate IANA name, e.g. `Europe/Warsaw`.
 */
export function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Path parameter `:id`. */
export const idParamSchema = z.object({ id: idSchema });

// --- Requests ----------------------------------------------------------------------

/** Body of `POST /organizations`. */
export const createOrganizationSchema = z.object({
  name: unitNameSchema,
  code: unitCodeSchema,
  defaultLocale: z.enum(SUPPORTED_LOCALES),
  defaultTimezone: timeZoneSchema,
});

/** Body of `PATCH /organizations/:id`. */
export const updateOrganizationSchema = createOrganizationSchema
  .partial()
  .extend({ status: unitStatusSchema.optional() });

/** Body of `POST /divisions`. */
export const createDivisionSchema = z.object({
  organizationId: idSchema,
  name: unitNameSchema,
  code: unitCodeSchema,
});

/** Body of `PATCH /divisions/:id`. The parent is fixed after creation. */
export const updateDivisionSchema = z.object({
  name: unitNameSchema.optional(),
  code: unitCodeSchema.optional(),
  status: unitStatusSchema.optional(),
});

/** Body of `POST /properties`. */
export const createPropertySchema = z.object({
  divisionId: idSchema,
  name: unitNameSchema,
  code: unitCodeSchema,
  address: z.string().trim().max(500).nullable().optional(),
});

/** Body of `PATCH /properties/:id`. */
export const updatePropertySchema = z.object({
  name: unitNameSchema.optional(),
  code: unitCodeSchema.optional(),
  address: z.string().trim().max(500).nullable().optional(),
  status: unitStatusSchema.optional(),
});

/**
 * Body of `POST /departments`: a department of the organization's catalog (Phase 6a).
 * It becomes a unit people work in when it is assigned to a property.
 */
export const createDepartmentSchema = z.object({
  organizationId: idSchema,
  name: unitNameSchema,
  code: unitCodeSchema,
});

/** Body of `PATCH /departments/:id`. */
export const updateDepartmentSchema = updateDivisionSchema;

/**
 * Body of `PUT /properties/:id/departments`: the complete new set of catalog departments
 * assigned to the property (Phase 6a).
 */
export const replacePropertyDepartmentsSchema = z.object({
  departmentIds: z
    .array(idSchema)
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length, 'department ids must be unique'),
});

/** Body of `POST /hubs`. */
export const createHubSchema = z.object({
  organizationId: idSchema,
  name: unitNameSchema,
  code: unitCodeSchema,
  description: z.string().trim().max(1000).nullable().optional(),
});

/** Body of `PATCH /hubs/:id`. */
export const updateHubSchema = z.object({
  name: unitNameSchema.optional(),
  code: unitCodeSchema.optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  status: unitStatusSchema.optional(),
});

/** Body of `PUT /hubs/:id/properties`: the complete new set of properties of the HUB. */
export const replaceHubPropertiesSchema = z.object({
  propertyIds: z
    .array(idSchema)
    .max(1000)
    .refine((ids) => new Set(ids).size === ids.length, 'property ids must be unique'),
});

/** Sortable columns of unit lists. */
export const unitSortSchema = z.enum(['name', 'code', 'createdAt']);

/** Common filters of unit lists. */
const unitListQuerySchema = listQuerySchema.extend({
  status: unitStatusSchema.optional(),
  sort: unitSortSchema.default('name'),
});

/** Query of `GET /organizations`. */
export const listOrganizationsQuerySchema = unitListQuerySchema;
/** Query of `GET /divisions`. */
export const listDivisionsQuerySchema = unitListQuerySchema.extend({
  organizationId: idSchema.optional(),
});
/** Query of `GET /properties`. */
export const listPropertiesQuerySchema = unitListQuerySchema.extend({
  organizationId: idSchema.optional(),
  divisionId: idSchema.optional(),
  hubId: idSchema.optional(),
});
/** Query of `GET /departments` (the catalog). */
export const listDepartmentsQuerySchema = unitListQuerySchema.extend({
  organizationId: idSchema.optional(),
  /** Only departments assigned to this property. */
  propertyId: idSchema.optional(),
});
/** Query of `GET /hubs`. */
export const listHubsQuerySchema = unitListQuerySchema.extend({
  organizationId: idSchema.optional(),
});
/** Query of `GET /org/tree`. */
export const orgTreeQuerySchema = z.object({
  organizationId: idSchema.optional(),
});

// --- Responses ---------------------------------------------------------------------

const unitBaseSchema = z.object({
  id: idSchema,
  name: z.string(),
  code: z.string(),
  status: unitStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

/** An organization as returned by the API. */
export const organizationSchema = unitBaseSchema.extend({
  defaultLocale: z.string(),
  defaultTimezone: z.string(),
});

/** A division as returned by the API. */
export const divisionSchema = unitBaseSchema.extend({ organizationId: idSchema });

/** A property as returned by the API. */
export const propertySchema = unitBaseSchema.extend({
  organizationId: idSchema,
  divisionId: idSchema,
  address: z.string().nullable(),
});

/** A catalog department as returned by the API. */
export const departmentSchema = unitBaseSchema.extend({
  organizationId: idSchema,
  /** Properties the department is assigned to (for Admins: only their own). */
  propertyIds: z.array(idSchema),
});

/**
 * A department at a property (Phase 6a): the unit users are members of and the
 * `DEPARTMENT` level of grants. `id` is the assignment id; name, code and status come
 * from the catalog department `departmentId`.
 */
export const propertyDepartmentSchema = z.object({
  id: idSchema,
  propertyId: idSchema,
  departmentId: idSchema,
  name: z.string(),
  code: z.string(),
  status: unitStatusSchema,
  /** Number of users with a membership here (an assignment with members cannot be removed). */
  memberCount: z.number().int(),
});

/** Response of `GET`/`PUT /properties/:id/departments`. */
export const propertyDepartmentListSchema = z.object({ items: z.array(propertyDepartmentSchema) });

/** A HUB as returned by the API. */
export const hubSchema = unitBaseSchema.extend({
  organizationId: idSchema,
  description: z.string().nullable(),
  propertyIds: z.array(idSchema),
});

const treeNodeBaseSchema = z.object({
  id: idSchema,
  name: z.string(),
  code: z.string(),
  status: unitStatusSchema,
});

/**
 * A department node of `GET /org/tree`: a catalog department at the parent property.
 * `id` is the assignment id (used by memberships and grants), `departmentId` the
 * catalog entry; name, code and status come from the catalog.
 */
export const departmentNodeSchema = treeNodeBaseSchema.extend({ departmentId: idSchema });
/** A property node of `GET /org/tree`. */
export const propertyNodeSchema = treeNodeBaseSchema.extend({
  departments: z.array(departmentNodeSchema),
});
/** A division node of `GET /org/tree`. */
export const divisionNodeSchema = treeNodeBaseSchema.extend({
  properties: z.array(propertyNodeSchema),
});
/** A HUB entry of `GET /org/tree` (HUBs group properties across divisions). */
export const hubNodeSchema = treeNodeBaseSchema.extend({ propertyIds: z.array(idSchema) });
/** An organization node of `GET /org/tree`. */
export const organizationNodeSchema = treeNodeBaseSchema.extend({
  divisions: z.array(divisionNodeSchema),
  hubs: z.array(hubNodeSchema),
});
/** Response of `GET /org/tree`. */
export const orgTreeSchema = z.object({ organizations: z.array(organizationNodeSchema) });

/** Organization response. */
export type Organization = z.infer<typeof organizationSchema>;
/** Division response. */
export type Division = z.infer<typeof divisionSchema>;
/** Property response. */
export type Property = z.infer<typeof propertySchema>;
/** Catalog department response. */
export type Department = z.infer<typeof departmentSchema>;
/** Department at a property. */
export type PropertyDepartment = z.infer<typeof propertyDepartmentSchema>;
/** Response of `GET`/`PUT /properties/:id/departments`. */
export type PropertyDepartmentList = z.infer<typeof propertyDepartmentListSchema>;
/** Body of `PUT /properties/:id/departments`. */
export type ReplacePropertyDepartmentsInput = z.infer<typeof replacePropertyDepartmentsSchema>;
/** HUB response. */
export type Hub = z.infer<typeof hubSchema>;
/** Response of `GET /org/tree`. */
export type OrgTree = z.infer<typeof orgTreeSchema>;
