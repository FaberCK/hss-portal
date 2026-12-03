/**
 * Subsystems (plan.md sections 5.2, 6.3 and 7): the manifest contract every subsystem
 * implements, subsystem/role/permission responses, grants and `GET /me/access`.
 */
import { z } from 'zod';
import { idSchema } from '../org/org.schemas.js';
import { globalRoleSchema } from '../users/users.schemas.js';

/** Organizational levels on which subsystem access can be granted. */
export const grantScopeTypeSchema = z.enum([
  'ORGANIZATION',
  'DIVISION',
  'PROPERTY',
  'HUB',
  'DEPARTMENT',
]);
/** Level of a grant's scope. */
export type GrantScopeType = z.infer<typeof grantScopeTypeSchema>;

/** Subsystem key: lower kebab-case, e.g. `warehouse`, `fleet-service`. */
export const subsystemKeySchema = z
  .string()
  .min(2)
  .max(40)
  .regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/, 'lower kebab-case');

/** Permission code: lower-case dotted segments, e.g. `stock.read`, `orders.approve`. */
export const permissionCodeSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/, 'lower-case dotted code');

/** Role code: lower-case, e.g. `viewer`, `stock_manager`. */
export const roleCodeSchema = z
  .string()
  .min(1)
  .max(60)
  .regex(/^[a-z][a-z0-9_-]*$/, 'lower-case code');

/** An i18n message key (resolved by the client). */
const i18nKeySchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9_.-]+$/, 'message key');

/**
 * Describes a subsystem to the portal core (plan.md section 5.2). A subsystem module
 * registers it at startup; the core validates it with this schema and synchronizes it
 * with the `subsystems*` tables. Every user-facing text is an i18n key below
 * `subsystems.<key>.`, resolved by the client from the subsystem's own namespace.
 */
export const subsystemManifestSchema = z
  .object({
    key: subsystemKeySchema,
    nameKey: i18nKeySchema,
    descriptionKey: i18nKeySchema.optional(),
    /** Icon name of the UI icon set (e.g. a Lucide icon name). */
    icon: z.string().max(60).optional(),
    /** Frontend route: always `/s/<key>`. */
    basePath: z.string(),
    permissions: z
      .array(
        z.object({
          code: permissionCodeSchema,
          nameKey: i18nKeySchema,
          descriptionKey: i18nKeySchema.optional(),
        }),
      )
      .min(1),
    /** Roles created for the subsystem; administrators grant these. */
    defaultRoles: z
      .array(
        z.object({
          code: roleCodeSchema,
          nameKey: i18nKeySchema,
          permissions: z.array(permissionCodeSchema).min(1),
        }),
      )
      .min(1),
    /** Levels on which access can be granted. */
    supportedScopes: z.array(grantScopeTypeSchema).min(1),
  })
  .superRefine((m, ctx) => {
    const issue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: 'custom', path, message });
    };
    if (m.basePath !== `/s/${m.key}`) issue(['basePath'], `must be "/s/${m.key}"`);
    const prefix = `subsystems.${m.key}.`;
    const keys: Array<[(string | number)[], string | undefined]> = [
      [['nameKey'], m.nameKey],
      [['descriptionKey'], m.descriptionKey],
      ...m.permissions.flatMap((p, i): Array<[(string | number)[], string | undefined]> => [
        [['permissions', i, 'nameKey'], p.nameKey],
        [['permissions', i, 'descriptionKey'], p.descriptionKey],
      ]),
      ...m.defaultRoles.map((r, i): [(string | number)[], string] => [
        ['defaultRoles', i, 'nameKey'],
        r.nameKey,
      ]),
    ];
    for (const [path, key] of keys) {
      if (key !== undefined && !key.startsWith(prefix)) issue(path, `must start with "${prefix}"`);
    }
    const codes = m.permissions.map((p) => p.code);
    if (new Set(codes).size !== codes.length) issue(['permissions'], 'duplicate codes');
    const roleCodes = m.defaultRoles.map((r) => r.code);
    if (new Set(roleCodes).size !== roleCodes.length) issue(['defaultRoles'], 'duplicate codes');
    m.defaultRoles.forEach((role, i) => {
      for (const code of role.permissions) {
        if (!codes.includes(code)) issue(['defaultRoles', i, 'permissions'], `unknown "${code}"`);
      }
    });
    if (new Set(m.supportedScopes).size !== m.supportedScopes.length) {
      issue(['supportedScopes'], 'duplicate levels');
    }
  });
/** Describes a subsystem to the portal core. */
export type SubsystemManifest = z.input<typeof subsystemManifestSchema>;

/** Availability of a subsystem. */
export const subsystemStatusSchema = z.enum(['ACTIVE', 'DISABLED']);
/** Availability of a subsystem. */
export type SubsystemStatus = z.infer<typeof subsystemStatusSchema>;

