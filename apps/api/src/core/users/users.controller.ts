import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  type AdminScopeList,
  type EmailChangeRequested,
  type GrantList,
  type MembershipList,
  type Paginated,
  type User,
} from '@portal/shared';
import { CurrentUser, ManagedScope, Roles } from '../../common/auth/auth.decorators.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import { IdParamDto } from '../org/org.dto.js';
import { EmailChangeService } from '../auth/email-change.service.js';
import { GrantsService } from '../subsystems/grants.service.js';
import { GrantListDto, ReplaceGrantsDto } from '../subsystems/subsystems.dto.js';
import { AdminScopesService } from './admin-scopes.service.js';
import { MembershipsService } from './memberships.service.js';
import {
  AdminScopeListDto,
  CreateUserDto,
  EmailChangeRequestedDto,
  ListUsersQueryDto,
  MembershipListDto,
  ReplaceAdminScopesDto,
  ReplaceMembershipsDto,
  RequestEmailChangeDto,
  UpdateUserDto,
  UserDto,
  UserPageDto,
} from './users.dto.js';
import { UsersService } from './users.service.js';

/**
 * User management (plan.md section 10). Super Admins manage everyone; Admins see users
 * with a membership in one of their properties and change only USER accounts among them
 * (`AccessService`). Out-of-scope users answer 404.
 */
