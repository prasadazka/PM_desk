import { expect, type APIRequestContext, type Page } from '@playwright/test';

/**
 * The seeded admin, used to arrange fixtures.
 *
 * The password comes from the environment and is deliberately not written
 * down here: this file is committed, and a working credential in a repository
 * is a credential in everyone's clone and in every fork.
 *
 *   PMDESK_ADMIN_PASSWORD=... pnpm test:e2e
 */
const password = process.env.PMDESK_ADMIN_PASSWORD;
if (!password) {
  throw new Error(
    'Set PMDESK_ADMIN_PASSWORD to the seeded admin password before running the end-to-end suite.',
  );
}

export const ADMIN = {
  email: process.env.PMDESK_ADMIN_EMAIL ?? 'admin@azkashine.com',
  password,
};

/** Unique per run, so repeated runs never collide on the email unique index. */
export function uniqueEmail(prefix: string): string {
  return `${prefix}.${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}@azkashine.com`;
}

export async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  // The app bounces an already-signed-in visitor away from /login, so wait for
  // the form rather than assuming it is there the instant the page loads.
  await page.getByLabel('Work email').waitFor({ state: 'visible' });
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export async function signInAsAdmin(page: Page): Promise<void> {
  await signIn(page, ADMIN.email, ADMIN.password);
  await expect(page.getByRole('heading', { name: /^Hello,/ })).toBeVisible();
}

/**
 * The nav surface for the current viewport: the sidebar on desktop, the bottom
 * tab bar on a phone.
 *
 * Worth scoping to, because `getByRole` matches accessible names by substring —
 * an unscoped `name: 'People'` also catches the dashboard's "People and logins"
 * link.
 */
export function navSurface(page: Page) {
  const wide = (page.viewportSize()?.width ?? 0) >= 1024;
  return page.getByTestId(wide ? 'sidebar' : 'tabbar');
}

export async function navTo(page: Page, label: string): Promise<void> {
  await navSurface(page).getByRole('link', { name: label, exact: true }).click();
}

// --- API helpers, for arranging fixtures without clicking through the UI ----

/**
 * Cached for the life of the worker. Fixture setup should not burn a sign-in
 * per test — the API throttles sign-ins on purpose, and reusing the token keeps
 * the suite honest about that limit instead of needing it lifted further.
 */
let cachedAdminToken: string | null = null;

export async function adminToken(request: APIRequestContext): Promise<string> {
  if (cachedAdminToken) return cachedAdminToken;

  const response = await request.post('/api/v1/auth/login', {
    data: { email: ADMIN.email, password: ADMIN.password },
  });
  expect(response.status(), 'admin sign-in for fixtures').toBe(200);

  cachedAdminToken = (await response.json()).accessToken as string;
  return cachedAdminToken;
}

export interface SeededUser {
  id: string;
  email: string;
  name: string;
  temporaryPassword: string;
}

export async function seedUser(
  request: APIRequestContext,
  token: string,
  options: { name: string; role: 'ADMIN' | 'MANAGER' | 'MEMBER' | 'FINANCE'; email?: string },
): Promise<SeededUser> {
  const email = options.email ?? uniqueEmail(options.role.toLowerCase());
  const response = await request.post('/api/v1/users', {
    headers: { Authorization: `Bearer ${token}` },
    data: { name: options.name, email, role: options.role },
  });
  expect(response.status(), `seeding ${options.role}`).toBe(201);

  const body = await response.json();
  return {
    id: body.user.id,
    email,
    name: options.name,
    temporaryPassword: body.temporaryPassword,
  };
}

/**
 * Drives an account into a lockout by failing sign-in the configured number of
 * times (MAX_FAILED_LOGINS, 5 by default).
 */
export async function lockOut(
  request: APIRequestContext,
  email: string,
  attempts = 5,
): Promise<void> {
  for (let i = 0; i < attempts; i += 1) {
    await request.post('/api/v1/auth/login', {
      data: { email, password: `definitely-wrong-${i}` },
    });
  }
}

/** Creates a user and gets past the forced password change, via the API. */
export async function seedReadyUser(
  request: APIRequestContext,
  token: string,
  options: { name: string; role: 'ADMIN' | 'MANAGER' | 'MEMBER' | 'FINANCE' },
): Promise<SeededUser & { password: string }> {
  const user = await seedUser(request, token, options);
  const password = 'Ready@Desk2026';

  const login = await request.post('/api/v1/auth/login', {
    data: { email: user.email, password: user.temporaryPassword },
  });
  expect(login.status()).toBe(200);

  const change = await request.post('/api/v1/auth/password', {
    headers: { Authorization: `Bearer ${(await login.json()).accessToken}` },
    data: { currentPassword: user.temporaryPassword, newPassword: password },
  });
  expect(change.status()).toBe(200);

  return { ...user, password };
}

/**
 * Signs out from wherever the current layout offers it.
 *
 * On desktop that is the sidebar; on a phone it is the Account page, because
 * the header button was removed — it sat beside the bell at the same size,
 * so a thumb could end the session by accident. Either way it now asks
 * first, so this confirms.
 */
export async function signOut(page: Page): Promise<void> {
  const sidebar = page.getByTestId('sidebar');
  if (await sidebar.isVisible().catch(() => false)) {
    await sidebar.getByRole('button', { name: 'Sign out' }).click();
  } else {
    await page.goto('/account');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  }

  await page.waitForURL(/\/login$/);
}
