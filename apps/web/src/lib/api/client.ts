import { type ErrorCode } from '@portal/shared';
import createClient from 'openapi-fetch';
import { loginPath } from '@/lib/return-to';
import { type paths } from './schema';

/** Error body of every API failure (plan.md section 10). */
interface ApiErrorBody {
  code: string;
  message: string;
  details?: Record<string, unknown> | null;
}

/**
 * A failed API call. `code` is the stable error code the UI translates
 * (`errors.codes.<CODE>`); `message` is developer-facing English and never shown.
 */
export class ApiError extends Error {
  /** Stable error code, e.g. `AUTH_INVALID_CREDENTIALS`. */
  readonly code: ErrorCode | 'NETWORK_ERROR';
  /** HTTP status (0 when the request never reached the API). */
  readonly status: number;
  /** Extra information for some codes (e.g. `reasons` of a weak password). */
  readonly details: Record<string, unknown>;

  /**
   * Wraps a failed response.
   * @param status HTTP status, 0 for network failures.
   * @param body Parsed error body, if any.
   */
  constructor(status: number, body: Partial<ApiErrorBody> | undefined) {
    super(body?.message ?? `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = (body?.code as ErrorCode | 'NETWORK_ERROR' | undefined) ?? 'INTERNAL_ERROR';
    this.details = body?.details ?? {};
  }
}

/** Auth endpoints answer 401 for bad credentials; they never trigger a refresh. */
const AUTH_PREFIX = '/api/v1/auth/';

let refreshing: Promise<boolean> | undefined;

/**
 * Exchanges the refresh cookie for new tokens. Concurrent callers share one request,
 * because the API rotates refresh tokens and treats reuse of an old one as theft.
 */
export function refreshSession(): Promise<boolean> {
  refreshing ??= fetch(`${AUTH_PREFIX}refresh`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = undefined;
    });
  return refreshing;
}

/** Sends the browser to the login page, keeping the current page as `returnTo`. */
function redirectToLogin(): void {
  if (typeof window === 'undefined') return;
  const here = `${window.location.pathname}${window.location.search}`;
  window.location.assign(loginPath(here, 'expired'));
}

/**
 * `fetch` with silent session renewal (plan.md Phase 5): a 401 from a non-auth endpoint
 * means the short-lived access token expired (or its cookie did), so the refresh token
 * is exchanged once and the request repeated. If the refresh fails the session is over
 * and the user goes to the login page.
 * @param input Request built by openapi-fetch.
 */
async function fetchWithRefresh(input: Request): Promise<Response> {
  const retry = input.clone();
  const response = await fetch(input);
  if (response.status !== 401 || new URL(input.url).pathname.startsWith(AUTH_PREFIX)) {
    return response;
  }
  if (await refreshSession()) return fetch(retry);
  redirectToLogin();
  return response;
}

/**
 * Typed client of the portal API, generated from its OpenAPI document
 * (`src/lib/api/schema.d.ts`, `make openapi`). Same origin as the web app (Caddy routes
 * `/api`), so the httpOnly auth cookies travel automatically; every request carries the
 * `X-Requested-With` header the API requires against CSRF.
 */
export const api = createClient<paths>({
  baseUrl: typeof window === 'undefined' ? 'http://localhost' : window.location.origin,
  credentials: 'same-origin',
  headers: { 'X-Requested-With': 'XMLHttpRequest' },
  fetch: fetchWithRefresh,
});

/** Result shape of an openapi-fetch call. */
interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/**
 * Returns the data of a call or throws an {@link ApiError}, so TanStack Query and form
 * handlers can treat failures uniformly.
 * @param call A pending openapi-fetch call.
 */
export async function unwrap<T>(call: Promise<FetchResult<T>>): Promise<T> {
  let result: FetchResult<T>;
  try {
    result = await call;
  } catch {
    throw new ApiError(0, { code: 'NETWORK_ERROR' });
  }
  if (result.error !== undefined || !result.response.ok) {
    throw new ApiError(result.response.status, result.error as Partial<ApiErrorBody>);
  }
  return result.data as T;
}
