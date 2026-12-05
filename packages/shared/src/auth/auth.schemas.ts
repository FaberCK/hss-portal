/**
 * Zod schemas of the authentication endpoints (plan.md section 8).
 */
import { z } from 'zod';
import { idSchema } from '../org/org.schemas.js';
import { emailSchema } from '../users/users.schemas.js';

/** Minimum length of a new password (plan.md section 8). */
export const PASSWORD_MIN_LENGTH = 12;

/**
 * Maximum password length. Bounded so a huge input cannot make the (deliberately slow)
 * password hashing a denial-of-service vector.
 */
export const PASSWORD_MAX_LENGTH = 128;

/**
 * A new password. Length is checked here (and in the web form); the API additionally
 * rejects common passwords (`AUTH_PASSWORD_TOO_WEAK`), which needs a large dictionary
 * that does not belong in the browser bundle.
 */
export const newPasswordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

/** A password being verified (no policy: old passwords may predate it). */
export const anyPasswordSchema = z.string().min(1).max(PASSWORD_MAX_LENGTH);

/** Opaque token from a password reset or invitation link (base64url). */
export const linkTokenSchema = z
  .string()
  .trim()
  .min(20)
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/, 'invalid token format');

/**
 * Login name typed at sign-in (Phase 6a): an e-mail address (contains `@`) or an EID.
 * Normalized here the way each is stored (e-mail lower-cased, EID upper-cased); its
 * format is not validated further, so a wrong value is just "invalid credentials".
 */
export const loginIdentifierSchema = z
  .string()
  .trim()
  .min(1)
  .max(254)
  .transform((value) => (value.includes('@') ? value.toLowerCase() : value.toUpperCase()));

/** Whether a normalized login identifier is an e-mail address (else an EID). */
export function isEmailLogin(login: string): boolean {
  return login.includes('@');
}

/** Body of `POST /auth/login`. */
export const loginSchema = z.object({ login: loginIdentifierSchema, password: anyPasswordSchema });
/** Body of `POST /auth/login`. */
export type LoginInput = z.infer<typeof loginSchema>;

/** Body of `POST /auth/confirm-email-change`. */
export const confirmEmailChangeSchema = z.object({ token: linkTokenSchema });
/** Body of `POST /auth/confirm-email-change`. */
export type ConfirmEmailChangeInput = z.infer<typeof confirmEmailChangeSchema>;

/** Body of `POST /auth/forgot-password`. */
export const forgotPasswordSchema = z.object({ email: emailSchema });
/** Body of `POST /auth/forgot-password`. */
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

/** Body of `POST /auth/reset-password` and `POST /auth/accept-invitation`. */
export const setPasswordWithTokenSchema = z.object({
  token: linkTokenSchema,
  password: newPasswordSchema,
});
/** Body of `POST /auth/reset-password` and `POST /auth/accept-invitation`. */
export type SetPasswordWithTokenInput = z.infer<typeof setPasswordWithTokenSchema>;

/** Body of `POST /auth/change-password`. */
export const changePasswordSchema = z.object({
  currentPassword: anyPasswordSchema,
  newPassword: newPasswordSchema,
});
/** Body of `POST /auth/change-password`. */
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/** Why a password was rejected by the policy (`details.reasons` of AUTH_PASSWORD_TOO_WEAK). */
export const passwordWeaknessSchema = z.enum([
  /** Shorter than {@link PASSWORD_MIN_LENGTH}. */
  'TOO_SHORT',
  /** Found in the list of most common passwords. */
  'TOO_COMMON',
  /** Contains the user's e-mail name. */
  'CONTAINS_EMAIL',
  /** Same as the current password. */
  'SAME_AS_CURRENT',
]);
/** Why a password was rejected. */
export type PasswordWeakness = z.infer<typeof passwordWeaknessSchema>;

/** One signed-in device of the current user (`GET /me/sessions`). */
export const sessionSchema = z.object({
  /** Session (family) id; use it with `DELETE /me/sessions/:id`. */
  id: idSchema,
  userAgent: z.string().nullable(),
  ip: z.string().nullable(),
  /** When the user signed in on this device. */
  createdAt: z.iso.datetime(),
  /** Last token refresh. */
  lastUsedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  /** True for the session making this request. */
  current: z.boolean(),
});
/** One signed-in device. */
export type Session = z.infer<typeof sessionSchema>;
