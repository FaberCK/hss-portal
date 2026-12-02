import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { APP_CONFIG, AppConfigModule } from './config/config.module.js';
import { type AppConfig } from './config/env.js';
import { HealthModule } from './health/health.module.js';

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
    HealthModule,
  ],
})
export class AppModule {}
