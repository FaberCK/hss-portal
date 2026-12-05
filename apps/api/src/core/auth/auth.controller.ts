import { Body, Controller, HttpCode, HttpStatus, Inject, Post, Req, Res } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { type Me } from '@portal/shared';
import { type FastifyReply, type FastifyRequest } from 'fastify';
import {
  AllowPendingPasswordChange,
  CurrentUser,
  SignedIn,
} from '../../common/auth/auth.decorators.js';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { Public } from '../../common/auth/public.decorator.js';
import { ApiErrors } from '../../common/swagger/api-errors.decorator.js';
import { APP_CONFIG } from '../../config/config.module.js';
import { type AppConfig } from '../../config/env.js';
import {
  ChangePasswordDto,
  ConfirmEmailChangeDto,
  ForgotPasswordDto,
  LoginDto,
  MeDto,
  SetPasswordWithTokenDto,
} from '../users/users.dto.js';
import { MeService } from './me.service.js';
import { clearAuthCookies, readCookie, REFRESH_COOKIE, setAuthCookies } from './auth-cookies.js';
import { AuthService } from './auth.service.js';
import { EmailChangeService } from './email-change.service.js';

/**
 * Sign-in, sessions and credentials (plan.md sections 8 and 10). Tokens travel only in
 * HttpOnly cookies, never in response bodies. All state-changing calls need the
 * `X-Requested-With` header (CSRF protection).
 */
@ApiTags('auth')
@ApiErrors(HttpStatus.BAD_REQUEST, HttpStatus.FORBIDDEN, HttpStatus.TOO_MANY_REQUESTS)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly me: MeService,
    private readonly emailChange: EmailChangeService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Signs in and sets the session cookies. */
  @Post('login')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sign in',
    description:
      'Sets `access_token` and `refresh_token` cookies. Errors: AUTH_INVALID_CREDENTIALS (401, also for unknown e-mails), AUTH_ACCOUNT_LOCKED (423), AUTH_ACCOUNT_DISABLED (403), RATE_LIMITED (429).',
  })
  @ApiOkResponse({ type: MeDto })
  @ApiErrors(HttpStatus.UNAUTHORIZED, HttpStatus.LOCKED)
  async login(
    @Body() body: LoginDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<Me> {
    const tokens = await this.auth.login(body);
    setAuthCookies(reply, this.config, tokens);
    return this.me.getProfile(tokens.userId);
  }

  /** Rotates the refresh token. */
  @Post('refresh')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Refresh the session',
    description:
      'Uses the `refresh_token` cookie, issues new cookies. Errors: AUTH_REFRESH_INVALID, AUTH_REFRESH_REUSED (the session was revoked) – both 401 and clear the cookies.',
  })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.UNAUTHORIZED)
  async refresh(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    try {
      const tokens = await this.auth.refresh(readCookie(request, REFRESH_COOKIE));
      setAuthCookies(reply, this.config, tokens);
    } catch (error) {
      // A failed refresh leaves the client signed out; do not keep dead cookies around.
      clearAuthCookies(reply, this.config);
      throw error;
    }
  }

  /** Signs out of this device. */
  @Post('logout')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Sign out of this device', description: 'Always succeeds.' })
  @ApiNoContentResponse()
  async logout(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    // Public route: request.user is not set, so the access token is not consulted; the
    // refresh cookie (sent to /api/v1/auth) identifies the session.
    await this.auth.logout(readCookie(request, REFRESH_COOKIE), request.user);
    clearAuthCookies(reply, this.config);
  }

  /** Signs out of every device. */
  @Post('logout-all')
  @SignedIn()
  @AllowPendingPasswordChange()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Sign out of all devices (including this one)' })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.UNAUTHORIZED)
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    await this.auth.logoutAll(user);
    clearAuthCookies(reply, this.config);
  }

  /** Requests a password reset e-mail. */
  @Post('forgot-password')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Request a password reset e-mail',
    description:
      'Always 202, whether or not the address belongs to an account (no account enumeration).',
  })
  @ApiAcceptedResponse()
  async forgotPassword(@Body() body: ForgotPasswordDto): Promise<void> {
    await this.auth.forgotPassword(body.email);
  }

  /** Sets a new password with a reset link token. */
  @Post('reset-password')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Set a new password from a reset link',
    description:
      'Signs out all devices and unlocks the account. Errors: AUTH_LINK_INVALID (400), AUTH_PASSWORD_TOO_WEAK (422).',
  })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.UNPROCESSABLE_ENTITY)
  async resetPassword(@Body() body: SetPasswordWithTokenDto): Promise<void> {
    await this.auth.resetPassword(body);
  }

  /** Activates an invited account. */
  @Post('accept-invitation')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Accept an invitation and set the first password',
    description: 'Errors: AUTH_LINK_INVALID (400), AUTH_PASSWORD_TOO_WEAK (422).',
  })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.UNPROCESSABLE_ENTITY)
  async acceptInvitation(@Body() body: SetPasswordWithTokenDto): Promise<void> {
    await this.auth.acceptInvitation(body);
  }

  /** Confirms a new e-mail address with the token from the link sent to it (Phase 6a). */
  @Post('confirm-email-change')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Confirm an e-mail address change',
    description:
      'Changes the address and signs the user out everywhere. Errors: AUTH_LINK_INVALID (400), USER_EMAIL_TAKEN (409).',
  })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.CONFLICT)
  async confirmEmailChange(@Body() body: ConfirmEmailChangeDto): Promise<void> {
    await this.emailChange.confirm(body.token);
  }

  /** Changes the own password. */
  @Post('change-password')
  @SignedIn()
  @AllowPendingPasswordChange()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Change the own password',
    description:
      'Signs out other devices. Errors: AUTH_CURRENT_PASSWORD_INVALID (400), AUTH_PASSWORD_TOO_WEAK (422).',
  })
  @ApiNoContentResponse()
  @ApiErrors(HttpStatus.UNAUTHORIZED, HttpStatus.UNPROCESSABLE_ENTITY)
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ChangePasswordDto,
  ): Promise<void> {
    await this.auth.changePassword(user, body);
  }
}
