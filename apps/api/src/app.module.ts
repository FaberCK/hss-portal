import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { CsrfGuard } from './common/auth/csrf.guard.js';
import { RolesGuard } from './common/auth/roles.guard.js';
import { RequestContextInterceptor } from './common/context/request-context.js';
import { ApiExceptionFilter } from './common/errors/api-exception.filter.js';
import { ZodValidationPipe } from './common/zod/zod-validation.pipe.js';
import { APP_CONFIG, AppConfigModule } from './config/config.module.js';
import { type AppConfig } from './config/env.js';
import { AccessModule } from './core/access/access.module.js';
import { ScopeGuard } from './core/access/scope.guard.js';
import { AuditModule } from './core/audit/audit.module.js';
import { AuthModule } from './core/auth/auth.module.js';
import { JwtAuthGuard } from './core/auth/jwt-auth.guard.js';
import { MailModule } from './core/mail/mail.module.js';
import { OrgModule } from './core/org/org.module.js';
import { UsersModule } from './core/users/users.module.js';
import { HealthModule } from './health/health.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';

/**
 * Root module. Core modules of Module 0 (auth, users, org, access, subsystems, audit)
 * are registered here as they are implemented; business subsystems are loaded from
 * `src/subsystems/` (Phase 4).
 */
@Module({
  imports: [
    AppConfigModule,
    LoggerModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        pinoHttp: {
          level: config.logLevel,
          // Human-readable logs in development; JSON lines everywhere else.
          transport:
            config.nodeEnv === 'development'
              ? { target: 'pino-pretty', options: { singleLine: true } }
              : undefined,
          // Never write credentials or session tokens to the logs (plan.md section 16).
          redact: {
            paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
            censor: '[redacted]',
          },
          // Health probes run every few seconds; logging them only adds noise. Under the
          // Fastify adapter the middleware layer rewrites `req.url`, so prefer the
          // untouched `originalUrl`.
          autoLogging: {
            ignore: (req) =>
              ((req as { originalUrl?: string }).originalUrl ?? req.url ?? '').startsWith(
                '/api/health',
              ),
          },
        },
      }),
    }),
    PrismaModule,
    RedisModule,
    AuditModule,
    AccessModule,
    MailModule,
    HealthModule,
    AuthModule,
    OrgModule,
    UsersModule,
  ],
  providers: [
    // Every request body/query/param typed with a Zod DTO is validated here.
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    // One error format for the whole API: { code, message, details }.
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
    // Actor/IP/User-Agent for audit entries.
    { provide: APP_INTERCEPTOR, useClass: RequestContextInterceptor },
    // Guards run in this order. CSRF first (cheap, applies to public routes too), then
    // authentication (deny by default: everything not @Public() needs a session), then
    // the route's role policy (@SignedIn() or @Roles(); none = refused), then the
    // management scope of routes marked @ManagedScope() (AccessService).
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useExisting: ScopeGuard },
  ],
})
export class AppModule {}
