import { expect, test } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';

import { adminToken, signInAsAdmin } from './helpers';

const day = (offset: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
};

/**
 * A project with a long name, a long client name and several tags — the
 * content that makes a card refuse to shrink on a narrow phone. Without it
 * the overflow checks below are measuring an empty page.
 */
async function seedWideProject(
  request: APIRequestContext,
): Promise<{ projectId: string }> {
  const token = await adminToken(request);
  const auth = { Authorization: `Bearer ${token}` };
  const stamp = Date.now().toString(36);

  const me = await (await request.get('/api/v1/auth/me', { headers: auth })).json();

  // The seeded tags, not fresh ones: a tag cannot be removed once a project
  // has used it, so creating them per run would pile up forever.
  const allTags = (await (await request.get('/api/v1/tags', { headers: auth })).json()) as {
    id: string;
  }[];
  const tagIds = allTags.slice(0, 3).map((tag) => tag.id);

  const client = await (
    await request.post('/api/v1/clients', {
      headers: auth,
      data: {
        name: `Wide Client With A Long Name ${stamp}`,
        contacts: [{ name: 'Wide Contact', isPrimary: true }],
      },
    })
  ).json();

  const project = await (
    await request.post('/api/v1/projects', {
      headers: auth,
      data: {
        name: `Wide project with a deliberately long name ${stamp}`,
        clientId: client.id,
        managerId: me.id,
        startDate: day(-30),
        plannedEndDate: day(30),
        tagIds,
        members: [],
      },
    })
  ).json();

  // A milestone carrying tasks, because an empty list cannot overflow — which
  // is how four sideways-scrolling bugs got past this suite before: it ran
  // against pages with nothing on them.
  const milestone = await (
    await request.post(`/api/v1/projects/${project.id as string}/milestones`, {
      headers: auth,
      data: {
        title: `Milestone with a deliberately long title that has to wrap ${stamp}`,
        dueDate: day(4),
        ownerId: me.id,
      },
    })
  ).json();

  for (const [title, dueDate] of [
    [`A task whose title is long enough to need wrapping on a narrow phone ${stamp}`, day(-3)],
    [`Second task, undated, also unreasonably long for its own good ${stamp}`, null],
  ] as const) {
    await request.post(
      `/api/v1/projects/${project.id as string}/milestones/${milestone.id as string}/tasks`,
      {
        headers: auth,
        data: { title, dueDate, ownerId: me.id },
      },
    );
  }

  return { projectId: project.id as string };
}

/**
 * Runs on both projects. The assertions branch on viewport width, so the same
 * spec proves the phone layout and the desktop layout are each what was agreed
 * rather than one reflowing badly into the other.
 */
test.describe('Layout', () => {
  test('the shell switches between a tab bar and a sidebar', async ({ page, viewport }) => {
    const isPhone = (viewport?.width ?? 0) < 1024;
    await signInAsAdmin(page);

    const sidebar = page.getByTestId('sidebar');
    const tabbar = page.getByTestId('tabbar');

    if (isPhone) {
      await expect(tabbar).toBeVisible();
      await expect(sidebar).toBeHidden();
      // Sign out is deliberately NOT in the header: it used to sit beside
      // the bell at the same size, so a thumb could end the session by
      // accident. It lives on Account, which More opens.
      await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Notifications,/ })).toBeVisible();
      // Four tabs is what fits at 390px: the day-to-day destinations plus
      // More. Clients, People and Teams live behind More.
      await expect(tabbar.getByRole('link', { name: 'Projects' })).toBeVisible();
      await expect(tabbar.getByRole('link', { name: 'Tickets' })).toBeVisible();
      await expect(tabbar.getByRole('link', { name: 'More' })).toBeVisible();
      await expect(tabbar.getByRole('link', { name: 'Clients' })).toHaveCount(0);
      await expect(tabbar.getByRole('link', { name: 'People' })).toHaveCount(0);
    } else {
      await expect(sidebar).toBeVisible();
      await expect(tabbar).toBeHidden();
      await expect(sidebar.getByRole('link', { name: 'Dashboard' })).toBeVisible();
    }
  });

  test('the primary action is a floating button on a phone and a header button on desktop', async ({
    page,
    viewport,
  }) => {
    const isPhone = (viewport?.width ?? 0) < 1024;
    await signInAsAdmin(page);
    await page.goto('/people');

    if (isPhone) {
      await expect(page.getByRole('button', { name: 'Create a login' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'New login' })).toBeHidden();
    } else {
      await expect(page.getByRole('button', { name: 'New login' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Create a login' })).toBeHidden();
    }
  });

  test('nothing scrolls sideways, on any main page', async ({ page, request }) => {
    // Seeded first: an empty list cannot overflow, so without data this test
    // passes no matter what the cards do. Long names and tags are the point.
    const { projectId } = await seedWideProject(request);
    await signInAsAdmin(page);

    for (const path of [
      '/',
      '/projects',
      // The project page carries the most in one column — milestones, their
      // tasks, owners and dates — so it is the one most likely to push wide.
      `/projects/${projectId}`,
      '/tickets',
      '/budget',
      '/maintenance',
      '/clients',
      '/people',
      '/teams',
      '/account',
    ]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      // Let the lists land before measuring.
      await page.waitForLoadState('networkidle');

      const overflow = await page.evaluate(() => {
        const el = document.documentElement;
        return el.scrollWidth - el.clientWidth;
      });
      expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
    }
  });

  test('every tappable filter is a real target', async ({ page, request }) => {
    await seedWideProject(request);
    await signInAsAdmin(page);
    await page.goto('/projects');
    await expect(page.getByRole('button', { name: 'Mine' })).toBeVisible();

    // The state filters and the tag filters are all things people tap.
    const heights = await page
      .locator('[role="group"][aria-label="Filter by state"] button')
      .evaluateAll((nodes) => nodes.map((n) => Math.round(n.getBoundingClientRect().height)));
    expect(heights.length).toBeGreaterThan(0);
    for (const height of heights) expect(height).toBeGreaterThanOrEqual(44);

    const tagHeights = await page
      .locator('button[aria-pressed]')
      .evaluateAll((nodes) =>
        nodes
          .filter((n) => n.className.includes('rounded-full'))
          .map((n) => Math.round(n.getBoundingClientRect().height)),
      );
    for (const height of tagHeights) expect(height).toBeGreaterThanOrEqual(44);
  });

  test('the create sheet is usable at this size', async ({ page, viewport }) => {
    await signInAsAdmin(page);
    await page.goto('/people');

    const isPhone = (viewport?.width ?? 0) < 1024;
    await page
      .getByRole('button', { name: isPhone ? 'Create a login' : 'New login' })
      .click();

    const sheet = page.getByRole('dialog', { name: 'Create a login' });
    await expect(sheet).toBeVisible();

    // The sheet stays inside the viewport and its submit stays reachable.
    const box = await sheet.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
    await expect(page.getByRole('button', { name: 'Create login' })).toBeVisible();

    // Escape closes it.
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });

  test('every tap target in the tab bar is at least 44px', async ({ page, viewport }) => {
    test.skip((viewport?.width ?? 0) >= 1024, 'tab bar is a phone-only surface');

    await signInAsAdmin(page);
    const links = page.getByTestId('tabbar').getByRole('link');

    for (let i = 0; i < (await links.count()); i += 1) {
      const box = await links.nth(i).boundingBox();
      expect(box!.height, 'tab height').toBeGreaterThanOrEqual(44);
    }
  });
});
