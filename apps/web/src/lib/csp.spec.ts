import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy } from './csp';

describe('contentSecurityPolicy', () => {
  const directives = (policy: string) =>
    new Map(
      policy.split('; ').map((d) => {
        const [name, ...values] = d.split(' ');
        return [name, values.join(' ')];
      }),
    );

  it('allows scripts only with the nonce in production', () => {
    const policy = directives(contentSecurityPolicy('abc123', false));
    expect(policy.get('script-src')).toBe("'self' 'nonce-abc123' 'strict-dynamic'");
    expect(policy.get('object-src')).toBe("'none'");
    expect(policy.get('frame-ancestors')).toBe("'none'");
    expect(policy.get('connect-src')).toBe("'self'");
    expect(policy.has('upgrade-insecure-requests')).toBe(true);
  });

  it('adds what the dev server needs and nothing more', () => {
    const policy = directives(contentSecurityPolicy('n', true));
    expect(policy.get('script-src')).toBe("'self' 'nonce-n' 'strict-dynamic' 'unsafe-eval'");
    expect(policy.has('upgrade-insecure-requests')).toBe(false);
  });
});
