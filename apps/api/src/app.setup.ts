import { VersioningType } from '@nestjs/common';
import { type NestFastifyApplication } from '@nestjs/platform-fastify';

/**
 * Applies the HTTP conventions shared by `main.ts` and the e2e tests, so tests
 * exercise exactly the same URLs as production:
 *  - every route lives under `/api` (Caddy forwards `/api/*` to this service);
 *  - routes are URI-versioned, defaulting to `/api/v1/...`; probes opt out with
 *    `VERSION_NEUTRAL`.
 * @param app The Nest application before `init()`/`listen()`.
 */
export function configureApp(app: NestFastifyApplication): void {
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
}
