import { defineConfig, devices } from '@playwright/test';

/**
 * Browser acceptance tests of the portal shell (plan.md Phase 5). They drive the running
 * dev stack through Caddy (`make up`, then `make test-ui`), create their own users in the
 * dev database and read e-mails from Mailpit. See `e2e/README.md`.
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/support/global-setup.ts',
  globalTeardown: './e2e/support/global-teardown.ts',
  // The Next dev server compiles routes on first use, so the first visits are slow.
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:8080',
    locale: 'en-US',
    timezoneId: 'Europe/Warsaw',
    navigationTimeout: 60_000,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
