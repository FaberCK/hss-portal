import { type NextRequest, NextResponse } from 'next/server';
import { contentSecurityPolicy, NONCE_HEADER } from '@/lib/csp';
import { loginPath } from '@/lib/return-to';

/** Pages reachable without a session (plan.md section 11, "Public"). */
const PUBLIC_PATHS = [
  '/login',
  '/forgot-password',
  '/reset-password',
  '/accept-invitation',
  '/confirm-email',
];

/**
 * Cookies that show a session may exist: the access token (15 minutes) or the API's
 * `has_session` marker, which lives as long as the refresh token. The refresh cookie
 * itself is scoped to `/api/v1/auth` and never reaches page requests.
 */
const SESSION_COOKIES = ['access_token', 'has_session'];

/**
 * Runs before every page request:
 *  - sets the Content Security Policy with a fresh nonce (`src/lib/csp.ts`), on the
 *    request (Next.js and the root layout read it from there) and on the response;
 *  - optimistically redirects signed-out visitors to the login page, keeping the
 *    requested page as `returnTo` (plan.md section 11). This only reads cookie presence;
 *    it is a UX shortcut, not authorization: the API checks every request, and a stale
 *    marker just means the client's refresh fails and sends the user to the login page.
 * @param request Incoming page request.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
  if (!isPublic && !SESSION_COOKIES.some((name) => request.cookies.has(name))) {
    return NextResponse.redirect(new URL(loginPath(`${pathname}${search}`), request.url));
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const policy = contentSecurityPolicy(nonce, process.env.NODE_ENV === 'development');
  const headers = new Headers(request.headers);
  headers.set(NONCE_HEADER, nonce);
  headers.set('content-security-policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  return response;
}

/** Pages only: skip the API (served by Caddy anyway), Next internals, health and files. */
export const config = {
  matcher: ['/((?!api/|_next/|healthz|favicon.ico|.*[.][a-zA-Z0-9]+$).*)'],
};
