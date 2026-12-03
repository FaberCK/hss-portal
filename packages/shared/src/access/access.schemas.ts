/**
 * Zod schemas of Admin scopes (plan.md sections 3 and 6.2): which properties and HUBs an
 * ADMIN manages.
 */
import { z } from 'zod';
import { idSchema } from '../org/org.schemas.js';

/** Kind of unit an Admin scope points at. */
export const adminScopeTypeSchema = z.enum(['PROPERTY', 'HUB']);
/** Kind of unit an Admin scope points at. */
export type AdminScopeType = z.infer<typeof adminScopeTypeSchema>;

/** One Admin scope: a property, or a HUB (all its properties). */
export const adminScopeSchema = z.object({
  scopeType: adminScopeTypeSchema,
  scopeId: idSchema,
});
/** One Admin scope. */
export type AdminScopeEntry = z.infer<typeof adminScopeSchema>;

/** Body of `PUT /users/:id/admin-scopes`: the complete new set of scopes. */
export const replaceAdminScopesSchema = z.object({
  scopes: z
    .array(adminScopeSchema)
    .max(500)
    .refine(
      (items) => new Set(items.map((s) => `${s.scopeType}:${s.scopeId}`)).size === items.length,
      'scopes must be unique',
    ),
});
/** Body of `PUT /users/:id/admin-scopes`. */
export type ReplaceAdminScopesInput = z.infer<typeof replaceAdminScopesSchema>;

/** Response of `GET`/`PUT /users/:id/admin-scopes`. */
export const adminScopeListSchema = z.object({ items: z.array(adminScopeSchema) });
/** Response of `GET`/`PUT /users/:id/admin-scopes`. */
export type AdminScopeList = z.infer<typeof adminScopeListSchema>;
