// k6 load test of the sign-in path (plan.md Phase 7): login -> GET /me -> logout, at a
// rising arrival rate. How to run it, and what the numbers mean: docs/load-testing.md.
//
// Environment: BASE_URL (portal origin), LOGIN and PASSWORD (a dedicated test account
// without a pending password change), INSECURE=1 to accept Caddy's internal CA,
// PEAK_RATE (sign-ins per second at the plateau, default 20).
/* global __ENV -- provided by the k6 runtime */
import { check } from 'k6';
import http from 'k6/http';

const BASE = __ENV.BASE_URL || 'https://localhost';
const PEAK = Number(__ENV.PEAK_RATE || 20);
// Mutating requests need this header (CsrfGuard); JSON bodies need the content type.
const HEADERS = { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' };

export const options = {
  insecureSkipTLSVerify: __ENV.INSECURE === '1',
  scenarios: {
    signIn: {
      executor: 'ramping-arrival-rate',
      startRate: 1,
      timeUnit: '1s',
      preAllocatedVUs: 20,
      maxVUs: 200,
      stages: [
        { target: Math.ceil(PEAK / 4), duration: '30s' },
        { target: PEAK, duration: '30s' },
        { target: PEAK, duration: '1m' },
        { target: 0, duration: '10s' },
      ],
    },
  },
  // Budgets for a 2 vCPU VPS. Login is slow on purpose (Argon2id password hashing).
  thresholds: {
    checks: ['rate>0.99'],
    'http_req_failed{name:login}': ['rate<0.01'],
    'http_req_duration{name:login}': ['p(95)<1500'],
    'http_req_duration{name:me}': ['p(95)<300'],
  },
};

/** Fails fast without credentials instead of measuring 400 responses. */
export function setup() {
  if (!__ENV.LOGIN || !__ENV.PASSWORD) throw new Error('Set LOGIN and PASSWORD.');
}

/** One visitor: sign in, load the profile, sign out (keeps the sessions table small). */
export default function signInAndOut() {
  const login = http.post(
    `${BASE}/api/v1/auth/login`,
    JSON.stringify({ login: __ENV.LOGIN, password: __ENV.PASSWORD }),
    { headers: HEADERS, tags: { name: 'login' } },
  );
  check(login, { 'login 200': (r) => r.status === 200 });
  if (login.status !== 200) return;

  // The VU's cookie jar now holds the access and refresh cookies.
  const me = http.get(`${BASE}/api/v1/me`, { tags: { name: 'me' } });
  check(me, { 'me 200': (r) => r.status === 200 });

  const logout = http.post(`${BASE}/api/v1/auth/logout`, null, {
    headers: HEADERS,
    tags: { name: 'logout' },
  });
  check(logout, { 'logout 204': (r) => r.status === 204 });
}
