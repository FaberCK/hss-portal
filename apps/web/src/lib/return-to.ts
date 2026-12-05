/** Where users land after signing in when no (valid) `returnTo` was given. */
export const HOME_PATH = '/';

/**
 * Accepts only same-site paths as a post-login destination, so a crafted link such as
 * `/login?returnTo=https://evil.example` cannot turn the login page into an open
 * redirect. Protocol-relative (`//host`) and backslash tricks are rejected too.
 * @param value Raw `returnTo` value from the query string.
 */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return HOME_PATH;
  }
  if (value === '/login' || value.startsWith('/login?')) return HOME_PATH;
  return value;
}

/** Why the user was sent to the login page (shown as a notice). */
export type LoginReason =
  'expired' | 'signedOut' | 'passwordReset' | 'invitationAccepted' | 'emailChanged';

/**
 * Builds the login URL that returns to `returnTo` afterwards.
 * @param returnTo Path to come back to.
 * @param reason Optional notice to show on the login page.
 */
export function loginPath(returnTo?: string, reason?: LoginReason): string {
  const params = new URLSearchParams();
  const target = safeReturnTo(returnTo);
  if (target !== HOME_PATH) params.set('returnTo', target);
  if (reason) params.set('reason', reason);
  const query = params.toString();
  return query ? `/login?${query}` : '/login';
}
