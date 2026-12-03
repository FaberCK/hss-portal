import { describe, expect, it } from 'vitest';
import { loginPath, safeReturnTo } from './return-to';

describe('safeReturnTo', () => {
  it('keeps same-site paths', () => {
    expect(safeReturnTo('/profile?tab=sessions')).toBe('/profile?tab=sessions');
    expect(safeReturnTo('/s/demo')).toBe('/s/demo');
  });

  it.each(['https://evil.example', '//evil.example', '/\\evil.example', 'profile', '', null])(
    'rejects %s',
    (value) => {
      expect(safeReturnTo(value)).toBe('/');
    },
  );

  it('never returns to the login page itself', () => {
    expect(safeReturnTo('/login?returnTo=/x')).toBe('/');
  });
});

describe('loginPath', () => {
  it('encodes returnTo and reason', () => {
    expect(loginPath('/s/demo?x=1', 'expired')).toBe(
      '/login?returnTo=%2Fs%2Fdemo%3Fx%3D1&reason=expired',
    );
    expect(loginPath('/')).toBe('/login');
  });
});
