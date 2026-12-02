import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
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
import { type Paginated, type User } from '@portal/shared';
import { CurrentUser } from '../../common/auth/auth.decorators.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import { IdParamDto } from '../org/org.dto.js';
import {
  CreateUserDto,
  ListUsersQueryDto,
  UpdateUserDto,
  UserDto,
  UserPageDto,
} from './users.dto.js';
import { UsersService } from './users.service.js';

/** User management (SUPER_ADMIN in Phase 2; ADMIN within scope from Phase 3). */
@ApiTags('users')
@ApiCookieAuth()
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN)
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  /** Lists users. */
  @Get()
  @ApiOperation({ summary: 'List users' })
  @ApiOkResponse({ type: UserPageDto })
  list(@Query() query: ListUsersQueryDto): Promise<Paginated<User>> {
    return this.users.list(query);
  }

  /** Returns one user. */
  @Get(':id')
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
      'The account is INVITED until the invitation is accepted. Errors: USER_EMAIL_TAKEN (409), ORG_PARENT_NOT_FOUND (422), ORG_PARENT_INACTIVE (409), SERVICE_UNAVAILABLE (503, mail failed; `details.userId` names the created account).',
  })
  @ApiCreatedResponse({ type: UserDto })
  @ApiErrors(HttpStatus.CONFLICT, HttpStatus.UNPROCESSABLE_ENTITY, HttpStatus.SERVICE_UNAVAILABLE)
  create(@Body() body: CreateUserDto, @CurrentUser() actor: AuthenticatedUser): Promise<User> {
    return this.users.create(body, actor);
  }

  /** Updates a user. */
  @Patch(':id')
  @ApiOperation({
    summary: 'Update a user',
    description: 'Errors: USER_SELF_MODIFICATION (403, own role), USER_LAST_SUPER_ADMIN (409).',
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
}
