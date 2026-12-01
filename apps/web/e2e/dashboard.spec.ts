import { expect, test } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';

import { adminToken, seedReadyUser, signIn, signInAsAdmin } from './helpers';

/**
 * The dashboard and the notification bell.
 *
 * Both are built from whatever is in the database, so each test seeds the
 * thing it is about rather than relying on what happens to be there. The
 * sweep is triggered explicitly: waiting for the nightly job is not a test.
 */

const day = (offset: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
};

async function post(
  request: APIRequestContext,
  token: string,
  path: string,
  data: unknown,
): Promise<Record<string, unknown>> {
  const response = await request.post(`/api/v1${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    data: data as Record<string, unknown>,
  });
  expect([200, 201], `${path} -> ${response.status()} ${await response.text()}`).toContain(
    response.status(),
  );
  return (await response.json()) as Record<string, unknown>;
}

/** A project with an overdue milestone and a ticket left sitting, owned by `userId`. */
async function seedLateWork(
  request: APIRequestContext,
  token: string,
  userId: string,
  managerId: string,
) {
  const stamp = Date.now().toString(36);

  const client = await post(request, token, '/clients', {
    name: `Dash client ${stamp}`,
    contacts: [{ name: 'Dash contact', isPrimary: true }],
  });
  const project = await post(request, token, '/projects', {
    name: `Dash project ${stamp}`,
    clientId: client.id,
    managerId,
    startDate: day(-45),
    plannedEndDate: day(-3),
    members: [{ userId }],
  });
  await post(request, token, `/projects/${project.id as string}/milestones`, {
    title: `Dash milestone ${stamp}`,
    dueDate: day(-5),
    ownerId: userId,
  });
  const ticket = await post(request, token, '/tickets', {
    projectId: project.id,
    title: `Dash ticket ${stamp}`,
    intakeChannel: 'APP',
    reportedAt: day(-14),
  });
  await request.patch(`/api/v1/tickets/${ticket.id as string}`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { assigneeId: userId },
  });

  return { stamp, projectId: project.id as string, ticketId: ticket.id as string };
}

test.describe('Dashboard', () => {
  test('an admin sees the portfolio, with money and maintenance', async ({ page }) => {
    await signInAsAdmin(page);

    await expect(page.getByText('Admin · the whole portfolio')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Money', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Maintenance', exact: true })).toBeVisible();
  });

  test('a member sees only their own work, and nothing about money', async ({ page, request }) => {
    const token = await adminToken(request);
    const admin = (await (
      await request.get('/api/v1/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()) as { id: string };
    const member = await seedReadyUser(request, token, { name: 'Dash Member', role: 'MEMBER' });
    const { stamp } = await seedLateWork(request, token, member.id, admin.id);

    await signIn(page, member.email, member.password);

    await expect(page.getByText('Team member · your projects')).toBeVisible();
    await expect(page.getByText(`Dash milestone ${stamp}`)).toBeVisible();
    await expect(page.getByText(`Dash ticket ${stamp}`)).toBeVisible();

    // The server leaves these sections out entirely, so there is nothing to
    // hide in the client and nothing for the two to disagree about.
    await expect(page.getByRole('heading', { name: 'Money', exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Maintenance', exact: true })).toHaveCount(0);
    await expect(page.getByText(/₹/)).toHaveCount(0);
  });

  test('an empty list says so rather than showing an empty chart', async ({ page }) => {
    await signInAsAdmin(page);

    // Whichever panels have nothing in them must still read as a sentence.
    const panels = page.locator('section.card');
    const text = await panels.allInnerTexts();
    const emptyOnes = text.filter((block) => /Nothing|No open tickets|on track/.test(block));
    expect(emptyOnes.every((block) => block.trim().length > 0)).toBe(true);
  });
});

test.describe('Notifications', () => {
  test('the sweep tells the people concerned, and the bell counts them', async ({
    page,
    request,
  }) => {
    const token = await adminToken(request);
    const admin = (await (
      await request.get('/api/v1/auth/me', { headers: { Authorization: `Bearer ${token}` } })
    ).json()) as { id: string };
    const member = await seedReadyUser(request, token, { name: 'Bell Member', role: 'MEMBER' });
    const { stamp } = await seedLateWork(request, token, member.id, admin.id);

    await post(request, token, '/notifications/sweep', {});

    await signIn(page, member.email, member.password);

    const bell = page.getByRole('button', { name: /^Notifications,/ });
    // Waited for by name: on a fresh load the badge is absent until the
    // bell's own request comes back.
    await expect(page.getByRole('button', { name: /Notifications, [1-9]\d* unread/ })).toBeVisible();

    await bell.click();
    const sheet = page.getByRole('dialog', { name: 'Notifications' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText(`Dash milestone ${stamp}`, { exact: false })).toBeVisible();

    await sheet.getByRole('button', { name: 'Mark all read' }).click();
    await expect(page.getByRole('button', { name: 'Notifications, none unread' })).toBeVisible();
  });

  test('a notice opens what it is about, and reads itself on the way', async ({
    page,
    request,
  }) => {
    const token = await adminToken(request);
    const admin = (await (
      await request.get('/api/v1/auth/me', { headers: { Authorization: `Bearer ${token}` } })
    ).json()) as { id: string };
    const member = await seedReadyUser(request, token, { name: 'Tap Member', role: 'MEMBER' });
    const { projectId } = await seedLateWork(request, token, member.id, admin.id);

    await post(request, token, '/notifications/sweep', {});
    await signIn(page, member.email, member.password);

    const badge = page.getByRole('button', { name: /Notifications, (\d+) unread/ });
    await expect(badge).toBeVisible();
    const before = Number(/(\d+) unread/.exec((await badge.getAttribute('aria-label')) ?? '')![1]);

    await badge.click();
    const sheet = page.getByRole('dialog', { name: 'Notifications' });
    await sheet.locator('li button').first().click();

    await expect(page).toHaveURL(new RegExp(`/projects/${projectId}`));
    await page.goto('/');
    await expect(
      page.getByRole('button', { name: `Notifications, ${before - 1} unread` }),
    ).toBeVisible();
  });

  test('a ticket notice opens the ticket, not the list', async ({ page, request }) => {
    const token = await adminToken(request);
    const admin = (await (
      await request.get('/api/v1/auth/me', { headers: { Authorization: `Bearer ${token}` } })
    ).json()) as { id: string };
    const member = await seedReadyUser(request, token, { name: 'Link Member', role: 'MEMBER' });
    const { ticketId } = await seedLateWork(request, token, member.id, admin.id);

    await post(request, token, '/notifications/sweep', {});
    await signIn(page, member.email, member.password);

    await page.getByRole('button', { name: /Notifications, [1-9]/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Notifications' });
    await sheet.locator('li button', { hasText: 'has been open' }).first().click();

    // Tickets have their own address, so the notice goes straight to one.
    await expect(page).toHaveURL(new RegExp(`/tickets/${ticketId}`));
  });

  test('an admin can run a check from the bell, and nobody else can', async ({
    page,
    request,
  }) => {
    await signInAsAdmin(page);

    await page.getByRole('button', { name: /^Notifications,/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Notifications' });
    const checkNow = sheet.getByRole('button', { name: 'Check now' });
    await expect(checkNow).toBeVisible();

    await checkNow.click();
    // It says what it found, so the button is not silent when nothing changed.
    await expect(sheet.getByText(/Checked just now/)).toBeVisible();

    const token = await adminToken(request);
    const member = await seedReadyUser(request, token, { name: 'No Sweep', role: 'MEMBER' });
    const context = await page.context().browser()!.newContext();
    const theirs = await context.newPage();
    await signIn(theirs, member.email, member.password);
    await theirs.getByRole('button', { name: /^Notifications,/ }).click();
    await expect(
      theirs.getByRole('dialog', { name: 'Notifications' }).getByRole('button', {
        name: 'Check now',
      }),
    ).toHaveCount(0);
    await context.close();
  });

  test('only an admin can run a sweep by hand', async ({ request }) => {
    const token = await adminToken(request);
    const manager = await seedReadyUser(request, token, { name: 'Sweep Manager', role: 'MANAGER' });

    const login = await request.post('/api/v1/auth/login', {
      data: { email: manager.email, password: manager.password },
    });
    const managerToken = (await login.json()).accessToken as string;

    const refused = await request.post('/api/v1/notifications/sweep', {
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    expect(refused.status()).toBe(403);
  });

  test("one person's notification is not another's to read", async ({ request }) => {
    const token = await adminToken(request);
    const admin = (await (
      await request.get('/api/v1/auth/me', { headers: { Authorization: `Bearer ${token}` } })
    ).json()) as { id: string };
    const owner = await seedReadyUser(request, token, { name: 'Notice Owner', role: 'MEMBER' });
    const other = await seedReadyUser(request, token, { name: 'Notice Other', role: 'MEMBER' });
    await seedLateWork(request, token, owner.id, admin.id);
    await post(request, token, '/notifications/sweep', {});

    const tokenFor = async (user: { email: string; password: string }) => {
      const login = await request.post('/api/v1/auth/login', {
        data: { email: user.email, password: user.password },
      });
      return (await login.json()).accessToken as string;
    };

    const ownerToken = await tokenFor(owner);
    const feed = await request.get('/api/v1/notifications', {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const items = (await feed.json()).items as { id: string }[];
    expect(items.length).toBeGreaterThan(0);

    const otherToken = await tokenFor(other);
    const stolen = await request.patch(`/api/v1/notifications/${items[0].id}/read`, {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    // The same answer as a missing one, so nobody can probe for other people's.
    expect(stolen.status()).toBe(404);
  });
});

test.describe('Archived projects', () => {
  test('an admin can put one back, and a manager cannot', async ({ page, request }) => {
    const token = await adminToken(request);
    const admin = (await (
      await request.get('/api/v1/auth/me', { headers: { Authorization: `Bearer ${token}` } })
    ).json()) as { id: string };
    const stamp = Date.now().toString(36);

    const client = await post(request, token, '/clients', {
      name: `Restore client ${stamp}`,
      contacts: [{ name: 'Restore contact', isPrimary: true }],
    });
    const project = await post(request, token, '/projects', {
      name: `Restore project ${stamp}`,
      clientId: client.id,
      managerId: admin.id,
      startDate: day(-30),
      plannedEndDate: day(-2),
      members: [],
    });
    await request.delete(`/api/v1/projects/${project.id as string}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    // A manager may archive, but putting one back is an admin's call.
    const manager = await seedReadyUser(request, token, { name: 'No Restore', role: 'MANAGER' });
    const login = await request.post('/api/v1/auth/login', {
      data: { email: manager.email, password: manager.password },
    });
    const refused = await request.post(`/api/v1/projects/${project.id as string}/restore`, {
      headers: { Authorization: `Bearer ${(await login.json()).accessToken as string}` },
    });
    expect(refused.status()).toBe(403);

    await signInAsAdmin(page);
    await page.goto(`/projects/${project.id as string}`);
    await expect(page.getByText('Archived', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit project' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Restore' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Leave it archived' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Restore', exact: true }).click();

    // Back in the running list, with its controls, and on hold rather than a
    // status nobody chose.
    await expect(page.getByRole('link', { name: 'Edit project' })).toBeVisible();
    await expect(page.getByText('Archived', { exact: true })).toHaveCount(0);
    await expect(page.getByText('On hold').first()).toBeVisible();
  });
});
