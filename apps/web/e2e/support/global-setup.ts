/**
 * Every page of the app, with sample values for dynamic segments. Portal pages render
 * their shell on the server without calling the API, so a session marker cookie is
 * enough to get past the proxy redirect.
 */
const ROUTES = [
  '/login',
  '/forgot-password',
  '/reset-password',
  '/accept-invitation',
  '/confirm-email',
  '/',
  '/profile',
  '/change-password',
  '/s/demo',
  '/admin/structure',
  '/admin/departments',
  '/admin/hubs',
  '/admin/users',
  '/admin/users/new',
  '/admin/users/00000000-0000-4000-8000-000000000000',
  '/admin/subsystems',
  '/admin/audit',
];

/**
 * Warms the dev server: Next compiles a page on its first request and pushes a Fast
 * Refresh rebuild to every open tab, which aborted navigations and delayed hydration in
 * tests running in parallel. Compiling everything up front (pages are kept compiled, see
 * `onDemandEntries` in next.config.ts) keeps the suite stable.
 */
export default async function globalSetup(): Promise<void> {
  const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:8080';
  // Sequentially: parallel first compiles only slow each other down.
  for (const route of ROUTES) {
    const res = await fetch(new URL(route, baseURL), {
      headers: { cookie: 'has_session=1' },
      redirect: 'manual',
    });
    // Read the body so the request completes before the next compile starts.
    await res.arrayBuffer();
  }
}
