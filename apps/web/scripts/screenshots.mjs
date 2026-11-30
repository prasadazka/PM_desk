/** Captures the real UI at both breakpoints so it can be inspected visually. */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const OUT = process.argv[2];
const BASE = 'http://localhost:5173';
const ADMIN = {
  email: process.env.PMDESK_ADMIN_EMAIL ?? 'admin@azkashine.com',
  password: process.env.PMDESK_ADMIN_PASSWORD,
};
if (!ADMIN.password) {
  console.error('Set PMDESK_ADMIN_PASSWORD before running this script.');
  process.exit(1);
}

mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();

async function shoot(name, width, height, steps) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await steps(page);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`captured ${name} (${width}x${height})`);
  await context.close();
}

async function signIn(page) {
  await page.goto(`${BASE}/login`);
  await page.getByLabel('Work email').fill(ADMIN.email);
  await page.getByLabel('Password', { exact: true }).fill(ADMIN.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: /^Hello,/ }).waitFor();
}

// --- login, both sizes, with the password revealed on one -------------------
await shoot('01-login-desktop', 1280, 900, async (page) => {
  await page.goto(`${BASE}/login`);
  await page.getByLabel('Password', { exact: true }).fill(ADMIN.password);
});

await shoot('02-login-mobile', 390, 844, async (page) => {
  await page.goto(`${BASE}/login`);
  await page.getByLabel('Password', { exact: true }).fill(ADMIN.password);
  await page.getByRole('button', { name: 'Show password' }).click();
});

await shoot('03-login-error-mobile', 390, 844, async (page) => {
  await page.goto(`${BASE}/login`);
  await page.getByLabel('Work email').fill(ADMIN.email);
  await page.getByLabel('Password', { exact: true }).fill('wrong-on-purpose');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('alert').waitFor();
});

// --- dashboard --------------------------------------------------------------
await shoot('04-dashboard-desktop', 1280, 900, signIn);
await shoot('05-dashboard-mobile', 390, 844, signIn);

// --- people -----------------------------------------------------------------
await shoot('06-people-desktop', 1280, 900, async (page) => {
  await signIn(page);
  await page.goto(`${BASE}/people`);
  await page.getByRole('heading', { name: 'People', level: 1 }).waitFor();
  await page.locator('article').first().waitFor();
});

await shoot('07-people-mobile', 390, 844, async (page) => {
  await signIn(page);
  await page.goto(`${BASE}/people`);
  await page.locator('article').first().waitFor();
});

// --- the create sheet, which is the main mobile-first claim ----------------
await shoot('08-create-sheet-mobile', 390, 844, async (page) => {
  await signIn(page);
  await page.goto(`${BASE}/people`);
  await page.getByRole('button', { name: 'Create a login' }).click();
  await page.getByRole('dialog', { name: 'Create a login' }).waitFor();
  await page.getByLabel('Full name').fill('Priya Nair');
  await page.getByLabel('Work email', { exact: true }).fill('priya.nair@azkashine.com');
  await page.getByLabel('Designation').fill('Frontend developer');
});

await shoot('09-create-sheet-desktop', 1280, 900, async (page) => {
  await signIn(page);
  await page.goto(`${BASE}/people`);
  await page.getByRole('button', { name: 'New login' }).click();
  await page.getByRole('dialog', { name: 'Create a login' }).waitFor();
});

// --- teams ------------------------------------------------------------------
await shoot('10-teams-desktop', 1280, 900, async (page) => {
  await signIn(page);
  await page.goto(`${BASE}/teams`);
  await page.locator('article').first().waitFor();
});

await shoot('11-teams-mobile', 390, 844, async (page) => {
  await signIn(page);
  await page.goto(`${BASE}/teams`);
  await page.locator('article').first().waitFor();
});

await browser.close();
console.log('done');
