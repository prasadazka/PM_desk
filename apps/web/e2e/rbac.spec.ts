import { expect, test } from '@playwright/test';

import { ADMIN, adminToken, navSurface, seedReadyUser, seedUser, signIn } from './helpers';

/**
 * The UI only decides what to render — the API is the real gate, and that is
 * covered by the API suite. What these check is that the UI does not dangle
 * controls a role cannot use.
 */
test.describe('What each role sees', () => {
  test('a team member gets a read-only view of people and teams', async ({ page, request }) => {
    const token = await adminToken(request);
    const member = await seedReadyUser(request, token, {
      name: 'RBAC Member',
      role: 'MEMBER',
    });

    await signIn(page, member.email, member.password);
    await expect(page.getByText('Team member · your projects')).toBeVisible();

    // Both sections are readable, so both are in the nav.
    const nav = navSurface(page);
    await expect(nav.getByRole('link', { name: 'People', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Teams', exact: true })).toBeVisible();

    await page.goto('/people');
    await expect(page.getByRole('heading', { name: 'People', level: 1 })).toBeVisible();
    // Can read the list, but nothing to act with.
    await expect(page.locator('article', { hasText: 'AZKASHINE Admin' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New login' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Create a login' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Deactivate' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Reset password' })).toHaveCount(0);

    await page.goto('/teams');
    await expect(page.getByRole('heading', { name: 'Teams', level: 1 })).toBeVisible();
    await expect(page.locator('article', { hasText: 'Development' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New team' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Create a team' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Archive' })).toHaveCount(0);
  });

  test('a manager can create members only, and cannot deactivate anyone', async ({
    page,
    request,
  }) => {
    const token = await adminToken(request);
    const manager = await seedReadyUser(request, token, {
      name: 'RBAC Manager',
      role: 'MANAGER',
    });
    // Unique per run: the People list is matched by card text, and leftovers
    // from an earlier run would make the locator ambiguous.
    const member = await seedUser(request, token, {
      name: `RBAC Resettable ${Date.now().toString(36)}`,
      role: 'MEMBER',
    });

    await signIn(page, manager.email, manager.password);
    await expect(page.getByText('Manager · the whole portfolio')).toBeVisible();

    await page.goto('/people');
    await page.getByRole('button', { name: 'New login' }).click();

    const sheet = page.getByRole('dialog', { name: 'Create a login' });
    const role = sheet.getByLabel('Role');

    // The role list is built from ASSIGNABLE_ROLES, so a manager sees one entry.
    await expect(role.locator('option')).toHaveCount(1);
    await expect(role.locator('option')).toHaveText(['Team member']);
    await expect(
      sheet.getByText('Only an admin can create manager, finance or admin logins.'),
    ).toBeVisible();

    await sheet.getByRole('button', { name: 'Close' }).first().click();

    // `user.deactivate` is admin-only, so no row offers it.
    await expect(page.getByRole('button', { name: 'Deactivate' })).toHaveCount(0);

    // A manager may reset a team member — that is the point of the capability.
    const memberCard = page.locator('article', { hasText: member.name });
    await expect(memberCard.getByRole('button', { name: 'Reset password' })).toBeVisible();

    // But NOT an admin. The server refuses it, so the button must not be
    // offered either: a control that always fails is worse than no control.
    const adminCard = page.locator('article', { hasText: 'AZKASHINE Admin' });
    await expect(adminCard).toBeVisible();
    await expect(adminCard.getByRole('button', { name: 'Reset password' })).toHaveCount(0);
    await expect(adminCard.getByRole('button', { name: 'Clear lockout' })).toHaveCount(0);

    // Teams are a manager's job, so those controls are there.
    await page.goto('/teams');
    await expect(page.getByRole('button', { name: 'New team' })).toBeVisible();
  });

  test('the server refuses a manager acting on an admin, whatever the UI shows', async ({
    request,
  }) => {
    const token = await adminToken(request);
    const manager = await seedReadyUser(request, token, {
      name: 'RBAC Escalation Probe',
      role: 'MANAGER',
    });

    const signedIn = await request.post('/api/v1/auth/login', {
      data: { email: manager.email, password: manager.password },
    });
    const managerToken = (await signedIn.json()).accessToken as string;

    const users = await request.get('/api/v1/users?status=all', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const admin = (await users.json()).find(
      (row: { email: string }) => row.email === 'admin@azkashine.com',
    );

    const auth = { Authorization: `Bearer ${managerToken}` };
    const reset = await request.post(`/api/v1/users/${admin.id}/reset-password`, {
      headers: auth,
    });
    expect(reset.status(), 'manager resetting an admin password').toBe(403);

    const deactivate = await request.patch(`/api/v1/users/${admin.id}/active`, {
      headers: auth,
      data: { isActive: false },
    });
    expect(deactivate.status(), 'manager deactivating an admin').toBe(403);

    const edit = await request.patch(`/api/v1/users/${admin.id}`, {
      headers: auth,
      data: { name: 'Should Not Apply' },
    });
    expect(edit.status(), 'manager editing an admin').toBe(403);

    // And the admin password still works afterwards.
    const stillGood = await request.post('/api/v1/auth/login', {
      data: { email: ADMIN.email, password: ADMIN.password },
    });
    expect(stillGood.status(), 'admin password untouched').toBe(200);
  });

  test('finance sees the people and teams lists but manages neither', async ({ page, request }) => {
    const token = await adminToken(request);
    const finance = await seedReadyUser(request, token, {
      name: 'RBAC Finance',
      role: 'FINANCE',
    });

    await signIn(page, finance.email, finance.password);
    await expect(page.getByText('Finance · the whole portfolio')).toBeVisible();

    await page.goto('/people');
    await expect(page.getByRole('button', { name: 'New login' })).toHaveCount(0);

    await page.goto('/teams');
    await expect(page.locator('article', { hasText: 'Development' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New team' })).toHaveCount(0);
  });
});
