import { describe, expect, it } from 'vitest';
import {
  LOCALE_METADATA,
  SUPPORTED_LOCALES,
  isSupportedLocale,
  parseEnabledLocales,
} from './locales.js';

describe('locale registry', () => {
  it('has metadata for every supported locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(LOCALE_METADATA[locale]).toBeDefined();
    }
  });

  it('recognizes supported locales only', () => {
    expect(isSupportedLocale('en')).toBe(true);
    expect(isSupportedLocale('pl')).toBe(true);
    expect(isSupportedLocale('xx')).toBe(false);
    expect(isSupportedLocale(undefined)).toBe(false);
  });
});

describe('parseEnabledLocales', () => {
  it('enables all supported locales when unset or empty', () => {
    expect(parseEnabledLocales(undefined)).toEqual([...SUPPORTED_LOCALES]);
    expect(parseEnabledLocales('  ')).toEqual([...SUPPORTED_LOCALES]);
  });

  it('keeps configured order, trims, lower-cases and de-duplicates', () => {
    expect(parseEnabledLocales(' PL , en,pl ')).toEqual(['pl', 'en']);
  });

  it('rejects unsupported codes', () => {
    expect(() => parseEnabledLocales('en,xx')).toThrow(/Unsupported locale "xx"/);
  });

  it('rejects a list with no locales', () => {
    expect(() => parseEnabledLocales(',,')).toThrow(/at least one/);
  });
});
