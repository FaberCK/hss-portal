import { Global, Module } from '@nestjs/common';
import { type AppConfig, loadConfig } from './env.js';

/** Injection token for the validated {@link AppConfig}. */
export const APP_CONFIG = Symbol('APP_CONFIG');

/**
 * Provides the validated configuration to the whole application.
 *
 * Global because almost every module needs some setting, and the config is
 * immutable, so sharing one instance has no coupling cost.
 */
@Global()
@Module({
  providers: [{ provide: APP_CONFIG, useFactory: (): AppConfig => loadConfig(process.env) }],
  exports: [APP_CONFIG],
})
export class AppConfigModule {}
