import { describe, expect, it } from 'vitest';
import { loadConfig } from './env.js';

describe('loadConfig', () => {
  it('applies safe defaults for an empty environment', () => {
    const config = loadConfig({});
    expect(config).toEqual({
      nodeEnv: 'development',
      port: 3001,
      logLevel: 'info',
      i18n: { defaultLocale: 'en', enabledLocales: ['en', 'pl'] },
    });
  });

  it('parses explicit values', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      API_PORT: '4000',
      LOG_LEVEL: 'warn',
      DEFAULT_LOCALE: 'pl',
      ENABLED_LOCALES: 'pl,en',
    });
    expect(config.port).toBe(4000);
    expect(config.i18n).toEqual({ defaultLocale: 'pl', enabledLocales: ['pl', 'en'] });
  });

  it('rejects an unsupported default locale', () => {
    expect(() => loadConfig({ DEFAULT_LOCALE: 'xx' })).toThrow(/DEFAULT_LOCALE/);
  });

  it('rejects a default locale that is not enabled', () => {
    expect(() => loadConfig({ DEFAULT_LOCALE: 'pl', ENABLED_LOCALES: 'en' })).toThrow(
      /DEFAULT_LOCALE must be one of ENABLED_LOCALES/,
    );
  });

  it('rejects unknown locales in ENABLED_LOCALES', () => {
    expect(() => loadConfig({ ENABLED_LOCALES: 'en,xx' })).toThrow(/ENABLED_LOCALES/);
  });

  it('rejects an invalid port', () => {
    expect(() => loadConfig({ API_PORT: 'abc' })).toThrow(/API_PORT/);
  });
});
