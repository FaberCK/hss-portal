/**
 * Liveness probe for Docker healthchecks. Lives outside `/api` because Caddy routes
 * `/api/*` to the API service.
 */
export const dynamic = 'force-dynamic';

/** Returns 200 as long as the Next.js server can handle requests. */
export function GET(): Response {
  return Response.json({ status: 'ok' });
}
