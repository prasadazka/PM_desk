import { defineConfig, devices } from '@playwright/test';

/**
 * Drives the real app in a real browser against the dev servers.
 *
 * Selectors here are roles, labels and accessible names wherever possible, so
 * the suite doubles as an accessibility check — if Playwright cannot find a
 * control by its name, a screen reader could not announce it either.
 */
export default defineConfig({
  testDir: './e2e',
  // These specs share one SQLite database, so they run one at a time.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list']],
  timeout: 30_000,
  expect: { timeout: 7_000 },

  use: {
    // The test stack's own port, not the development one on 5173.
    baseURL: 'http://localhost:5273',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // The one-time password panel offers a copy button; without this the
    // Clipboard API is refused and only the fallback path is ever exercised.
    permissions: ['clipboard-read', 'clipboard-write'],
  },

  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 5'], viewport: { width: 390, height: 844 } }, testMatch: /responsive\.spec\.ts/ },
    // The narrowest phone still in use. A card that refuses to shrink shows
    // up here and nowhere else.
    { name: 'small-phone', use: { ...devices['Pixel 5'], viewport: { width: 320, height: 568 } }, testMatch: /responsive\.spec\.ts/ },
  ],

  /**
   * Its own stack, on its own ports, against its own database.
   *
   * The suite used to run against the development server, which meant every
   * run wrote logins, projects and notices into the data someone was actually
   * looking at, and used up project codes. Nothing here touches that.
   */
  webServer: [
    {
      command: 'node scripts/test-api.mjs',
      cwd: '../api',
      url: 'http://localhost:3100/api/v1/docs',
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'pipe',
    },
    {
      command: 'pnpm exec vite',
      cwd: '.',
      url: 'http://localhost:5273',
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        PMDESK_WEB_PORT: '5273',
        PMDESK_API_TARGET: 'http://localhost:3100',
      },
    },
  ],
});
