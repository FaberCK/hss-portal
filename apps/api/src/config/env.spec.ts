import { describe, expect, it } from 'vitest';
import { loadConfig } from './env.js';

/** Minimal valid environment: only the variables without defaults. */
const REQUIRED = {
  DATABASE_URL: 'postgresql://user:secret@postgres:5432/portal',
  REDIS_URL: 'redis://redis:6379/0',
  APP_URL: 'http://localhost:8080/',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  SMTP_HOST: 'mailpit',
  SMTP_FROM: 'Portal <no-reply@example.invalid>',
};

describe('loadConfig', () => {
  it('applies safe defaults for optional variables', () => {
    const config = loadConfig(REQUIRED);
    expect(config).toEqual({
      nodeEnv: 'development',
      port: 3001,
      logLevel: 'info',
      databaseUrl: REQUIRED.DATABASE_URL,
      redisUrl: REQUIRED.REDIS_URL,
      appUrl: 'http://localhost:8080',
      i18n: { defaultLocale: 'en', enabledLocales: ['en', 'pl'], defaultTimezone: 'UTC' },
      auth: {
        accessSecret: REQUIRED.JWT_ACCESS_SECRET,
        accessTtlSeconds: 900,
        refreshTtlDays: 14,
        cookieDomain: undefined,
        secureCookies: false,
      },
      mail: {
        host: 'mailpit',
        port: 587,
        user: undefined,
        pass: undefined,
        from: REQUIRED.SMTP_FROM,
      },
      rateLimit: { loginPerIp: 20, loginPerAccount: 5, windowSeconds: 900 },
      subsystems: { demo: false },
    });
  });

  it('enables the demo subsystem only when asked', () => {
    expect(loadConfig({ ...REQUIRED, ENABLE_DEMO_SUBSYSTEM: 'true' }).subsystems.demo).toBe(true);
    expect(loadConfig({ ...REQUIRED, ENABLE_DEMO_SUBSYSTEM: 'false' }).subsystems.demo).toBe(false);
    expect(() => loadConfig({ ...REQUIRED, ENABLE_DEMO_SUBSYSTEM: 'maybe' })).toThrow(
      /ENABLE_DEMO_SUBSYSTEM/,
    );
  });

  it('parses token lifetimes', () => {
    expect(loadConfig({ ...REQUIRED, JWT_ACCESS_TTL: '1h' }).auth.accessTtlSeconds).toBe(3600);
    expect(loadConfig({ ...REQUIRED, JWT_ACCESS_TTL: '30s' }).auth.accessTtlSeconds).toBe(30);
    expect(() => loadConfig({ ...REQUIRED, JWT_ACCESS_TTL: '15' })).toThrow(/JWT_ACCESS_TTL/);
  });

  it('rejects short JWT secrets and the example secret in production', () => {
    expect(() => loadConfig({ ...REQUIRED, JWT_ACCESS_SECRET: 'short' })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
    expect(() =>
      loadConfig({
        ...REQUIRED,
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: 'change-me-in-every-environment-0123456789abcdef',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('secure cookies only in production', () => {
    expect(loadConfig({ ...REQUIRED, NODE_ENV: 'production' }).auth.secureCookies).toBe(true);
  });

  it('parses explicit values', () => {
    const config = loadConfig({
      ...REQUIRED,
      NODE_ENV: 'production',
      API_PORT: '4000',
      LOG_LEVEL: 'warn',
      DEFAULT_LOCALE: 'pl',
      ENABLED_LOCALES: 'pl,en',
    });
    expect(config.port).toBe(4000);
    expect(config.i18n).toMatchObject({ defaultLocale: 'pl', enabledLocales: ['pl', 'en'] });
  });

  it('requires the database and Redis URLs', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL[\s\S]*REDIS_URL/);
  });

  it('rejects URLs with the wrong scheme', () => {
    expect(() => loadConfig({ ...REQUIRED, DATABASE_URL: 'mysql://x@y/z' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('never echoes values in the error message', () => {
    expect(() => loadConfig({ ...REQUIRED, REDIS_URL: 'not a url with secret-value' })).toThrow(
      /^(?![\s\S]*secret-value)/,
    );
  });

  it('rejects an unsupported default locale', () => {
    expect(() => loadConfig({ ...REQUIRED, DEFAULT_LOCALE: 'xx' })).toThrow(/DEFAULT_LOCALE/);
  });

  it('rejects a default locale that is not enabled', () => {
    expect(() => loadConfig({ ...REQUIRED, DEFAULT_LOCALE: 'pl', ENABLED_LOCALES: 'en' })).toThrow(
      /DEFAULT_LOCALE must be one of ENABLED_LOCALES/,
    );
  });

  it('rejects unknown locales in ENABLED_LOCALES', () => {
    expect(() => loadConfig({ ...REQUIRED, ENABLED_LOCALES: 'en,xx' })).toThrow(/ENABLED_LOCALES/);
  });

  it('rejects an invalid port', () => {
    expect(() => loadConfig({ ...REQUIRED, API_PORT: 'abc' })).toThrow(/API_PORT/);
  });
});
