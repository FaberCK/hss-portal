import {
  DEFAULT_LOCALE,
  type Locale,
  SUPPORTED_LOCALES,
  isSupportedLocale,
  parseEnabledLocales,
} from '@portal/shared';
import { z } from 'zod';

/**
 * Schema of the environment variables the API reads.
 *
 * Validation happens once at startup (see {@link loadConfig}); a bad configuration
 * stops the process instead of failing later on the first request that needs it.
 * Variables are added here phase by phase as the code starts to use them; the full
 * list with explanations lives in `.env.example`.
 */
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    // No defaults: connection strings carry credentials and must be set explicitly.
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    DEFAULT_LOCALE: z
      .string()
      .default(DEFAULT_LOCALE)
      .refine(isSupportedLocale, {
        message: `must be one of: ${SUPPORTED_LOCALES.join(', ')}`,
      }),
    ENABLED_LOCALES: z.string().optional(),
  })
  .transform((env, ctx) => {
    let enabledLocales: Locale[] = [];
    try {
      enabledLocales = parseEnabledLocales(env.ENABLED_LOCALES);
    } catch (error) {
      ctx.addIssue({
        code: 'custom',
        path: ['ENABLED_LOCALES'],
        message: (error as Error).message,
      });
      return z.NEVER;
    }
    const defaultLocale = env.DEFAULT_LOCALE;
    if (!enabledLocales.includes(defaultLocale)) {
      ctx.addIssue({
        code: 'custom',
        path: ['DEFAULT_LOCALE'],
        message: 'DEFAULT_LOCALE must be one of ENABLED_LOCALES',
      });
      return z.NEVER;
    }
    return {
      nodeEnv: env.NODE_ENV,
      port: env.API_PORT,
      logLevel: env.LOG_LEVEL,
      databaseUrl: env.DATABASE_URL,
      redisUrl: env.REDIS_URL,
      i18n: { defaultLocale, enabledLocales },
    };
  });

/** Validated, typed API configuration derived from the environment. */
export type AppConfig = z.output<typeof envSchema>;

/**
 * Parses and validates the process environment.
 * @param env Usually `process.env`; tests pass a literal object.
 * @returns The typed configuration.
 * @throws Error listing every invalid variable (values are never echoed, they may be secrets).
 */
export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return result.data;
}
