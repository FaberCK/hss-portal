import {
  DEFAULT_LOCALE,
  type Locale,
  SUPPORTED_LOCALES,
  isSupportedLocale,
  isValidTimeZone,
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
    DEFAULT_TIMEZONE: z
      .string()
      .default('UTC')
      .refine(isValidTimeZone, { message: 'must be an IANA time zone' }),

    // Public base URL of the portal, used to build links in e-mails.
    APP_URL: z.url({ protocol: /^https?$/ }),

    // Auth. The secret has no default: a guessable signing key would let anyone mint
    // access tokens.
    JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters'),
    JWT_ACCESS_TTL: z
      .string()
      .regex(/^\d+[smh]$/, 'must look like 900s, 15m or 1h')
      .default('15m'),
    REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
    COOKIE_DOMAIN: z.string().optional(),

    // Mail.
    SMTP_HOST: z.string().min(1),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    SMTP_FROM: z.string().min(3),

    // Brute-force protection (plan.md section 8).
    RATE_LIMIT_LOGIN_PER_IP: z.coerce.number().int().min(1).default(20),
    RATE_LIMIT_LOGIN_PER_ACCOUNT: z.coerce.number().int().min(1).default(5),
    RATE_LIMIT_WINDOW_MINUTES: z.coerce.number().int().min(1).default(15),

    // Subsystems (plan.md section 5.2): the example subsystem is opt-in.
    ENABLE_DEMO_SUBSYSTEM: z.stringbool().default(false),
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
    if (env.NODE_ENV === 'production' && env.JWT_ACCESS_SECRET.startsWith('change-me')) {
      // The example value from .env.example is public; refuse to run with it.
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'must be replaced with a random secret in production',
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
      appUrl: env.APP_URL.replace(/\/+$/, ''),
      i18n: { defaultLocale, enabledLocales, defaultTimezone: env.DEFAULT_TIMEZONE },
      auth: {
        accessSecret: env.JWT_ACCESS_SECRET,
        accessTtlSeconds: parseDuration(env.JWT_ACCESS_TTL),
        refreshTtlDays: env.REFRESH_TTL_DAYS,
        cookieDomain: env.COOKIE_DOMAIN || undefined,
        // Browsers drop Secure cookies on plain-HTTP origins other than localhost;
        // production always runs behind HTTPS (Caddy).
        secureCookies: env.NODE_ENV === 'production',
      },
      mail: {
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        user: env.SMTP_USER || undefined,
        pass: env.SMTP_PASS || undefined,
        from: env.SMTP_FROM,
      },
      rateLimit: {
        loginPerIp: env.RATE_LIMIT_LOGIN_PER_IP,
        loginPerAccount: env.RATE_LIMIT_LOGIN_PER_ACCOUNT,
        windowSeconds: env.RATE_LIMIT_WINDOW_MINUTES * 60,
      },
      subsystems: { demo: env.ENABLE_DEMO_SUBSYSTEM },
    };
  });

/** Converts `900s` / `15m` / `1h` (already validated) to seconds. */
function parseDuration(value: string): number {
  const amount = Number.parseInt(value, 10);
  const unit = value.at(-1);
  return amount * (unit === 'h' ? 3600 : unit === 'm' ? 60 : 1);
}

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
