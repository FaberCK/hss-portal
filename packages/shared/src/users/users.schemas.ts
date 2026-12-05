/**
 * Zod schemas of users (plan.md section 6.2): admin user management, the own profile
 * (`/me`) and response shapes. Shared by the API (validation, OpenAPI) and the web forms.
 */
import { z } from 'zod';
import { listQuerySchema } from '../common/pagination.js';
import { SUPPORTED_LOCALES } from '../i18n/locales.js';
import { idSchema, timeZoneSchema } from '../org/org.schemas.js';

/** Account lifecycle (see `UserStatus` in schema.prisma). */
export const userStatusSchema = z.enum(['INVITED', 'ACTIVE', 'DISABLED', 'LOCKED']);
/** Account lifecycle state. */
export type UserStatus = z.infer<typeof userStatusSchema>;

/** Portal-level role (plan.md section 3). */
export const globalRoleSchema = z.enum(['SUPER_ADMIN', 'ADMIN', 'USER']);
/** Portal-level role. */
export type GlobalRole = z.infer<typeof globalRoleSchema>;

/** Longest e-mail address allowed by RFC 5321. */
const MAX_EMAIL_LENGTH = 254;

/** E-mail address, normalized (trimmed, lower-cased) so it can be compared directly. */
export const emailSchema = z.string().trim().toLowerCase().max(MAX_EMAIL_LENGTH).pipe(z.email());

/** Shortest EID (plan.md Phase 6a). */
export const EID_MIN_LENGTH = 5;
/** Longest EID (plan.md Phase 6a). */
export const EID_MAX_LENGTH = 10;

/**
 * Employee ID, the second login name (Phase 6a). Normalized to upper case so uniqueness
 * is case-insensitive; never contains `@`, so a login identifier is either an e-mail
 * address or an EID, never ambiguous.
 */
export const eidSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(EID_MIN_LENGTH)
  .max(EID_MAX_LENGTH)
  .regex(/^[A-Z0-9-]+$/, 'letters, digits and "-" only');

/** First or last name. */
export const personNameSchema = z.string().trim().min(1).max(100);

/** Phone number as typed (digits, spaces and `+-()`); null clears it. */
export const phoneSchema = z
  .string()
  .trim()
  .max(40)
  .regex(/^\+?[0-9 ()-]{3,}$/, 'digits, spaces and + - ( ) only')
  .nullable();

/** Preferred locale; null means "use the organization default". */
export const preferredLocaleSchema = z.enum(SUPPORTED_LOCALES).nullable();

/** Preferred time zone; null means "use the organization default". */
export const preferredTimeZoneSchema = timeZoneSchema.nullable();

/**
 * One department membership in a request. `propertyDepartmentId` is a department at a
 * property (the `id` of a department node in `GET /org/tree`), not a catalog department.
 */
export const membershipInputSchema = z.object({
  propertyDepartmentId: idSchema,
  isPrimary: z.boolean().default(false),
  position: z.string().trim().max(200).nullable().optional(),
});
/** One department membership in a request. */
export type MembershipInput = z.infer<typeof membershipInputSchema>;

/** A list of memberships: unique departments, at most one primary. */
const membershipListSchema = z
  .array(membershipInputSchema)
  .max(100)
  .refine(
    (items) => new Set(items.map((m) => m.propertyDepartmentId)).size === items.length,
    'department ids must be unique',
  )
  .refine((items) => items.filter((m) => m.isPrimary).length <= 1, 'at most one primary');

/**
 * Body of `PUT /users/:id/memberships`: the complete new set of the memberships the
 * caller can see (an ADMIN sees only those in their properties; the others are kept).
 */
export const replaceMembershipsSchema = z.object({ memberships: membershipListSchema });
/** Body of `PUT /users/:id/memberships`. */
export type ReplaceMembershipsInput = z.infer<typeof replaceMembershipsSchema>;

/** A membership as returned by the API. */
export const membershipSchema = z.object({
  /** The department at a property. */
  propertyDepartmentId: idSchema,
  /** The catalog department. */
  departmentId: idSchema,
  propertyId: idSchema,
  isPrimary: z.boolean(),
  position: z.string().nullable(),
});
/** A membership as returned by the API. */
export type Membership = z.infer<typeof membershipSchema>;

/** Response of `GET`/`PUT /users/:id/memberships`. */
export const membershipListResponseSchema = z.object({ items: z.array(membershipSchema) });
/** Response of `GET`/`PUT /users/:id/memberships`. */
export type MembershipList = z.infer<typeof membershipListResponseSchema>;

/** Body of `POST /users`: creates an INVITED account and e-mails an invitation. */
export const createUserSchema = z
  .object({
    email: emailSchema,
    eid: eidSchema,
    firstName: personNameSchema,
    lastName: personNameSchema,
    phone: phoneSchema.optional(),
    globalRole: globalRoleSchema.default('USER'),
    organizationId: idSchema.nullable().optional(),
    locale: preferredLocaleSchema.optional(),
    timezone: preferredTimeZoneSchema.optional(),
    /** Initial memberships; an ADMIN must give at least one in their scope. */
    memberships: membershipListSchema.optional(),
  })
  .superRefine((value, ctx) => {
    // Only a Super Admin may exist outside an organization (plan.md section 6.2).
    if (value.globalRole !== 'SUPER_ADMIN' && !value.organizationId) {
      ctx.addIssue({
        code: 'custom',
        path: ['organizationId'],
        message: 'required unless the role is SUPER_ADMIN',
      });
    }
  });
