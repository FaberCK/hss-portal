import { type ArgumentMetadata, HttpStatus, Injectable, type PipeTransform } from '@nestjs/common';
import { ErrorCode } from '@portal/shared';
import { type z } from 'zod';
import { AppException } from '../errors/app.exception.js';

/** Validation problem reported to the client in `details.issues`. */
export interface ValidationIssue {
  /** Dotted path of the offending field, e.g. `facilityIds.2`. */
  path: string;
  /** Zod issue code (stable, translatable), e.g. `too_small`. */
  code: string;
  /** Developer-facing English description. */
  message: string;
}

function isZodSchema(value: unknown): value is z.ZodType {
  // Duck typing instead of `instanceof`: robust against duplicate zod copies.
  return typeof (value as { safeParse?: unknown } | undefined)?.safeParse === 'function';
}

/**
 * Global pipe validating `@Body()`, `@Query()` and `@Param()` values whose declared type
 * is a {@link createZodDto} class. On success the parsed value (trimmed, coerced,
 * defaults applied) replaces the raw one; on failure the request is rejected with
 * `VALIDATION_FAILED` and a list of issues.
 */
@Injectable()
export class ZodValidationPipe implements PipeTransform {
  /** Parses `value` with the schema attached to the parameter's DTO class, if any. */
  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    const schema = (metadata.metatype as { schema?: unknown } | undefined)?.schema;
    if (!isZodSchema(schema)) return value;

    const result = schema.safeParse(value ?? {});
    if (result.success) return result.data;

    const issues: ValidationIssue[] = result.error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      code: issue.code,
      message: issue.message,
    }));
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_FAILED,
      `Invalid request ${metadata.type}`,
      { location: metadata.type, issues },
    );
  }
}
