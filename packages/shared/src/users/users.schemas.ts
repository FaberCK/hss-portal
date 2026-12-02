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

/** Body of `POST /users`: creates an INVITED account and e-mails an invitation. */
export const createUserSchema = z
  .object({
    email: emailSchema,
    firstName: personNameSchema,
    lastName: personNameSchema,
    phone: phoneSchema.optional(),
    globalRole: globalRoleSchema.default('USER'),
    organizationId: idSchema.nullable().optional(),
    locale: preferredLocaleSchema.optional(),
    timezone: preferredTimeZoneSchema.optional(),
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
 * Body of `PATCH /users/:id`. The e-mail and the organization are not editable here:
 * the e-mail is the login name, and moving a user between organizations would change
 * their access silently (docs/ideas.md).
 */
export const updateUserSchema = z.object({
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
  sort: z.enum(['lastName', 'email', 'createdAt', 'lastLoginAt']).default('lastName'),
});
/** Query of `GET /users`. */
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

/** A user as shown to administrators. Never contains secrets. */
export const userSchema = z.object({
  id: idSchema,
  email: z.string(),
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
