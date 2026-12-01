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
    baseURL: 'http://localhost:5173',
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

  webServer: {
    // Starts both apps if they are not already up. The readiness probe watches
    // the web port; the API comes up alongside it from the same script.
    command: 'pnpm dev',
    cwd: '../..',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