/** Body of `POST /users`. */
export type CreateUserInput = z.infer<typeof createUserSchema>;

/**
 * Body of `PATCH /users/:id`. The e-mail changes only through a confirmed request
 * (`POST /users/:id/email-change`); the organization is fixed, because moving a user
 * between organizations would change their access silently (docs/ideas.md).
 */
export const updateUserSchema = z.object({
  eid: eidSchema.optional(),
  firstName: personNameSchema.optional(),
  lastName: personNameSchema.optional(),
  phone: phoneSchema.optional(),
  globalRole: globalRoleSchema.optional(),
  locale: preferredLocaleSchema.optional(),
  timezone: preferredTimeZoneSchema.optional(),
});
/** Body of `PATCH /users/:id`. */
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

/** Query of `GET /users`. */
export const listUsersQuerySchema = listQuerySchema.extend({
  status: userStatusSchema.optional(),
  globalRole: globalRoleSchema.optional(),
  organizationId: idSchema.optional(),
  /** Users with a membership in a live department of this property. */
  propertyId: idSchema.optional(),
  /** Users with a membership in this catalog department (at any property, or at `propertyId`). */
  departmentId: idSchema.optional(),
  /** Only accounts without an EID (`true`), e.g. to complete accounts from before Phase 6a. */
  missingEid: z.stringbool().optional(),
  sort: z.enum(['lastName', 'email', 'eid', 'createdAt', 'lastLoginAt']).default('lastName'),
});
/** Query of `GET /users`. */
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

/** A user as shown to administrators. Never contains secrets. */
export const userSchema = z.object({
  id: idSchema,
  email: z.string(),
  /** Null only for accounts created before Phase 6a until an administrator sets it. */
  eid: z.string().nullable(),
  firstName: z.string(),
  lastName: z.string(),
  phone: z.string().nullable(),
  status: userStatusSchema,
  globalRole: globalRoleSchema,
  organizationId: idSchema.nullable(),
  locale: z.enum(SUPPORTED_LOCALES).nullable(),
  timezone: z.string().nullable(),
  mustChangePassword: z.boolean(),
  lockedUntil: z.iso.datetime().nullable(),
  lastLoginAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
/** A user as shown to administrators. */
export type User = z.infer<typeof userSchema>;

/** Body of `PATCH /me`: the user's own profile and preferences. */
export const updateMeSchema = z.object({
  firstName: personNameSchema.optional(),
  lastName: personNameSchema.optional(),
  phone: phoneSchema.optional(),
  locale: preferredLocaleSchema.optional(),
  timezone: preferredTimeZoneSchema.optional(),
});
/** Body of `PATCH /me`. */
export type UpdateMeInput = z.infer<typeof updateMeSchema>;

/**
 * The signed-in user's profile (`GET /me`). `effectiveLocale`/`effectiveTimezone` are the
 * values after falling back to the organization and portal defaults, so clients do not
 * have to repeat the resolution rules.
 */
export const meSchema = z.object({
  id: idSchema,
  email: z.string(),
  eid: z.string().nullable(),
  firstName: z.string(),
  lastName: z.string(),
  phone: z.string().nullable(),
  globalRole: globalRoleSchema,
  organizationId: idSchema.nullable(),
  locale: z.enum(SUPPORTED_LOCALES).nullable(),
  timezone: z.string().nullable(),
  effectiveLocale: z.enum(SUPPORTED_LOCALES),
  effectiveTimezone: z.string(),
  mustChangePassword: z.boolean(),
  lastLoginAt: z.iso.datetime().nullable(),
});
/** The signed-in user's profile. */
export type Me = z.infer<typeof meSchema>;

/**
 * Body of `POST /me/email-change`. The current password is required, so a stolen session
 * alone cannot move the account to another address (and then reset the password).
 */
export const requestOwnEmailChangeSchema = z.object({
  newEmail: emailSchema,
  currentPassword: z.string().min(1).max(128),
});
/** Body of `POST /me/email-change`. */
export type RequestOwnEmailChangeInput = z.infer<typeof requestOwnEmailChangeSchema>;

/** Body of `POST /users/:id/email-change` (administrators). */
export const requestEmailChangeSchema = z.object({ newEmail: emailSchema });
/** Body of `POST /users/:id/email-change`. */
export type RequestEmailChangeInput = z.infer<typeof requestEmailChangeSchema>;

/**
 * Response of an e-mail change request: the address the confirmation link was sent to and
 * when the link expires. The account keeps its current address until the link is opened.
 */
export const emailChangeRequestedSchema = z.object({
  pendingEmail: z.string(),
  expiresAt: z.iso.datetime(),
});
/** Response of an e-mail change request. */
export type EmailChangeRequested = z.infer<typeof emailChangeRequestedSchema>;