/** A subsystem as listed for administrators. */
export const subsystemSchema = z.object({
  key: z.string(),
  nameKey: z.string(),
  descriptionKey: z.string().nullable(),
  icon: z.string().nullable(),
  basePath: z.string(),
  status: subsystemStatusSchema,
  supportedScopes: z.array(grantScopeTypeSchema),
});
/** A subsystem as listed for administrators. */
export type SubsystemInfo = z.infer<typeof subsystemSchema>;

/** Response of `GET /subsystems`. */
export const subsystemListSchema = z.object({ items: z.array(subsystemSchema) });
/** Response of `GET /subsystems`. */
export type SubsystemList = z.infer<typeof subsystemListSchema>;

/** Body of `PATCH /subsystems/:key`. */
export const updateSubsystemSchema = z.object({ status: subsystemStatusSchema });
/** Body of `PATCH /subsystems/:key`. */
export type UpdateSubsystemInput = z.infer<typeof updateSubsystemSchema>;

/** Path parameter `:key`. */
export const subsystemKeyParamSchema = z.object({ key: subsystemKeySchema });

/** A permission of a subsystem's catalog. */
export const subsystemPermissionSchema = z.object({
  code: z.string(),
  nameKey: z.string(),
  descriptionKey: z.string().nullable(),
});
/** Response of `GET /subsystems/:key/permissions`. */
export const subsystemPermissionListSchema = z.object({
  items: z.array(subsystemPermissionSchema),
});
/** Response of `GET /subsystems/:key/permissions`. */
export type SubsystemPermissionList = z.infer<typeof subsystemPermissionListSchema>;

/** A role of a subsystem with its permission codes. */
export const subsystemRoleSchema = z.object({
  code: z.string(),
  nameKey: z.string(),
  isSystem: z.boolean(),
  permissions: z.array(z.string()),
});
/** Response of `GET /subsystems/:key/roles`. */
export const subsystemRoleListSchema = z.object({ items: z.array(subsystemRoleSchema) });
/** Response of `GET /subsystems/:key/roles`. */
export type SubsystemRoleList = z.infer<typeof subsystemRoleListSchema>;

// --- Grants --------------------------------------------------------------------------

/** One grant in a request. */
export const grantInputSchema = z.object({
  subsystemKey: subsystemKeySchema,
  roleCode: roleCodeSchema,
  scopeType: grantScopeTypeSchema,
  scopeId: idSchema,
  /** Optional end of the grant (ISO date-time); must lie in the future when set. */
  expiresAt: z.iso.datetime({ offset: true }).nullable().optional(),
});
/** One grant in a request. */
export type GrantInput = z.infer<typeof grantInputSchema>;

/**
 * Body of `PUT /users/:id/subsystem-grants`: the complete new set of the grants the caller
 * can see (an ADMIN sees only grants on units in their scope; the others are kept).
 */
export const replaceGrantsSchema = z.object({
  grants: z
    .array(grantInputSchema)
    .max(500)
    .refine(
      (items) =>
        new Set(items.map((g) => `${g.subsystemKey}|${g.roleCode}|${g.scopeType}|${g.scopeId}`))
          .size === items.length,
      'grants must be unique',
    ),
});
/** Body of `PUT /users/:id/subsystem-grants`. */
export type ReplaceGrantsInput = z.infer<typeof replaceGrantsSchema>;

/** A grant as returned by the API. */
export const grantSchema = z.object({
  subsystemKey: z.string(),
  roleCode: z.string(),
  scopeType: grantScopeTypeSchema,
  scopeId: idSchema,
  grantedById: idSchema.nullable(),
  grantedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime().nullable(),
});
/** A grant as returned by the API. */
export type Grant = z.infer<typeof grantSchema>;

/** Response of `GET`/`PUT /users/:id/subsystem-grants`. */
export const grantListSchema = z.object({ items: z.array(grantSchema) });
/** Response of `GET`/`PUT /users/:id/subsystem-grants`. */
export type GrantList = z.infer<typeof grantListSchema>;

// --- /me/access -----------------------------------------------------------------------

/**
 * Response of `GET /me/access`: what the signed-in user may do. The client builds its
 * navigation from it; the API still authorizes every request on its own.
 */
export const meAccessSchema = z.object({
  globalRole: globalRoleSchema,
  /** Portal administration scope: everything (Super Admin) or the listed units (Admin). */
  management: z.object({
    all: z.boolean(),
    propertyIds: z.array(idSchema),
    hubIds: z.array(idSchema),
  }),
  /** Active subsystems with at least one live grant. */
  subsystems: z.array(
    z.object({
      key: z.string(),
      nameKey: z.string(),
      descriptionKey: z.string().nullable(),
      icon: z.string().nullable(),
      basePath: z.string(),
      /** Union of the permissions of all live grants (somewhere in the structure). */
      permissions: z.array(z.string()),
      grants: z.array(
        z.object({
          roleCode: z.string(),
          scopeType: grantScopeTypeSchema,
          scopeId: idSchema,
          permissions: z.array(z.string()),
          expiresAt: z.iso.datetime().nullable(),
        }),
      ),
    }),
  ),
});
/** Response of `GET /me/access`. */
export type MeAccess = z.infer<typeof meAccessSchema>;
