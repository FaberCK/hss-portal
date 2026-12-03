/**
 * Request/response shapes of the `demo` subsystem (plan.md Phase 4): an example of a
 * subsystem's own API, used to test grants end to end. It stores nothing.
 */
import { z } from 'zod';
import { idSchema } from '../org/org.schemas.js';
import { grantScopeTypeSchema } from './subsystems.schemas.js';

/** Path parameter `:propertyId`. */
export const demoPropertyParamSchema = z.object({ propertyId: idSchema });
/** Path parameter `:departmentId`. */
export const demoDepartmentParamSchema = z.object({ departmentId: idSchema });

/** Response of the demo read endpoints: which unit was read, by which permission. */
export const demoUnitViewSchema = z.object({
  subsystem: z.literal('demo'),
  unit: z.object({ type: grantScopeTypeSchema, id: idSchema }).nullable(),
  permission: z.string(),
});
/** Response of the demo read endpoints. */
export type DemoUnitView = z.infer<typeof demoUnitViewSchema>;

/** Body of `POST /s/demo/properties/:propertyId/notes`. */
export const createDemoNoteSchema = z.object({ text: z.string().trim().min(1).max(500) });
/** Body of `POST /s/demo/properties/:propertyId/notes`. */
export type CreateDemoNoteInput = z.infer<typeof createDemoNoteSchema>;

/** A demo note (echoed back, not stored). */
export const demoNoteSchema = z.object({
  propertyId: idSchema,
  text: z.string(),
  authorId: idSchema,
});
/** A demo note. */
export type DemoNote = z.infer<typeof demoNoteSchema>;
