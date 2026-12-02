import { describe, expect, it } from 'vitest';
import { loadConfig } from './env.js';

/** Minimal valid environment: only the variables without defaults. */
const REQUIRED = {
  DATABASE_URL: 'postgresql://user:secret@postgres:5432/portal',
  REDIS_URL: 'redis://redis:6379/0',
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
      i18n: { defaultLocale: 'en', enabledLocales: ['en', 'pl'] },
    });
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
    expect(config.i18n).toEqual({ defaultLocale: 'pl', enabledLocales: ['pl', 'en'] });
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
