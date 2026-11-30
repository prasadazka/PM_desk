import { expect, test } from '@playwright/test';

import { adminToken, seedReadyUser, signIn } from './helpers';

test.describe('Your account', () => {
  test('anyone signed in can change their own password', async ({ page, request }) => {
    const token = await adminToken(request);
    const person = await seedReadyUser(request, token, {
      name: 'Self Service',
      role: 'MEMBER',
    });

    await signIn(page, person.email, person.password);
    await expect(page.getByRole('heading', { name: /^Hello,/ })).toBeVisible();

    // Reachable from the nav, not only from the forced-change screen.
    await page.goto('/account');
    await expect(page.getByRole('heading', { name: 'Your account', level: 1 })).toBeVisible();
    await expect(page.getByText(person.email)).toBeVisible();

    const next = 'Rotated@Desk2026';
    await page.getByLabel('Current password').fill(person.password);
    await page.getByLabel('New password', { exact: true }).fill(next);
    await page.getByLabel('Repeat new password').fill(next);
    await page.getByRole('button', { name: 'Change password' }).click();

    await expect(page.getByText(/Password changed/)).toBeVisible();

    // The old one is dead, the new one works.
    const old = await request.post('/api/v1/auth/login', {
      data: { email: person.email, password: person.password },
    });
    expect(old.status()).toBe(401);

    const fresh = await request.post('/api/v1/auth/login', {
      data: { email: person.email, password: next },
    });
    expect(fresh.status()).toBe(200);
  });

  test('it refuses a wrong current password and a mismatch', async ({ page, request }) => {
    const token = await adminToken(request);
    const person = await seedReadyUser(request, token, {
      name: 'Self Service Guards',
      role: 'MEMBER',
    });

    await signIn(page, person.email, person.password);
    // Wait for the session to settle, or /account bounces straight back to login.
    await expect(page.getByRole('heading', { name: /^Hello,/ })).toBeVisible();
    await page.goto('/account');

    const submit = page.getByRole('button', { name: 'Change password' });
    await expect(submit).toBeDisabled();

    await page.getByLabel('Current password').fill('not-my-password');
    await page.getByLabel('New password', { exact: true }).fill('Whatever@2026');
    await page.getByLabel('Repeat new password').fill('Mismatched@2026');
    await expect(page.getByText('These do not match.')).toBeVisible();
    await expect(submit).toBeDisabled();

    await page.getByLabel('Repeat new password').fill('Whatever@2026');
    await submit.click();
    await expect(page.getByRole('alert')).toContainText('current password is incorrect');
  });
});
