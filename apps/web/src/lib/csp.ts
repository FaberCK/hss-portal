/** Request header that carries the per-request CSP nonce to server components. */
export const NONCE_HEADER = 'x-nonce';

/**
 * Content Security Policy of HTML pages (plan.md Phase 7).
 *
 * Scripts run only with the per-request nonce (`'strict-dynamic'` lets those scripts load
 * the app's chunks), so injected markup cannot execute script. Next.js reads the nonce
 * from this header on the request and puts it on its own scripts; `next-themes` gets it
 * through the root layout. Styles allow `'unsafe-inline'` because UI primitives set
 * `style` attributes (positioning of dialogs and menus); styles cannot run code.
 * Everything else is same-origin: the API lives under `/api` on the same host.
 *
 * Development adds `'unsafe-eval'` (webpack's eval source maps and Fast Refresh) and
 * drops `upgrade-insecure-requests` (the dev stack is plain HTTP).
 * @param nonce Fresh random value for this response.
 * @param dev Whether the dev server is running.
 */
export function contentSecurityPolicy(nonce: string, dev: boolean): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ];
  return directives.join('; ');
}
