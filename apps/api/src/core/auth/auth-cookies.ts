import { type CookieSerializeOptions } from '@fastify/cookie';
import { type FastifyReply, type FastifyRequest } from 'fastify';
import { type AppConfig } from '../../config/env.js';

/** Cookie holding the JWT access token. */
export const ACCESS_COOKIE = 'access_token';

/** Cookie holding the opaque refresh token. */
export const REFRESH_COOKIE = 'refresh_token';

/**
 * The refresh cookie is only sent to the auth endpoints (refresh, logout), never with
 * ordinary API calls, which keeps the long-lived credential out of most requests and
 * logs (plan.md section 8).
 */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

/**
 * Non-secret marker (`1`) that a refresh token exists, with the refresh token's lifetime
 * and path `/`. The web app's request proxy sees neither the refresh cookie (path) nor,
 * after 15 minutes, the access cookie; this marker lets it tell "session may be
 * refreshed" from "signed out" without exposing a credential. It grants nothing: the API
 * never reads it.
 */
export const SESSION_HINT_COOKIE = 'has_session';

/** Attributes shared by both cookies. */
function baseOptions(config: AppConfig): CookieSerializeOptions {
  return {
    // Not readable by JavaScript: an XSS bug cannot steal the session.
    httpOnly: true,
    secure: config.auth.secureCookies,
    // Lax: sent on top-level navigation to the portal, not on cross-site subrequests.
    sameSite: 'lax',
    domain: config.auth.cookieDomain,
  };
}

/**
 * Sets both auth cookies and the session marker after a sign-in or refresh.
 * @param reply Fastify reply.
 * @param config App configuration.
 * @param tokens The new access and refresh tokens.
 */
export function setAuthCookies(
  reply: FastifyReply,
  config: AppConfig,
  tokens: { accessToken: string; refreshToken: string; refreshExpiresAt: Date },
): void {
  reply.setCookie(ACCESS_COOKIE, tokens.accessToken, {
    ...baseOptions(config),
    path: '/',
    maxAge: config.auth.accessTtlSeconds,
  });
  reply.setCookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...baseOptions(config),
    path: REFRESH_COOKIE_PATH,
    expires: tokens.refreshExpiresAt,
  });
  reply.setCookie(SESSION_HINT_COOKIE, '1', {
    ...baseOptions(config),
    path: '/',
    expires: tokens.refreshExpiresAt,
  });
}

/**
 * Removes the auth cookies and the session marker (sign-out, failed refresh).
 * @param reply Fastify reply.
 * @param config App configuration.
 */
export function clearAuthCookies(reply: FastifyReply, config: AppConfig): void {
  reply.clearCookie(ACCESS_COOKIE, { ...baseOptions(config), path: '/' });
  reply.clearCookie(REFRESH_COOKIE, { ...baseOptions(config), path: REFRESH_COOKIE_PATH });
  reply.clearCookie(SESSION_HINT_COOKIE, { ...baseOptions(config), path: '/' });
}

/**
 * Reads a cookie set by this API, or undefined.
 * @param request Fastify request (cookies parsed by `@fastify/cookie`).
 * @param name Cookie name.
 */
export function readCookie(request: FastifyRequest, name: string): string | undefined {
  const value = request.cookies[name];
  return value && value.length > 0 ? value : undefined;
}
