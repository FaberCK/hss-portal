import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildOpenApiDocument } from '../src/swagger.js';
import { createTestApp, type TestApp } from './support/app.js';

/**
 * The web app's API client is generated from this document (plan.md section 4: no
 * hand-maintained API types). The document is committed at
 * `apps/web/src/lib/api/openapi.json`; this test fails when an API change was not
 * exported. `make openapi` (UPDATE_OPENAPI=1) rewrites the file and regenerates the
 * client types.
 */
const TARGET = path.resolve(import.meta.dirname, '../../web/src/lib/api/openapi.json');

describe('OpenAPI document for the web client (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.app.close();
  });

  it('matches the committed copy', () => {
    const current = `${JSON.stringify(buildOpenApiDocument(t.app), null, 2)}\n`;
    if (process.env.UPDATE_OPENAPI === '1') {
      writeFileSync(TARGET, current);
      return;
    }
    const committed = readFileSync(TARGET, 'utf8');
    expect(committed, 'API changed: run `make openapi`').toBe(current);
  });
});
