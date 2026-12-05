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
  /** A property assigned to a HUB does not exist, is deleted or belongs to another organization. */
  ORG_HUB_PROPERTY_INVALID: 'ORG_HUB_PROPERTY_INVALID',
  /**
   * Some departments of a property assignment request cannot be used: missing, deleted,
   * of another organization, or inactive and not already assigned.
   */
  ORG_PROPERTY_DEPARTMENT_INVALID: 'ORG_PROPERTY_DEPARTMENT_INVALID',

  /**
   * E-mail or password is wrong, or the account cannot sign in with a password yet.
   * Deliberately the same for unknown e-mails (no account enumeration).
   */
  AUTH_INVALID_CREDENTIALS: 'AUTH_INVALID_CREDENTIALS',
  /** Too many failed sign-ins; `details.retryAfterSeconds` says when to try again. */
  AUTH_ACCOUNT_LOCKED: 'AUTH_ACCOUNT_LOCKED',
  /** Correct credentials, but an administrator disabled the account. */
  AUTH_ACCOUNT_DISABLED: 'AUTH_ACCOUNT_DISABLED',
  /** The access token expired; call `POST /auth/refresh` and retry. */
  AUTH_TOKEN_EXPIRED: 'AUTH_TOKEN_EXPIRED',
  /** The refresh token is missing, unknown, expired or revoked; sign in again. */
  AUTH_REFRESH_INVALID: 'AUTH_REFRESH_INVALID',
  /** A refresh token was used twice; the whole session was revoked as a precaution. */
  AUTH_REFRESH_REUSED: 'AUTH_REFRESH_REUSED',
  /** The password reset or invitation link is invalid, expired or already used. */
  AUTH_LINK_INVALID: 'AUTH_LINK_INVALID',
  /** The new password violates the policy; `details.reasons` lists why. */
  AUTH_PASSWORD_TOO_WEAK: 'AUTH_PASSWORD_TOO_WEAK',
  /** The current password given for a password change is wrong. */
  AUTH_CURRENT_PASSWORD_INVALID: 'AUTH_CURRENT_PASSWORD_INVALID',
  /** The user must change the password before using anything else. */
  AUTH_PASSWORD_CHANGE_REQUIRED: 'AUTH_PASSWORD_CHANGE_REQUIRED',
  /** A state-changing request lacks the anti-CSRF header `X-Requested-With`. */
  CSRF_HEADER_MISSING: 'CSRF_HEADER_MISSING',

  /** Another account already uses this e-mail. */
  USER_EMAIL_TAKEN: 'USER_EMAIL_TAKEN',
  /** Another account already uses this EID (case-insensitive, across the portal). */
  USER_EID_TAKEN: 'USER_EID_TAKEN',
  /** The account has no EID yet (created before Phase 6a); it must be set when saving. */
  USER_EID_REQUIRED: 'USER_EID_REQUIRED',
  /** The requested new e-mail address is the current one. */
  USER_EMAIL_UNCHANGED: 'USER_EMAIL_UNCHANGED',
  /** The operation is not possible in the user's current status (see `details.status`). */
  USER_INVALID_STATUS: 'USER_INVALID_STATUS',
  /** The operation would leave the portal without an active Super Admin. */
  USER_LAST_SUPER_ADMIN: 'USER_LAST_SUPER_ADMIN',
  /** Administrators cannot disable themselves or change their own role. */
  USER_SELF_MODIFICATION: 'USER_SELF_MODIFICATION',
  /** Admin scopes can only be set on ADMIN accounts. */
  USER_NOT_ADMIN: 'USER_NOT_ADMIN',
  /**
   * Some departments of a membership request cannot be used: missing, deleted, outside
   * the user's organization or the caller's scope, or newly added while inactive
   * (`details.departmentIds`).
   */
  USER_MEMBERSHIP_INVALID: 'USER_MEMBERSHIP_INVALID',
  /**
   * Some units of an Admin scope request cannot be used: missing, deleted, outside the
   * Admin's organization, or newly added while inactive (`details.scopes`).
   */
  ADMIN_SCOPE_INVALID: 'ADMIN_SCOPE_INVALID',

  /** The subsystem is switched off by a Super Admin. */
  SUBSYSTEM_DISABLED: 'SUBSYSTEM_DISABLED',
  /**
   * The caller has no grant in the subsystem that gives the required permission for the
   * addressed unit (`details.permission`).
   */
  SUBSYSTEM_PERMISSION_DENIED: 'SUBSYSTEM_PERMISSION_DENIED',
  /**
   * Some grants of a request cannot be used: unknown subsystem or role, a scope level the
   * subsystem does not support, a unit that is missing, deleted, of another organization
   * or outside the caller's scope, or an expiry in the past (`details.grants`).
   */
  GRANT_INVALID: 'GRANT_INVALID',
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
