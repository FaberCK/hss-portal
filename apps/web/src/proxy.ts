import { type NextRequest, NextResponse } from 'next/server';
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
 * Optimistic redirect of signed-out visitors to the login page, keeping the requested
 * page as `returnTo` (plan.md section 11). This only reads cookie presence; it is a UX
 * shortcut, not authorization: the API checks every request, and a stale marker just
 * means the client's refresh fails and sends the user to the login page itself.
 * @param request Incoming page request.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return NextResponse.next();
  }
  if (SESSION_COOKIES.some((name) => request.cookies.has(name))) return NextResponse.next();
  return NextResponse.redirect(new URL(loginPath(`${pathname}${search}`), request.url));
}

/** Pages only: skip the API (served by Caddy anyway), Next internals, health and files. */
export const config = {
  matcher: ['/((?!api/|_next/|healthz|favicon.ico|.*[.][a-zA-Z0-9]+$).*)'],
};
