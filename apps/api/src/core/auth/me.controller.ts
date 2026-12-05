import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { type EmailChangeRequested, type Me, type MeAccess, type Session } from '@portal/shared';
import {
  AllowPendingPasswordChange,
  CurrentUser,
  SignedIn,
} from '../../common/auth/auth.decorators.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import { AccessService } from '../access/access.service.js';
import { IdParamDto } from '../org/org.dto.js';
import { MeAccessDto } from '../subsystems/subsystems.dto.js';
import {
  EmailChangeRequestedDto,
  MeDto,
  RequestOwnEmailChangeDto,
  SessionListDto,
  UpdateMeDto,
} from '../users/users.dto.js';
import { EmailChangeService } from './email-change.service.js';
import { MeService } from './me.service.js';

/** The signed-in user's profile and devices; open to every role. */
@ApiTags('me')
@ApiCookieAuth()
@SignedIn()
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN)
@Controller('me')
export class MeController {
  constructor(
    private readonly me: MeService,
    private readonly access: AccessService,
    private readonly emailChange: EmailChangeService,
  ) {}

  /** Requests a new e-mail address; it applies once the link sent there is opened. */
  @Post('email-change')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Request a change of the own e-mail address',
    description:
      'Sends a confirmation link to the new address. Errors: AUTH_CURRENT_PASSWORD_INVALID (400), USER_EMAIL_UNCHANGED (422), USER_EMAIL_TAKEN (409), SERVICE_UNAVAILABLE (503, mail).',
  })
  @ApiAcceptedResponse({ type: EmailChangeRequestedDto })
  @ApiErrors(HttpStatus.CONFLICT, HttpStatus.UNPROCESSABLE_ENTITY)
  requestEmailChange(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: RequestOwnEmailChangeDto,
  ): Promise<EmailChangeRequested> {
    return this.emailChange.requestOwn(user, body.newEmail, body.currentPassword);
  }

  /** Returns the own profile. */
  @Get()
  @AllowPendingPasswordChange()
  @ApiOperation({
    summary: 'Own profile',
    description: 'Includes `effectiveLocale`/`effectiveTimezone` after organization fallback.',
  })
  @ApiOkResponse({ type: MeDto })
  get(@CurrentUser() user: AuthenticatedUser): Promise<Me> {
    return this.me.getProfile(user.id);
  }

  /** Returns what the caller may do (for building the navigation). */
  @Get('access')
  @ApiOperation({
    summary: 'Own effective access',
    description:
      'Portal administration scope and the active subsystems with at least one live grant, with roles, scopes and permissions. The API still authorizes every request itself.',
  })
  @ApiOkResponse({ type: MeAccessDto })
  effectiveAccess(@CurrentUser() user: AuthenticatedUser): Promise<MeAccess> {
    return this.access.getEffectiveAccess(user);
  }

  /** Updates the own profile and preferences. */
  @Patch()
  @ApiOperation({ summary: 'Update own profile, language and time zone' })
  @ApiOkResponse({ type: MeDto })
  update(@CurrentUser() user: AuthenticatedUser, @Body() body: UpdateMeDto): Promise<Me> {
    return this.me.updateProfile(user, body);
  }

  /** Lists signed-in devices. */
  @Get('sessions')
  @ApiOperation({ summary: 'Own signed-in devices' })
  @ApiOkResponse({ type: SessionListDto })
  async sessions(@CurrentUser() user: AuthenticatedUser): Promise<{ items: Session[] }> {
    return { items: await this.me.listSessions(user) };
  }

  /** Signs one device out. */
  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Sign out one device' })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.NOT_FOUND)
  async revokeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param() { id }: IdParamDto,
  ): Promise<void> {
    await this.me.revokeSession(user, id);
  }
}
