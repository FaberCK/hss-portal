import { type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { ROLES_KEY, SIGNED_IN_KEY } from './auth.decorators.js';
import { type AuthenticatedUser } from './authenticated-user.js';
import { CsrfGuard } from './csrf.guard.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';
import { RolesGuard } from './roles.guard.js';

/** Builds a minimal HTTP execution context around a fake request. */
function contextOf(
  request: { method?: string; headers?: Record<string, string>; user?: AuthenticatedUser },
  metadata: Record<string, unknown> = {},
): ExecutionContext {
  const handler = (): void => undefined;
  for (const [key, value] of Object.entries(metadata)) {
    Reflect.defineMetadata(key, value, handler);
  }
  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => class Target {},
    switchToHttp: () => ({
      getRequest: () => ({ method: 'GET', headers: {}, ...request }),
    }),
  } as unknown as ExecutionContext;
}

const user = (globalRole: AuthenticatedUser['globalRole']): AuthenticatedUser => ({
  id: 'u1',
  email: 'u@example.test',
  globalRole,
  organizationId: null,
  sessionId: 's1',
  mustChangePassword: false,
});

describe('CsrfGuard', () => {
  const guard = new CsrfGuard();

  it('lets safe methods through without the header', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect(guard.canActivate(contextOf({ method }))).toBe(true);
    }
  });

  it('requires the header on state-changing methods', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(() => guard.canActivate(contextOf({ method }))).toThrow(
        expect.objectContaining({ code: 'CSRF_HEADER_MISSING' }),
      );
      expect(
        guard.canActivate(contextOf({ method, headers: { 'x-requested-with': 'XMLHttpRequest' } })),
      ).toBe(true);
    }
  });

  it('rejects an empty header value', () => {
    expect(() =>
      guard.canActivate(contextOf({ method: 'POST', headers: { 'x-requested-with': '' } })),
    ).toThrow();
  });
});

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('public routes are open to everyone', () => {
    expect(guard.canActivate(contextOf({}, { [IS_PUBLIC_KEY]: true }))).toBe(true);
  });

  it('denies anonymous requests on everything else', () => {
    expect(() => guard.canActivate(contextOf({}, { [SIGNED_IN_KEY]: true }))).toThrow(
      expect.objectContaining({ code: 'AUTH_REQUIRED' }),
    );
  });

  it('@SignedIn routes accept any authenticated user', () => {
    expect(guard.canActivate(contextOf({ user: user('USER') }, { [SIGNED_IN_KEY]: true }))).toBe(
      true,
    );
  });

  it('@Roles routes accept only the listed roles', () => {
    const meta = { [ROLES_KEY]: ['SUPER_ADMIN', 'ADMIN'] };
    expect(guard.canActivate(contextOf({ user: user('SUPER_ADMIN') }, meta))).toBe(true);
    expect(guard.canActivate(contextOf({ user: user('ADMIN') }, meta))).toBe(true);
    expect(() => guard.canActivate(contextOf({ user: user('USER') }, meta))).toThrow(
      expect.objectContaining({ code: 'FORBIDDEN' }),
    );
  });

  it('routes without a policy are refused, even for Super Admins (deny by default)', () => {
    for (const role of ['SUPER_ADMIN', 'ADMIN', 'USER'] as const) {
      expect(() => guard.canActivate(contextOf({ user: user(role) }))).toThrow(
        expect.objectContaining({ code: 'FORBIDDEN' }),
      );
    }
    expect(() =>
      guard.canActivate(contextOf({ user: user('SUPER_ADMIN') }, { [ROLES_KEY]: [] })),
    ).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
  });
});