@ApiTags('users')
@ApiCookieAuth()
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN)
@Roles('SUPER_ADMIN', 'ADMIN')
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly memberships: MembershipsService,
    private readonly adminScopes: AdminScopesService,
    private readonly grants: GrantsService,
    private readonly emailChange: EmailChangeService,
  ) {}

  /** Requests a new e-mail address for a user; it applies once the link sent there is opened. */
  @Post(':id/email-change')
  @ManagedScope('USER', 'param:id')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: "Request a change of a user's e-mail address",
    description:
      'Sends a confirmation link to the new address; the user keeps the old one until it is opened. Errors: USER_EMAIL_UNCHANGED (422), USER_EMAIL_TAKEN (409), SERVICE_UNAVAILABLE (503, mail).',
  })
  @ApiAcceptedResponse({ type: EmailChangeRequestedDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT, HttpStatus.UNPROCESSABLE_ENTITY)
  requestEmailChange(
    @Param() { id }: IdParamDto,
    @Body() body: RequestEmailChangeDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<EmailChangeRequested> {
    return this.emailChange.requestFor(id, body.newEmail, actor);
  }

  /** Lists users (Admins: users of their properties). */
  @Get()
  @ApiOperation({ summary: 'List users', description: 'Admins see users of their properties.' })
  @ApiOkResponse({ type: UserPageDto })
  list(
    @Query() query: ListUsersQueryDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<Paginated<User>> {
    return this.users.list(query, actor);
  }

  /** Returns one user. */
  @Get(':id')
  @ManagedScope('USER', 'param:id')
  @ApiOperation({ summary: 'Get a user' })
  @ApiOkResponse({ type: UserDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  get(@Param() { id }: IdParamDto): Promise<User> {
    return this.users.get(id);
  }

  /** Creates an invited user and sends the invitation. */
  @Post()
  @ApiOperation({
    summary: 'Create a user (sends an invitation)',
    description:
      'The account is INVITED until the invitation is accepted. Admins create USER accounts of their own organization and must give at least one membership in their properties. Errors: USER_EMAIL_TAKEN (409), ORG_PARENT_NOT_FOUND (422), ORG_PARENT_INACTIVE (409), USER_MEMBERSHIP_INVALID (422), SERVICE_UNAVAILABLE (503, mail failed; `details.userId` names the created account).',
  })
  @ApiCreatedResponse({ type: UserDto })
  @ApiErrors(HttpStatus.CONFLICT, HttpStatus.UNPROCESSABLE_ENTITY, HttpStatus.SERVICE_UNAVAILABLE)
  create(@Body() body: CreateUserDto, @CurrentUser() actor: AuthenticatedUser): Promise<User> {
    return this.users.create(body, actor);
  }

  /** Updates a user. */
  @Patch(':id')
  @ManagedScope('USER', 'param:id')
  @ApiOperation({
    summary: 'Update a user',
    description:
      'Admins cannot change roles (403). Errors: USER_SELF_MODIFICATION (403, own role), USER_LAST_SUPER_ADMIN (409).',
  })
  @ApiOkResponse({ type: UserDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT)
  update(
    @Param() { id }: IdParamDto,
    @Body() body: UpdateUserDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<User> {
    return this.users.update(id, body, actor);
  }

  /** Disables a user and signs them out everywhere. */
  @Post(':id/disable')
  @ManagedScope('USER', 'param:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Disable a user',
    description:
      'Revokes all sessions. Errors: USER_SELF_MODIFICATION (403), USER_LAST_SUPER_ADMIN, USER_INVALID_STATUS (409).',
  })
  @ApiOkResponse({ type: UserDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT)
  disable(@Param() { id }: IdParamDto, @CurrentUser() actor: AuthenticatedUser): Promise<User> {
    return this.users.disable(id, actor);
  }

  /** Re-enables a disabled user or unlocks a locked one. */
  @Post(':id/enable')
  @ManagedScope('USER', 'param:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Enable or unlock a user',
    description: 'Error: USER_INVALID_STATUS (409) unless DISABLED or LOCKED.',
  })
  @ApiOkResponse({ type: UserDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT)
  enable(@Param() { id }: IdParamDto): Promise<User> {
    return this.users.enable(id);
  }

  /** E-mails a password reset link. */
  @Post(':id/reset-password')
  @ManagedScope('USER', 'param:id')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Send a password reset e-mail',
    description: 'Error: USER_INVALID_STATUS (409) unless ACTIVE or LOCKED.',
  })
  @ApiAcceptedResponse()
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT, HttpStatus.SERVICE_UNAVAILABLE)
  async sendPasswordReset(@Param() { id }: IdParamDto): Promise<void> {
    await this.users.sendPasswordReset(id);
  }

  /** Re-sends the invitation. */
  @Post(':id/invite')
  @ManagedScope('USER', 'param:id')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Re-send the invitation',
    description:
      'Older invitation links stop working. Error: USER_INVALID_STATUS (409) unless INVITED.',
  })
  @ApiAcceptedResponse()
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT, HttpStatus.SERVICE_UNAVAILABLE)
  async resendInvitation(
    @Param() { id }: IdParamDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<void> {
    await this.users.resendInvitation(id, actor);
  }

  /** Lists a user's department memberships (Admins: those in their properties). */
  @Get(':id/memberships')
  @ManagedScope('USER', 'param:id')
  @ApiOperation({ summary: "List a user's department memberships" })
  @ApiOkResponse({ type: MembershipListDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  listMemberships(
    @Param() { id }: IdParamDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<MembershipList> {
    return this.memberships.list(id, actor);
  }

  /** Replaces the memberships the caller can see. */
  @Put(':id/memberships')
  @ManagedScope('USER', 'param:id')
  @ApiOperation({
    summary: "Replace a user's department memberships",
    description:
      "Sets the complete list of memberships the caller manages; memberships in properties outside an Admin's scope are kept unchanged. Setting a primary clears any other primary. Error: USER_MEMBERSHIP_INVALID (422) for departments that are missing, deleted, of another organization, outside the scope, or newly added while inactive.",
  })
  @ApiOkResponse({ type: MembershipListDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.UNPROCESSABLE_ENTITY)
  replaceMemberships(
    @Param() { id }: IdParamDto,
    @Body() body: ReplaceMembershipsDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<MembershipList> {
    return this.memberships.replace(id, body, actor);
  }

  /** Lists an Admin's management scopes. */
  @Get(':id/admin-scopes')
  @Roles('SUPER_ADMIN')
  @ApiOperation({ summary: "List an Admin's scopes (properties and HUBs)" })
  @ApiOkResponse({ type: AdminScopeListDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  listAdminScopes(@Param() { id }: IdParamDto): Promise<AdminScopeList> {
    return this.adminScopes.list(id);
  }

  /** Replaces an Admin's management scopes. */
  @Put(':id/admin-scopes')
  @Roles('SUPER_ADMIN')
  @ApiOperation({
    summary: "Replace an Admin's scopes",
    description:
      'Sets the complete list. Errors: USER_NOT_ADMIN (409), ADMIN_SCOPE_INVALID (422) for units that are missing, deleted, of another organization, or newly added while inactive.',
  })
  @ApiOkResponse({ type: AdminScopeListDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.CONFLICT, HttpStatus.UNPROCESSABLE_ENTITY)
  replaceAdminScopes(
    @Param() { id }: IdParamDto,
    @Body() body: ReplaceAdminScopesDto,
  ): Promise<AdminScopeList> {
    return this.adminScopes.replace(id, body);
  }

  /** Lists a user's subsystem grants (Admins: those on units in their scope). */
  @Get(':id/subsystem-grants')
  @ManagedScope('USER', 'param:id')
  @ApiOperation({ summary: "List a user's subsystem grants" })
  @ApiOkResponse({ type: GrantListDto })
  @ApiErrors(HttpStatus.NOT_FOUND)
  listGrants(
    @Param() { id }: IdParamDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<GrantList> {
    return this.grants.list(id, actor);
  }

  /** Replaces the subsystem grants the caller can see. */
  @Put(':id/subsystem-grants')
  @ManagedScope('USER', 'param:id')
  @ApiOperation({
    summary: "Replace a user's subsystem grants",
    description:
      'Sets the complete list of grants the caller manages. Admins see and set grants on their properties, the departments of those properties and their HUBs; other grants are kept unchanged. Error: GRANT_INVALID (422) for unknown subsystems or roles, unsupported levels, units that are missing, deleted, of another organization or outside the scope, inactive units for new grants, and expiry dates in the past.',
  })
  @ApiOkResponse({ type: GrantListDto })
  @ApiErrors(HttpStatus.NOT_FOUND, HttpStatus.UNPROCESSABLE_ENTITY)
  replaceGrants(
    @Param() { id }: IdParamDto,
    @Body() body: ReplaceGrantsDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<GrantList> {
    return this.grants.replace(id, body, actor);
  }
}
