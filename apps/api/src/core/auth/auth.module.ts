import { Module } from '@nestjs/common';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service.js';
import { AccountLinksService } from './account-links.service.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { EmailChangeService } from './email-change.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { MeController } from './me.controller.js';
import { MeService } from './me.service.js';
import { PasswordService } from './password.service.js';
import { SessionsService } from './sessions.service.js';
import { TokenService } from './token.service.js';

/**
 * Authentication: sign-in, sessions, credentials, and the caller's own profile (`/me`).
 * `JwtAuthGuard` is exported for global registration in `AppModule`.
 */
@Module({
  controllers: [AuthController, MeController],
  providers: [
    TokenService,
    PasswordService,
    SessionsService,
    AccountLinksService,
    AuthService,
    EmailChangeService,
    MeService,
    RateLimiterService,
    JwtAuthGuard,
  ],
  exports: [
    TokenService,
    PasswordService,
    SessionsService,
    AccountLinksService,
    EmailChangeService,
    RateLimiterService,
    JwtAuthGuard,
  ],
})
export class AuthModule {}
