import fastifyCookie from '@fastify/cookie';
import { VersioningType } from '@nestjs/common';
import { type NestFastifyApplication } from '@nestjs/platform-fastify';

/**
 * Applies the HTTP conventions shared by `main.ts` and the e2e tests, so tests
 * exercise exactly the same URLs as production:
 *  - every route lives under `/api` (Caddy forwards `/api/*` to this service);
 *  - routes are URI-versioned, defaulting to `/api/v1/...`; probes opt out with
 *    `VERSION_NEUTRAL`.
 *  - cookies are parsed (authentication uses HttpOnly cookies, plan.md section 8);
 *  - JSON bodies are parsed here; create the app with `bodyParser: false` so Nest does
 *    not register a second JSON parser.
 * @param app The Nest application before `init()`/`listen()`.
 */
export async function configureApp(app: NestFastifyApplication): Promise<void> {
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  await app.register(fastifyCookie);

  // Body-less POSTs (refresh, logout, disable) are often sent with a JSON content type by
  // HTTP clients; Fastify's default parser rejects an empty JSON body. Treat it as "no
  // body" and delegate everything else to Fastify's default parser, which keeps its
  // protection against prototype poisoning (`__proto__` / `constructor` keys).
  const fastify = app.getHttpAdapter().getInstance();
  const defaultJsonParser = fastify.getDefaultJsonParser('error', 'error');
  fastify.removeContentTypeParser('application/json');
  fastify.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (request, body: string, done) => {
      if (body.trim() === '') {
        done(null, undefined);
        return;
      }
      // Callback style (done), so the parser's return value carries nothing to await.
      void defaultJsonParser(request, body, done);
    },
  );
}
