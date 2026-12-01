import { expect, test } from '@playwright/test';

import {
  ADMIN,
  adminToken,
  seedReadyUser,
  seedUser,
  signIn,
  signInAsAdmin,
} from './helpers';

test.describe('Sign-in', () => {
  test('an anonymous visitor is sent to the login page', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  });

  test('a protected route cannot be reached by typing its address', async ({ page }) => {
    await page.goto('/people');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('there is no way to self-register', async ({ page }) => {
    await page.goto('/login');

    await expect(
      page.getByText(/Accounts are created by an admin or your project manager/),
    ).toBeVisible();
    await expect(page.getByText(/no self-service\s+signup or reset/)).toBeVisible();

    // Nothing that offers a way in other than signing in.
    await expect(page.getByRole('link', { name: /sign ?up|register|forgot/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /sign ?up|register|forgot/i })).toHaveCount(0);
  });

  test('a wrong password is refused, and the field is cleared', async ({ page }) => {
    await signIn(page, ADMIN.email, 'wrong-password-entirely');

    await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.');
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('an unknown address gives the same message as a wrong password', async ({ page }) => {
    await signIn(page, 'nobody.at.all@azkashine.com', 'whatever-this-is');
    await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.');
  });

  test('the password toggle shows and hides the value', async ({ page }) => {
    await page.goto('/login');
    const field = page.getByLabel('Password', { exact: true });
    await field.fill(ADMIN.password);

    await expect(field).toHaveAttribute('type', 'password');

    const show = page.getByRole('button', { name: 'Show password' });
    await expect(show).toHaveAttribute('aria-pressed', 'false');
    await show.click();

    await expect(field).toHaveAttribute('type', 'text');
    await expect(field).toHaveValue(ADMIN.password);

    const hide = page.getByRole('button', { name: 'Hide password' });
    await expect(hide).toHaveAttribute('aria-pressed', 'true');
    await hide.click();

    await expect(field).toHaveAttribute('type', 'password');
  });

  test('the toggle does not submit the form', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Work email').fill(ADMIN.email);
    await page.getByLabel('Password', { exact: true }).fill(ADMIN.password);

    await page.getByRole('button', { name: 'Show password' }).click();

    // Still on login: the toggle is type="button", so it never submits.
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  });

  test('a correct password signs the admin in', async ({ page }) => {
    await signInAsAdmin(page);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText('Admin · the whole portfolio')).toBeVisible();
  });

  test('the session survives a page reload', async ({ page }) => {
    await signInAsAdmin(page);
    await page.reload();

    // Recovered from the httpOnly refresh cookie — no token in storage.
    await expect(page.getByRole('heading', { name: /^Hello,/ })).toBeVisible();

    const stored = await page.evaluate(() => ({
      local: JSON.stringify(window.localStorage),
      session: JSON.stringify(window.sessionStorage),
    }));
    expect(stored.local).not.toContain('eyJ');
    expect(stored.session).not.toContain('eyJ');
  });

  test('signing in returns you to the page you asked for', async ({ page }) => {
    await page.goto('/teams');
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel('Work email').fill(ADMIN.email);
    await page.getByLabel('Password', { exact: true }).fill(ADMIN.password);
    await page.getByRole('button', { name: 'Sign in' }).click();

    // Not the dashboard — the page that sent them to the login screen.
    await expect(page).toHaveURL(/\/teams$/);
    await expect(page.getByRole('heading', { name: 'Teams', level: 1 })).toBeVisible();
  });

  test('signing out does not hand the next person your last page', async ({
    page,
    request,
  }) => {
    const token = await adminToken(request);
    const person = await seedReadyUser(request, token, {
      name: 'Handover Check',
      role: 'MEMBER',
    });

    await signIn(page, person.email, person.password);
    await expect(page.getByRole('heading', { name: /^Hello,/ })).toBeVisible();

    await page.goto('/account');
    await expect(page.getByRole('heading', { name: 'Your account', level: 1 })).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    // Signing out used to leave "/account" filed as the intended page, so the
    // next person on this browser was dropped onto it.
    await page.getByLabel('Work email').fill(ADMIN.email);
    await page.getByLabel('Password', { exact: true }).fill(ADMIN.password);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText('Admin · the whole portfolio')).toBeVisible();
  });

  test('signing out ends the session and relocks the app', async ({ page }) => {
    await signInAsAdmin(page);
    await page.getByRole('button', { name: 'Sign out' }).click();

    await expect(page).toHaveURL(/\/login$/);

    await page.goto('/people');
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe('Forced password change', () => {
  test('a new account must set a password before it can do anything', async ({ page, request }) => {
    const token = await adminToken(request);
    const member = await seedUser(request, token, { name: 'Forced Change', role: 'MEMBER' });

    await signIn(page, member.email, member.temporaryPassword);
    await expect(page).toHaveURL(/\/set-password$/);
    await expect(page.getByRole('heading', { name: 'Set your password' })).toBeVisible();

    // Cannot route around it.
    await page.goto('/people');
    await expect(page).toHaveURL(/\/set-password$/);
    await page.goto('/');
    await expect(page).toHaveURL(/\/set-password$/);
  });

  test('it validates length and confirmation before allowing submit', async ({ page, request }) => {
    const token = await adminToken(request);
    const member = await seedUser(request, token, { name: 'Validation Check', role: 'MEMBER' });

    await signIn(page, member.email, member.temporaryPassword);
    await expect(page).toHaveURL(/\/set-password$/);

    const submit = page.getByRole('button', { name: 'Save and continue' });
    await expect(submit).toBeDisabled();

    await page.getByLabel('Temporary password').fill(member.temporaryPassword);
    await page.getByLabel('New password', { exact: true }).fill('short');
    await expect(page.getByText(`At least 10 characters.`)).toBeVisible();
    await expect(submit).toBeDisabled();

    await page.getByLabel('New password', { exact: true }).fill('LongEnough@2026');
    await page.getByLabel('Repeat new password').fill('Different@2026');
    await expect(page.getByText('These do not match.')).toBeVisible();
    await expect(submit).toBeDisabled();

    await page.getByLabel('Repeat new password').fill('LongEnough@2026');
    await expect(page.getByText('These do not match.')).toHaveCount(0);
    await expect(submit).toBeEnabled();
  });

  test('a wrong temporary password is rejected', async ({ page, request }) => {
    const token = await adminToken(request);
    const member = await seedUser(request, token, { name: 'Wrong Temp', role: 'MEMBER' });

    await signIn(page, member.email, member.temporaryPassword);
    await page.getByLabel('Temporary password').fill('not-the-temp-password');
    await page.getByLabel('New password', { exact: true }).fill('Something@2026');
    await page.getByLabel('Repeat new password').fill('Something@2026');
    await page.getByRole('button', { name: 'Save and continue' }).click();

    await expect(page.getByRole('alert')).toContainText('current password is incorrect');
    await expect(page).toHaveURL(/\/set-password$/);
  });

  test('setting a password opens the app', async ({ page, request }) => {
    const token = await adminToken(request);
    const member = await seedUser(request, token, { name: 'Happy Path', role: 'MEMBER' });

    await signIn(page, member.email, member.temporaryPassword);
    await page.getByLabel('Temporary password').fill(member.temporaryPassword);
    await page.getByLabel('New password', { exact: true }).fill('Chosen@Desk2026');
    await page.getByLabel('Repeat new password').fill('Chosen@Desk2026');
    await page.getByRole('button', { name: 'Save and continue' }).click();

    await expect(page.getByRole('heading', { name: /^Hello,/ })).toBeVisible();
    await expect(page).toHaveURL(/\/$/);

    // And the new password works on a fresh sign-in.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await signIn(page, member.email, 'Chosen@Desk2026');
    await expect(page.getByRole('heading', { name: /^Hello,/ })).toBeVisible();
  });
});
