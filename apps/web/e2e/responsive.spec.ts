import { expect, test } from '@playwright/test';

import { signInAsAdmin } from './helpers';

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
      // The mobile header carries the sign-out action instead.
      await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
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

  test('nothing scrolls sideways', async ({ page }) => {
    await signInAsAdmin(page);

    for (const path of ['/', '/people', '/teams']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 }).or(page.getByRole('heading', { level: 1 }))).toBeVisible();

      const overflow = await page.evaluate(() => {
        const el = document.documentElement;
        return el.scrollWidth - el.clientWidth;
      });
      expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
    }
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
