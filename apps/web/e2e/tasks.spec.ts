import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';

import { adminToken, seedReadyUser, signIn, signInAsAdmin } from './helpers';

/**
 * Tasks under milestones.
 *
 * The decision these tests exist to protect is that tasks are a checklist and
 * not a measure: the project percentage counts milestones done, and ticking a
 * task off must not move it. That rule is invisible in the code — it lives in
 * what `deriveProgress` is *not* given — so it needs a test that would fail
 * loudly if someone later wired tasks into the number.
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

/** A project with two milestones, so the percentage has somewhere to move. */
async function seedProject(
  request: APIRequestContext,
  token: string,
  options: { memberId?: string; managerId: string } = { managerId: '' },
) {
  const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  const client = await post(request, token, '/clients', {
    name: `Task client ${stamp}`,
    contacts: [{ name: 'Task contact', isPrimary: true }],
  });
  const project = await post(request, token, '/projects', {
    name: `Task project ${stamp}`,
    clientId: client.id,
    managerId: options.managerId,
    startDate: day(-20),
    plannedEndDate: day(20),
    ...(options.memberId ? { members: [{ userId: options.memberId }] } : {}),
  });
  const first = await post(request, token, `/projects/${project.id as string}/milestones`, {
    title: `Build it ${stamp}`,
    dueDate: day(5),
  });
  const second = await post(request, token, `/projects/${project.id as string}/milestones`, {
    title: `Ship it ${stamp}`,
    dueDate: day(12),
  });

  return {
    stamp,
    projectId: project.id as string,
    milestoneId: first.id as string,
    secondMilestoneId: second.id as string,
  };
}

/** The percentage the project page is showing, as a number. */
async function progressOn(page: Page): Promise<number> {
  const text = await page.getByTestId('project-progress').innerText();
  return Number(text.replace(/[^0-9]/g, ''));
}

