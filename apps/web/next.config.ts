import path from 'node:path';
import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

// Scripts always run with the app directory as cwd (pnpm --filter / Docker WORKDIR),
// so the monorepo root is two levels up. Needed for file tracing of workspace packages.
const monorepoRoot = path.resolve(process.cwd(), '../..');

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

// Bundler: webpack (`--webpack` in package.json scripts), not Turbopack. In Docker Desktop
// on Windows/macOS, bind-mount file events never reach the container; webpack's polling
// (WATCHPACK_POLLING) reloads reliably, Turbopack's polling did not re-render server
// components. Production builds use the same bundler for dev/prod parity. See the
// decision log in plan.md.
const nextConfig: NextConfig = {
  // Self-contained server bundle for a small production image (plan.md section 12.2).
  output: 'standalone',
  outputFileTracingRoot: monorepoRoot,
  poweredByHeader: false,
  reactStrictMode: true,
  // Dev server only: the Playwright container reaches the stack as http://caddy (compose
  // service name), and Next blocks its dev assets for hosts other than localhost.
  allowedDevOrigins: ['caddy'],
  // Dev server only: keep compiled pages instead of disposing them after 60 s idle. Each
  // recompile pushes a Fast Refresh rebuild to every open tab, which aborted navigations
  // and delayed hydration in the Playwright suite once the admin pages were added.
  onDemandEntries: { maxInactiveAge: 60 * 60 * 1000, pagesBufferLength: 100 },
};

export default withNextIntl(nextConfig);
