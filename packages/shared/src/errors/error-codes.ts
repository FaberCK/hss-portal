/**
 * Stable, machine-readable API error codes (plan.md section 2).
 *
 * The API never returns localized text: clients translate `code` (web catalog namespace
 * `errors`). Codes are part of the public contract, so never rename or reuse one; add new
 * codes instead.
 */
export const ErrorCode = {
  /** Request body, query or path parameters failed validation; see `details.issues`. */
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  /** Malformed request that is not a validation issue (e.g. invalid JSON). */
  BAD_REQUEST: 'BAD_REQUEST',
  /** The route or the addressed resource does not exist (or is soft-deleted). */
  NOT_FOUND: 'NOT_FOUND',
  /** The request needs a signed-in user. */
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  /** The signed-in user may not perform this operation. */
  FORBIDDEN: 'FORBIDDEN',
  /** Generic state conflict, e.g. a concurrent change violated a unique constraint. */
  CONFLICT: 'CONFLICT',
  /** Request body too large. */
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  /** Too many requests. */
  RATE_LIMITED: 'RATE_LIMITED',
  /** Unexpected server error; details are only in the server log. */
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  /** A dependency (database, Redis) is unavailable. */
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',

  /** The unit code is already used in its scope (also by a deleted unit). */
  ORG_CODE_TAKEN: 'ORG_CODE_TAKEN',
  /** The referenced parent unit does not exist or is deleted. */
  ORG_PARENT_NOT_FOUND: 'ORG_PARENT_NOT_FOUND',
  /** The parent unit is inactive, so a child cannot be created or activated under it. */
  ORG_PARENT_INACTIVE: 'ORG_PARENT_INACTIVE',
  /** The unit still has (non-deleted) children and cannot be deleted. */
  ORG_UNIT_HAS_CHILDREN: 'ORG_UNIT_HAS_CHILDREN',
  /** The unit still has active children and cannot be deactivated. */
  ORG_UNIT_HAS_ACTIVE_CHILDREN: 'ORG_UNIT_HAS_ACTIVE_CHILDREN',
  /** A facility assigned to a HUB does not exist, is deleted or belongs to another organization. */
  ORG_HUB_FACILITY_INVALID: 'ORG_HUB_FACILITY_INVALID',
} as const;

/** One of the {@link ErrorCode} values. */
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/**
 * Body of every error response.
 *
 * `message` is a developer-facing English text for logs and debugging; UIs must display
 * the translation of `code` instead.
 */
export interface ApiErrorBody {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
}
