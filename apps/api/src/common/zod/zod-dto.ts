import { z } from 'zod';

/** Which side of a schema is documented: request (`input`) or response (`output`). */
type SchemaIo = 'input' | 'output';

/** Constructor returned by {@link createZodDto}. */
export type ZodDtoClass<S extends z.ZodObject> = (new () => z.output<S>) & {
  /** The schema the global validation pipe parses incoming values with. */
  readonly schema: S;
};

/**
 * Converts a Zod schema to an OpenAPI 3.0 schema object (Zod 4 native conversion).
 * @param schema Any Zod schema.
 * @param io Document the accepted input (with defaults optional) or the produced output.
 */
export function toOpenApiSchema(
  schema: z.ZodType,
  io: SchemaIo = 'output',
): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { io, target: 'openapi-3.0', unrepresentable: 'any' });
  // `$schema` is meaningless inside an OpenAPI document.
  const { $schema: _ignored, ...rest } = json as Record<string, unknown>;
  return rest;
}

/**
 * Creates a DTO class from a Zod object schema, so one schema drives three things:
 *
 *  1. the TypeScript type of the controller parameter (`z.output` of the schema);
 *  2. runtime validation: {@link ZodValidationPipe} finds `schema` on the parameter's
 *     metatype and parses the value with it;
 *  3. Swagger documentation: `@nestjs/swagger` calls `_OPENAPI_METADATA_FACTORY` on DTO
 *     classes to learn their properties.
 *
 * Why not nestjs-zod: it does not support NestJS 12 (see plan.md decision log).
 * @param schema Object schema of a body, query or path-parameter set.
 * @param io `input` for request DTOs (default), `output` for response DTOs.
 * @example
 * export class CreateDivisionDto extends createZodDto(createDivisionSchema) {}
 */
export function createZodDto<S extends z.ZodObject>(
  schema: S,
  io: SchemaIo = 'input',
): ZodDtoClass<S> {
  class ZodDto {
    static readonly schema = schema;

    /** Property metadata in the format `@nestjs/swagger` expects from DTO classes. */
    static _OPENAPI_METADATA_FACTORY(): Record<string, unknown> {
      const json = toOpenApiSchema(schema, io) as {
        properties?: Record<string, Record<string, unknown>>;
        required?: string[];
      };
      const required = new Set(json.required ?? []);
      return Object.fromEntries(
        Object.entries(json.properties ?? {}).map(([name, property]) => [
          name,
          // In this metadata `required` is the boolean "is this property required". A
          // nested object's own `required` list would be overwritten by it, so such a
          // schema is wrapped in `allOf`, which keeps its list intact.
          Array.isArray(property.required)
            ? { type: 'object', allOf: [property], required: required.has(name) }
            : { ...property, required: required.has(name) },
        ]),
      );
    }
  }
  return ZodDto as unknown as ZodDtoClass<S>;
}
