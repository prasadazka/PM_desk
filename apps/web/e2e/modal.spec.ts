import { expect, test } from '@playwright/test';

import { signInAsAdmin } from './helpers';

/**
 * A modal that leaks focus is not a modal. These cover the keyboard contract
 * rather than any one screen's content.
 */
test.describe('Sheet behaviour', () => {
  test('Tab stays inside the sheet', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/people');
    await page.getByRole('button', { name: 'New login' }).click();

    const sheet = page.getByRole('dialog', { name: 'Create a login' });
    await expect(sheet).toBeVisible();

    // Walk far enough to have escaped the sheet if nothing held the focus in.
    for (let i = 0; i < 30; i += 1) {
      await page.keyboard.press('Tab');
      const inside = await sheet.evaluate(
        (panel) => panel.contains(document.activeElement),
      );
      expect(inside, `focus left the sheet after ${i + 1} tabs`).toBe(true);
    }

    // And backwards.
    for (let i = 0; i < 10; i += 1) {
      await page.keyboard.press('Shift+Tab');
      const inside = await sheet.evaluate(
        (panel) => panel.contains(document.activeElement),
      );
      expect(inside, `focus left the sheet after ${i + 1} back-tabs`).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });

  test('closing hands focus back to the button that opened it', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/people');

    const opener = page.getByRole('button', { name: 'New login' });
    await opener.click();

    const sheet = page.getByRole('dialog', { name: 'Create a login' });
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    await expect(opener).toBeFocused();
  });

  test('a stray click on the backdrop does not discard what you typed', async ({
    page,
  }) => {
    await signInAsAdmin(page);
    await page.goto('/people');
    await page.getByRole('button', { name: 'New login' }).click();

    const sheet = page.getByRole('dialog', { name: 'Create a login' });
    await sheet.getByLabel('Full name').fill('Half Finished Entry');

    // Top-left corner is backdrop on both breakpoints.
    await page.mouse.click(8, 8);

    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel('Full name')).toHaveValue('Half Finished Entry');

    await sheet.getByRole('button', { name: 'Close' }).click();
  });
});
