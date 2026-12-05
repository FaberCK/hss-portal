import { HttpStatus } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildOpenApiDocument } from '../src/swagger.js';
import { createTestApp, resetState, signInAsSuperAdmin, type TestApp } from './support/app.js';
import { V1 } from './support/org-fixtures.js';

/** Cross-cutting behaviour: probes, error format, validation, OpenAPI coverage. */
describe('Platform (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
    await resetState(t);
    await signInAsSuperAdmin(t);
  });
  afterAll(async () => {
    await t.app.close();
  });

  describe('health', () => {
    it('GET /api/health returns ok', async () => {
      await t.http().get('/api/health').expect(200).expect({ status: 'ok' });
    });

    it('health is version-neutral (no /api/v1/health)', async () => {
      await t.http().get('/api/v1/health').expect(404);
    });

    it('GET /api/health/ready checks the database and Redis', async () => {
      await t
        .http()
        .get('/api/health/ready')
        .expect(200)
        .expect({ status: 'ok', checks: { database: 'up', redis: 'up' } });
    });
  });

  describe('errors', () => {
    it('validation errors list every issue with its path', async () => {
      const res = await t
        .http()
        .post(`${V1}/organizations`)
        .send({ code: 'bad code!', defaultLocale: 'xx', defaultTimezone: 'Mars/Base' })
        .expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(res.body.details.location).toBe('body');
      const paths = res.body.details.issues.map((i: { path: string }) => i.path).sort();
      expect(paths).toEqual(['code', 'defaultLocale', 'defaultTimezone', 'name']);
    });

    it('malformed ids are a validation error, not a 500', async () => {
      const res = await t.http().get(`${V1}/divisions/not-a-uuid`).expect(400);
      expect(res.body).toMatchObject({
        code: 'VALIDATION_FAILED',
        details: { location: 'param' },
      });
    });

    it('query parameters are validated (pageSize cap)', async () => {
      const res = await t.http().get(`${V1}/divisions?pageSize=1000`).expect(400);
      expect(res.body.details.location).toBe('query');
    });

    it('malformed JSON is a 400 with the standard body', async () => {
      const res = await t
        .http()
        .post(`${V1}/organizations`)
        .set('content-type', 'application/json')
        .send('{"code":')
        .expect(400);
      expect(res.body).toMatchObject({ code: 'BAD_REQUEST', message: expect.any(String) });
    });

    it('unknown routes are a 404 with the standard body', async () => {
      const res = await t.http().get(`${V1}/nope`).expect(404);
      expect(res.body.code).toBe('NOT_FOUND');
    });
  });

  describe('OpenAPI', () => {
    it('documents every route with responses and named schemas', () => {
      const doc = buildOpenApiDocument(t.app);
      const expected: Array<[string, string]> = [
        ['get', '/api/health'],
        ['get', '/api/health/ready'],
        ['get', '/api/v1/org/tree'],
        ['put', '/api/v1/hubs/{id}/properties'],
        ['post', '/api/v1/auth/login'],
        ['post', '/api/v1/auth/refresh'],
        ['post', '/api/v1/auth/logout'],
        ['post', '/api/v1/auth/logout-all'],
        ['post', '/api/v1/auth/forgot-password'],
        ['post', '/api/v1/auth/reset-password'],
        ['post', '/api/v1/auth/accept-invitation'],
        ['post', '/api/v1/auth/change-password'],
        ['post', '/api/v1/auth/confirm-email-change'],
        ['post', '/api/v1/me/email-change'],
        ['post', '/api/v1/users/{id}/email-change'],
        ['get', '/api/v1/properties/{id}/departments'],
        ['put', '/api/v1/properties/{id}/departments'],
        ['get', '/api/v1/me'],
        ['patch', '/api/v1/me'],
        ['get', '/api/v1/me/sessions'],
        ['delete', '/api/v1/me/sessions/{id}'],
        ['get', '/api/v1/users'],
        ['post', '/api/v1/users'],
        ['get', '/api/v1/users/{id}'],
        ['patch', '/api/v1/users/{id}'],
        ['post', '/api/v1/users/{id}/disable'],
        ['post', '/api/v1/users/{id}/enable'],
        ['post', '/api/v1/users/{id}/reset-password'],
        ['post', '/api/v1/users/{id}/invite'],
        ['get', '/api/v1/users/{id}/memberships'],
        ['put', '/api/v1/users/{id}/memberships'],
        ['get', '/api/v1/users/{id}/admin-scopes'],
        ['put', '/api/v1/users/{id}/admin-scopes'],
        ['get', '/api/v1/users/{id}/subsystem-grants'],
        ['put', '/api/v1/users/{id}/subsystem-grants'],
        ['get', '/api/v1/me/access'],
        ['get', '/api/v1/audit-logs'],
        ['get', '/api/v1/subsystems'],
        ['patch', '/api/v1/subsystems/{key}'],
        ['get', '/api/v1/subsystems/{key}/roles'],
        ['get', '/api/v1/subsystems/{key}/permissions'],
        // The demo subsystem (enabled in tests).
        ['get', '/api/v1/s/demo/overview'],
        ['get', '/api/v1/s/demo/properties/{propertyId}'],
        ['get', '/api/v1/s/demo/departments/{departmentId}'],
        ['post', '/api/v1/s/demo/properties/{propertyId}/notes'],
      ];
      for (const unit of ['organizations', 'divisions', 'properties', 'departments', 'hubs']) {
        expected.push(
          ['get', `/api/v1/${unit}`],
          ['post', `/api/v1/${unit}`],
          ['get', `/api/v1/${unit}/{id}`],
          ['patch', `/api/v1/${unit}/{id}`],
          ['delete', `/api/v1/${unit}/{id}`],
        );
      }
      const documented = Object.entries(doc.paths).flatMap(([path, item]) =>
        Object.keys(item).map((method) => `${method} ${path}`),
      );
      expect(documented.sort()).toEqual(expected.map(([m, p]) => `${m} ${p}`).sort());

      for (const [method, path] of expected) {
        const operation = (
          doc.paths[path] as Record<string, { summary?: string; responses: object }>
        )[method];
        expect(operation?.summary, `${method} ${path} summary`).toBeTruthy();
        // Success plus at least one documented error (liveness cannot fail by design).
        const minResponses = path === '/api/health' ? 1 : 2;
        expect(Object.keys(operation?.responses ?? {}).length).toBeGreaterThanOrEqual(minResponses);
      }

      const schemas = doc.components?.schemas ?? {};
      expect(Object.keys(schemas)).toEqual(
        expect.arrayContaining(['CreatePropertyDto', 'PropertyDto', 'OrgTreeDto', 'ApiErrorDto']),
      );
      const create = schemas.CreatePropertyDto as { required?: string[] };
      expect(create.required).toEqual(expect.arrayContaining(['divisionId', 'code', 'name']));
      expect(String(HttpStatus.CONFLICT) in doc.paths['/api/v1/properties']!.post!.responses).toBe(
        true,
      );
    });
  });
});
