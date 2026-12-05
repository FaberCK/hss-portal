/**
 * Nest DTO classes for the auth, profile and user endpoints, generated from the shared Zod
 * schemas (validation + OpenAPI).
 */
import {
  adminScopeListSchema,
  changePasswordSchema,
  confirmEmailChangeSchema,
  emailChangeRequestedSchema,
  requestEmailChangeSchema,
  requestOwnEmailChangeSchema,
  membershipListResponseSchema,
  replaceAdminScopesSchema,
  replaceMembershipsSchema,
  createUserSchema,
  forgotPasswordSchema,
  listUsersQuerySchema,
  loginSchema,
  meSchema,
  paginatedSchema,
  sessionSchema,
  setPasswordWithTokenSchema,
  updateMeSchema,
  updateUserSchema,
  userSchema,
} from '@portal/shared';
import { z } from 'zod';
import { createZodDto } from '../../common/zod/zod-dto.js';

/** Body of `POST /auth/login`. */
export class LoginDto extends createZodDto(loginSchema) {}
/** Body of `POST /auth/forgot-password`. */
export class ForgotPasswordDto extends createZodDto(forgotPasswordSchema) {}
/** Body of `POST /auth/reset-password` and `POST /auth/accept-invitation`. */
export class SetPasswordWithTokenDto extends createZodDto(setPasswordWithTokenSchema) {}
/** Body of `POST /auth/change-password`. */
export class ChangePasswordDto extends createZodDto(changePasswordSchema) {}
/** Body of `POST /auth/confirm-email-change`. */
export class ConfirmEmailChangeDto extends createZodDto(confirmEmailChangeSchema) {}
/** Body of `POST /me/email-change`. */
export class RequestOwnEmailChangeDto extends createZodDto(requestOwnEmailChangeSchema) {}
/** Body of `POST /users/:id/email-change`. */
export class RequestEmailChangeDto extends createZodDto(requestEmailChangeSchema) {}
/** Response of an e-mail change request. */
export class EmailChangeRequestedDto extends createZodDto(emailChangeRequestedSchema, 'output') {}

/** The signed-in user's profile. */
export class MeDto extends createZodDto(meSchema, 'output') {}
/** Body of `PATCH /me`. */
export class UpdateMeDto extends createZodDto(updateMeSchema) {}
/** One signed-in device. */
export class SessionDto extends createZodDto(sessionSchema, 'output') {}
/** List of signed-in devices. */
export class SessionListDto extends createZodDto(
  z.object({ items: z.array(sessionSchema) }),
  'output',
) {}

/** Body of `POST /users`. */
export class CreateUserDto extends createZodDto(createUserSchema) {}
/** Body of `PATCH /users/:id`. */
export class UpdateUserDto extends createZodDto(updateUserSchema) {}
/** Query of `GET /users`. */
export class ListUsersQueryDto extends createZodDto(listUsersQuerySchema) {}
/** A user as seen by administrators. */
export class UserDto extends createZodDto(userSchema, 'output') {}
/** Body of `PUT /users/:id/memberships`. */
export class ReplaceMembershipsDto extends createZodDto(replaceMembershipsSchema) {}
/** A user's memberships. */
export class MembershipListDto extends createZodDto(membershipListResponseSchema, 'output') {}
/** Body of `PUT /users/:id/admin-scopes`. */
export class ReplaceAdminScopesDto extends createZodDto(replaceAdminScopesSchema) {}
/** An Admin's scopes. */
export class AdminScopeListDto extends createZodDto(adminScopeListSchema, 'output') {}
/** One page of users. */
export class UserPageDto extends createZodDto(paginatedSchema(userSchema), 'output') {}
