import { HttpException, HttpStatus } from '@nestjs/common';
import { type ApiErrorBody, ErrorCode } from '@portal/shared';

/**
 * Exception carrying a stable {@link ErrorCode}. Throw this (or one of the factory
 * helpers below) for every expected failure; the global filter turns it into the
 * standard `{ code, message, details }` body.
 */
export class AppException extends HttpException {
  /**
   * Creates the exception; prefer the factory helpers for common cases.
   * @param status HTTP status.
   * @param code Stable code the client translates.
   * @param message Developer-facing English text (logs, API explorers); never shown to users.
   * @param details Optional structured context (ids, field issues). Must not contain secrets.
   */
  constructor(
    status: HttpStatus,
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super({ code, message, ...(details && { details }) } satisfies ApiErrorBody, status);
  }
}

/**
 * 404 for a missing or soft-deleted entity. Used for out-of-scope entities too (Phase 3),
 * so callers cannot probe for the existence of units they may not see.
 * @param entity Entity kind for the developer message.
 * @param id The requested id.
 */
export function notFound(entity: string, id: string): AppException {
  return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, `${entity} not found`, {
    entity,
    id,
  });
}

/**
 * 409 for a business-rule conflict.
 * @param code Specific conflict code.
 * @param message Developer-facing explanation.
 * @param details Structured context.
 */
export function conflict(
  code: ErrorCode,
  message: string,
  details?: Record<string, unknown>,
): AppException {
  return new AppException(HttpStatus.CONFLICT, code, message, details);
}

/**
 * 422 for a request that is well-formed but references something unusable.
 * @param code Specific code.
 * @param message Developer-facing explanation.
 * @param details Structured context.
 */
export function unprocessable(
  code: ErrorCode,
  message: string,
  details?: Record<string, unknown>,
): AppException {
  return new AppException(HttpStatus.UNPROCESSABLE_ENTITY, code, message, details);
}
