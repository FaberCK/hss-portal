import { describe, expect, it } from 'vitest';
import { type Locale } from './locales.js';
import { matchAcceptLanguage, resolveLocale } from './resolve-locale.js';

const ENABLED: Locale[] = ['en', 'pl'];

describe('resolveLocale', () => {
  it('prefers the user profile over everything else', () => {
    expect(
      resolveLocale(
        { userLocale: 'pl', cookieLocale: 'en', organizationLocale: 'en', acceptLanguage: 'en' },
        ENABLED,
        'en',
      ),
    ).toBe('pl');
  });

  it('uses the cookie choice when there is no user locale', () => {
    expect(resolveLocale({ cookieLocale: 'pl', organizationLocale: 'en' }, ENABLED, 'en')).toBe(
      'pl',
    );
  });

  it('falls back to the organization default, then Accept-Language, then the default', () => {
    expect(resolveLocale({ organizationLocale: 'pl', acceptLanguage: 'en' }, ENABLED, 'en')).toBe(
      'pl',
    );
    expect(resolveLocale({ acceptLanguage: 'pl-PL,pl;q=0.9' }, ENABLED, 'en')).toBe('pl');
    expect(resolveLocale({}, ENABLED, 'pl')).toBe('pl');
  });

  it('skips candidates that are not enabled', () => {
    expect(resolveLocale({ userLocale: 'pl', cookieLocale: 'de' }, ['en'], 'en')).toBe('en');
  });

  it('normalizes case and whitespace', () => {
    expect(resolveLocale({ userLocale: ' PL ' }, ENABLED, 'en')).toBe('pl');
  });
});

describe('matchAcceptLanguage', () => {
  it('honours quality values over header order', () => {
    expect(matchAcceptLanguage('en;q=0.5, pl;q=0.9', ENABLED)).toBe('pl');
  });

  it('keeps header order for equal quality', () => {
    expect(matchAcceptLanguage('pl, en', ENABLED)).toBe('pl');
  });

  it('matches a regional tag to its base language', () => {
    expect(matchAcceptLanguage('pl-PL', ENABLED)).toBe('pl');
  });

  it('ignores q=0, wildcards and unsupported languages', () => {
    expect(matchAcceptLanguage('pl;q=0, de, *', ENABLED)).toBeUndefined();
  });

  it('handles empty input', () => {
    expect(matchAcceptLanguage(undefined, ENABLED)).toBeUndefined();
    expect(matchAcceptLanguage('', ENABLED)).toBeUndefined();
  });
});
