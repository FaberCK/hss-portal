/** DTO classes of the `demo` subsystem, generated from the shared Zod schemas. */
import {
  createDemoNoteSchema,
  demoDepartmentParamSchema,
  demoNoteSchema,
  demoPropertyParamSchema,
  demoUnitViewSchema,
} from '@portal/shared';
import { createZodDto } from '../../common/zod/zod-dto.js';

/** Path parameter `:propertyId`. */
export class DemoPropertyParamDto extends createZodDto(demoPropertyParamSchema) {}
/** Path parameter `:departmentId`. */
export class DemoDepartmentParamDto extends createZodDto(demoDepartmentParamSchema) {}
/** Response of the demo read endpoints. */
export class DemoUnitViewDto extends createZodDto(demoUnitViewSchema, 'output') {}
/** Body of `POST /s/demo/properties/:propertyId/notes`. */
export class CreateDemoNoteDto extends createZodDto(createDemoNoteSchema) {}
/** A demo note. */
export class DemoNoteDto extends createZodDto(demoNoteSchema, 'output') {}
