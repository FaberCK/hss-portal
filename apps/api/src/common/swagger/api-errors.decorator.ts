import { applyDecorators, HttpStatus } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { ErrorCode } from '@portal/shared';
import { z } from 'zod';
import { createZodDto } from '../zod/zod-dto.js';

/** Standard error body, documented once for every endpoint. */
export class ApiErrorDto extends createZodDto(
  z.object({
    code: z.enum(Object.values(ErrorCode) as [ErrorCode, ...ErrorCode[]]),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
  'output',
) {}

const DESCRIPTIONS: Partial<Record<HttpStatus, string>> = {
  [HttpStatus.BAD_REQUEST]: 'VALIDATION_FAILED or BAD_REQUEST',
  [HttpStatus.UNAUTHORIZED]: 'AUTH_REQUIRED',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND (missing or deleted)',
  [HttpStatus.CONFLICT]: 'Business-rule conflict (see the endpoint description for codes)',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'A referenced unit cannot be used',
};

/**
 * Documents error responses with the standard `{ code, message, details }` body.
 * @param statuses HTTP statuses the endpoint can return besides success.
 */
export function ApiErrors(...statuses: HttpStatus[]): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ...statuses.map((status) =>
      ApiResponse({ status, type: ApiErrorDto, description: DESCRIPTIONS[status] ?? 'Error' }),
    ),
  );
}
