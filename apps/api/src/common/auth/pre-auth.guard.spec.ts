import { type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { type AppConfig } from '../../config/env.js';
import { AppException } from '../errors/app.exception.js';
import { PreAuthGuard } from './pre-auth.guard.js';
import { Public } from './public.decorator.js';

class Routes {
  @Public()
  open(): void {}

  closed(): void {}
}

function contextFor(handler: keyof Routes): ExecutionContext {
  return {
    // Only used as a metadata key by the Reflector, never called.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    getHandler: () => Routes.prototype[handler],
    getClass: () => Routes,
  } as unknown as ExecutionContext;
}

function guard(nodeEnv: AppConfig['nodeEnv']): PreAuthGuard {
  return new PreAuthGuard(new Reflector(), { nodeEnv } as AppConfig);
}

describe('PreAuthGuard', () => {
  it('denies non-public routes in production with AUTH_REQUIRED', () => {
    expect(() => guard('production').canActivate(contextFor('closed'))).toThrow(AppException);
    try {
      guard('production').canActivate(contextFor('closed'));
    } catch (error) {
      expect((error as AppException).code).toBe('AUTH_REQUIRED');
      expect((error as AppException).getStatus()).toBe(401);
    }
  });

  it('allows public routes in production', () => {
    expect(guard('production').canActivate(contextFor('open'))).toBe(true);
  });

  it('allows every route outside production', () => {
    expect(guard('development').canActivate(contextFor('closed'))).toBe(true);
    expect(guard('test').canActivate(contextFor('closed'))).toBe(true);
  });
});