test.describe('tasks under a milestone', () => {
  test('a task can be added, and the milestone counts it', async ({ page, request }) => {
    const token = await adminToken(request);
    const me = await request.get('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const managerId = (await me.json()).id as string;
    const seeded = await seedProject(request, token, { managerId });

    await signInAsAdmin(page);
    await page.goto(`/projects/${seeded.projectId}`);

    const milestone = page.getByRole('listitem').filter({ hasText: `Build it ${seeded.stamp}` });
    await milestone.getByRole('button', { name: 'Add a task' }).click();
    await milestone.getByLabel(`Add a task under Build it ${seeded.stamp}`).fill('Wire the form');
    await milestone.getByRole('button', { name: 'Add', exact: true }).click();

    await expect(milestone.getByText('Wire the form')).toBeVisible();
    await expect(milestone.getByText('0 of 1 task done')).toBeVisible();
  });

  test('ticking a task off does not move the project percentage', async ({ page, request }) => {
    const token = await adminToken(request);
    const me = await request.get('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const managerId = (await me.json()).id as string;
    const seeded = await seedProject(request, token, { managerId });

    const base = `/projects/${seeded.projectId}/milestones/${seeded.milestoneId}/tasks`;
    await post(request, token, base, { title: 'First piece' });
    await post(request, token, base, { title: 'Second piece' });

    await signInAsAdmin(page);
    await page.goto(`/projects/${seeded.projectId}`);

    // Two milestones, neither done.
    const before = await progressOn(page);
    expect(before).toBe(0);

    const milestone = page.getByRole('listitem').filter({ hasText: `Build it ${seeded.stamp}` });
    await milestone.getByRole('button', { name: 'Mark First piece done' }).click();
    await expect(milestone.getByText('1 of 2 tasks done')).toBeVisible();

    // The whole checklist finished still leaves the milestone unfinished.
    await milestone.getByRole('button', { name: 'Mark Second piece done' }).click();
    await expect(milestone.getByText('2 of 2 tasks done')).toBeVisible();

    expect(await progressOn(page)).toBe(before);

    // Whereas the milestone itself moves it, exactly as it did before tasks.
    await milestone.getByRole('button', { name: `Mark Build it ${seeded.stamp} done` }).click();
    await expect.poll(() => progressOn(page)).toBe(50);
  });

  test('a task carries an owner, a date and a status', async ({ page, request }) => {
    const token = await adminToken(request);
    const me = await request.get('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const managerId = (await me.json()).id as string;
    const member = await seedReadyUser(request, token, { name: 'Task Owner', role: 'MEMBER' });
    const seeded = await seedProject(request, token, { managerId, memberId: member.id });

    await post(request, token, `/projects/${seeded.projectId}/milestones/${seeded.milestoneId}/tasks`, {
      title: 'Needs detail',
    });

    await signInAsAdmin(page);
    await page.goto(`/projects/${seeded.projectId}`);

    const milestone = page.getByRole('listitem').filter({ hasText: `Build it ${seeded.stamp}` });
    await milestone.getByRole('button', { name: 'Needs detail', exact: true }).click();

    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Due date').fill(day(-2));
    await sheet.getByLabel('Who has it').selectOption({ label: 'Task Owner' });
    await sheet.getByLabel('Status').selectOption('BLOCKED');
    await sheet.getByRole('button', { name: 'Save changes' }).click();

    await expect(sheet).toBeHidden();
    await expect(milestone.getByText('Task Owner')).toBeVisible();
    await expect(milestone.getByText('Blocked')).toBeVisible();
    // Dated work that has gone past its date says so.
    await expect(milestone.getByText(/\d+d late/)).toBeVisible();
  });

  test('an undated task is never late', async ({ request }) => {
    const token = await adminToken(request);
    const me = await request.get('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const managerId = (await me.json()).id as string;
    const seeded = await seedProject(request, token, { managerId });

    const task = await post(
      request,
      token,
      `/projects/${seeded.projectId}/milestones/${seeded.milestoneId}/tasks`,
      { title: 'Whenever' },
    );

    expect(task.dueDate).toBeNull();
    expect(task.daysOverdue).toBe(0);
  });

  test('a task can be removed', async ({ page, request }) => {
    const token = await adminToken(request);
    const me = await request.get('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const managerId = (await me.json()).id as string;
    const seeded = await seedProject(request, token, { managerId });

    await post(request, token, `/projects/${seeded.projectId}/milestones/${seeded.milestoneId}/tasks`, {
      title: 'Not needed',
    });

    await signInAsAdmin(page);
    await page.goto(`/projects/${seeded.projectId}`);

    const milestone = page.getByRole('listitem').filter({ hasText: `Build it ${seeded.stamp}` });
    await expect(milestone.getByText('Not needed')).toBeVisible();

    // Removal is behind the task, not beside it: three controls on one row
    // left nothing for the title at 320px.
    await milestone.getByRole('button', { name: 'Not needed', exact: true }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'Remove task' }).click();
    // It asks once, rather than opening a dialog on top of a dialog.
    await sheet.getByRole('button', { name: /Confirm removing/ }).click();

    await expect(sheet).toBeHidden();
    await expect(milestone.getByText('Not needed')).toBeHidden();
  });
});

test.describe('who may touch a task', () => {
  test('a member on the project can add one and hand it to someone', async ({ page, request }) => {
    const token = await adminToken(request);
    const me = await request.get('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const managerId = (await me.json()).id as string;
    const member = await seedReadyUser(request, token, { name: 'Dev One', role: 'MEMBER' });
    const seeded = await seedProject(request, token, { managerId, memberId: member.id });

    await signIn(page, member.email, member.password);
    await expect(page.getByRole('heading', { name: /^Hello,/ })).toBeVisible();
    await page.goto(`/projects/${seeded.projectId}`);

    const milestone = page.getByRole('listitem').filter({ hasText: `Build it ${seeded.stamp}` });
    await milestone.getByRole('button', { name: 'Add a task' }).click();
    await milestone
      .getByLabel(`Add a task under Build it ${seeded.stamp}`)
      .fill('Break my own work down');
    await milestone.getByRole('button', { name: 'Add', exact: true }).click();

    await expect(milestone.getByText('Break my own work down')).toBeVisible();
  });

  test('a task cannot be given to someone who is not on the project', async ({
    page,
    request,
  }) => {
    const token = await adminToken(request);
    const me = await request.get('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const managerId = (await me.json()).id as string;
    const onIt = await seedReadyUser(request, token, { name: 'On The Project', role: 'MEMBER' });
    const notOnIt = await seedReadyUser(request, token, {
      name: 'Nowhere Near It',
      role: 'FINANCE',
    });
    const seeded = await seedProject(request, token, { managerId, memberId: onIt.id });

    // The server is the one that decides.
    const refused = await request.post(
      `/api/v1/projects/${seeded.projectId}/milestones/${seeded.milestoneId}/tasks`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: { title: 'Handed to an outsider', ownerId: notOnIt.id },
      },
    );
    expect(refused.status()).toBe(400);
    expect(await refused.text()).toContain('not on this project');

    // And it is not offered in the first place: a task handed to someone who
    // cannot open the project would sit in their list with nowhere to go.
    await post(request, token, `/projects/${seeded.projectId}/milestones/${seeded.milestoneId}/tasks`, {
      title: 'Who has it',
    });
    await signInAsAdmin(page);
    await page.goto(`/projects/${seeded.projectId}`);

    const milestone = page.getByRole('listitem').filter({ hasText: `Build it ${seeded.stamp}` });
    await milestone.getByRole('button', { name: 'Who has it', exact: true }).click();

    const owner = page.getByRole('dialog').getByLabel('Who has it');
    await expect(owner.getByRole('option', { name: 'On The Project' })).toHaveCount(1);
    await expect(owner.getByRole('option', { name: 'Nowhere Near It' })).toHaveCount(0);
  });

  test('the server refuses a task on a project the caller cannot see', async ({ request }) => {
    const token = await adminToken(request);
    const me = await request.get('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const managerId = (await me.json()).id as string;
    // A project the outsider is not on.
    const seeded = await seedProject(request, token, { managerId });
    const outsider = await seedReadyUser(request, token, { name: 'Outsider', role: 'MEMBER' });

    const login = await request.post('/api/v1/auth/login', {
      data: { email: outsider.email, password: outsider.password },
    });
    const outsiderToken = (await login.json()).accessToken as string;

    const refused = await request.post(
      `/api/v1/projects/${seeded.projectId}/milestones/${seeded.milestoneId}/tasks`,
      {
        headers: { Authorization: `Bearer ${outsiderToken}` },
        data: { title: 'Should not land' },
      },
    );

    // 404 rather than 403: a stranger learns nothing about what exists.
    expect(refused.status()).toBe(404);
  });

  test('an archived project refuses new tasks', async ({ request }) => {
    const token = await adminToken(request);
    const me = await request.get('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const managerId = (await me.json()).id as string;
    const seeded = await seedProject(request, token, { managerId });

    await request.delete(`/api/v1/projects/${seeded.projectId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    const refused = await request.post(
      `/api/v1/projects/${seeded.projectId}/milestones/${seeded.milestoneId}/tasks`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: { title: 'Too late' },
      },
    );

    // 403, not 404: they can still see the project, they just cannot change it.
    expect(refused.status()).toBe(403);
  });
});

test.describe('your own tasks on the dashboard', () => {
  test('a task assigned to you turns up, soonest first', async ({ page, request }) => {
    const token = await adminToken(request);
    const me = await request.get('/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const managerId = (await me.json()).id as string;
    const member = await seedReadyUser(request, token, { name: 'Dash Dev', role: 'MEMBER' });
    const seeded = await seedProject(request, token, { managerId, memberId: member.id });

    const base = `/projects/${seeded.projectId}/milestones/${seeded.milestoneId}/tasks`;
    await post(request, token, base, { title: 'Later job', dueDate: day(6), ownerId: member.id });
    await post(request, token, base, { title: 'Sooner job', dueDate: day(1), ownerId: member.id });
    // Somebody else's work, which must not appear on their dashboard.
    await post(request, token, base, { title: 'Not mine' });

    await signIn(page, member.email, member.password);
    await expect(page.getByRole('heading', { name: /^Hello,/ })).toBeVisible();

    const panel = page.getByRole('region', { name: 'Yours to do' });
    await expect(panel.getByText('Sooner job')).toBeVisible();
    await expect(panel.getByText('Later job')).toBeVisible();
    await expect(panel.getByText('Not mine')).toBeHidden();

    // Soonest first.
    const titles = await panel.getByRole('listitem').allInnerTexts();
    expect(titles[0]).toContain('Sooner job');

    // A finished task drops off.
    const done = await request.get(`/api/v1/projects/${seeded.projectId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await done.json();
    const milestone = body.milestones.find((m: { id: string }) => m.id === seeded.milestoneId);
    const sooner = milestone.tasks.find((t: { title: string }) => t.title === 'Sooner job');
    await request.patch(`/api/v1${base}/${sooner.id}`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { status: 'DONE' },
    });

    await page.reload();
    await expect(panel.getByText('Later job')).toBeVisible();
    await expect(panel.getByText('Sooner job')).toBeHidden();
  });
});
