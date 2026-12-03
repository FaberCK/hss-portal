import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer } from '@nestjs/core';
import { type GlobalRole } from '@portal/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MANAGED_SCOPE_KEY, ROLES_KEY, SIGNED_IN_KEY } from '../src/common/auth/auth.decorators.js';
import { IS_PUBLIC_KEY } from '../src/common/auth/public.decorator.js';
import { createTestApp, type TestApp } from './support/app.js';

/** One HTTP route and its access metadata. */
interface RouteInfo {
  route: string;
  isPublic: boolean;
  signedIn: boolean;
  roles: GlobalRole[];
  managedScope: boolean;
}

/** Reads metadata like Nest's `Reflector.getAllAndOverride`: handler first, then class. */
function meta<T>(key: string, handler: object, controller: object): T | undefined {
  return (Reflect.getMetadata(key, handler) ?? Reflect.getMetadata(key, controller)) as
    T | undefined;
}

/** Collects every route handler of every controller in the application. */
function collectRoutes(t: TestApp): RouteInfo[] {
  const routes: RouteInfo[] = [];
  for (const module of t.app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as (new (...args: never[]) => object) | null;
      if (!controller) continue;
      const base = String(Reflect.getMetadata(PATH_METADATA, controller) ?? '');
      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = (controller.prototype as Record<string, unknown>)[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (method === undefined) continue;
        const path = String(Reflect.getMetadata(PATH_METADATA, handler) ?? '');
        routes.push({
          route: `${RequestMethod[method]} /${base}/${path}`
            .replace(/\/+/g, '/')
            .replace(/\/$/, ''),
          isPublic: meta<boolean>(IS_PUBLIC_KEY, handler, controller) === true,
          signedIn: meta<boolean>(SIGNED_IN_KEY, handler, controller) === true,
          roles: meta<GlobalRole[]>(ROLES_KEY, handler, controller) ?? [],
          managedScope: Reflect.getMetadata(MANAGED_SCOPE_KEY, handler) !== undefined,
        });
      }
    }
  }
  return routes;
}

/**
 * "Every route has an explicit access policy" (plan.md section 7.6, Phase 3). Walks all
 * controllers registered in the real application, so a new endpoint without a policy
 * fails the build instead of being silently refused (or, worse, opened) at runtime.
 */
describe('Route access policies (e2e)', () => {
  let t: TestApp;
  let routes: RouteInfo[];

  beforeAll(async () => {
    t = await createTestApp();
    routes = collectRoutes(t);
  });
  afterAll(async () => {
    await t.app.close();
  });

  it('finds the application routes', () => {
    expect(routes.length).toBeGreaterThan(50);
  });

  it('every route declares exactly one policy: @Public, @SignedIn or @Roles', () => {
    const offenders = routes
      .filter((r) => [r.isPublic, r.signedIn, r.roles.length > 0].filter(Boolean).length !== 1)
      .map((r) => r.route);
    expect(offenders).toEqual([]);
  });

  it('every ADMIN route that addresses one entity checks the scope (@ManagedScope)', () => {
    const offenders = routes
      .filter((r) => r.roles.includes('ADMIN') && r.route.includes('/:') && !r.managedScope)
      .map((r) => r.route);
    expect(offenders).toEqual([]);
  });

  it('only authentication and health routes are public', () => {
    const publicRoutes = routes.filter((r) => r.isPublic).map((r) => r.route);
    expect(publicRoutes.every((r) => /\/(auth|health)(\/|$)/.test(r))).toBe(true);
  });

  it('scope checks are only used on routes open to ADMIN', () => {
    const pointless = routes
      .filter((r) => r.managedScope && !r.roles.includes('ADMIN'))
      .map((r) => r.route);
    expect(pointless).toEqual([]);
  });
});
