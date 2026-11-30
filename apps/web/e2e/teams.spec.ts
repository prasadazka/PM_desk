import { expect, test } from '@playwright/test';

import { navTo, signInAsAdmin } from './helpers';

test.describe.configure({ mode: 'serial' });

test.describe('Teams', () => {
  const teamName = `UI Team ${Date.now().toString(36)}`;
  const renamed = `${teamName} renamed`;

  test('the seeded teams are listed', async ({ page }) => {
    await signInAsAdmin(page);
    await navTo(page, 'Teams');

    await expect(page).toHaveURL(/\/teams$/);
    await expect(page.locator('article', { hasText: 'Development' })).toBeVisible();
    await expect(page.locator('article', { hasText: 'Design' })).toBeVisible();
    await expect(page.locator('article', { hasText: 'Digital' })).toBeVisible();
  });

  test('a team can be created with a lead and members', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/teams');

    await page.getByRole('button', { name: 'New team' }).click();
    const sheet = page.getByRole('dialog', { name: 'Create a team' });
    await expect(sheet).toBeVisible();

    const submit = page.getByRole('button', { name: 'Create team' });
    await expect(submit).toBeDisabled();

    await sheet.getByLabel('Team name').fill(teamName);
    await sheet.getByLabel('What they handle').fill('Checks the checks');
    await sheet.getByLabel('Team lead').selectOption({ label: 'AZKASHINE Admin' });
    await expect(sheet.getByText('The lead is always counted as a member.')).toBeVisible();

    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(sheet).toBeHidden();

    const card = page.locator('article', { hasText: teamName });
    await expect(card).toBeVisible();
    await expect(card.getByText('Checks the checks')).toBeVisible();
    // The lead was added as a member even though no checkbox was ticked.
    await expect(card.getByText(/1 member · led by AZKASHINE Admin/)).toBeVisible();
  });

  test('a duplicate team name is refused', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/teams');

    await page.getByRole('button', { name: 'New team' }).click();
    const sheet = page.getByRole('dialog', { name: 'Create a team' });
    await sheet.getByLabel('Team name').fill('Development');
    await page.getByRole('button', { name: 'Create team' }).click();

    await expect(sheet.getByRole('alert')).toContainText('already exists');
    await sheet.getByRole('button', { name: 'Close' }).first().click();
  });

  test('a team can be renamed, and its members load into the form', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/teams');

    await page.locator('article', { hasText: teamName }).getByRole('button', { name: 'Edit' }).click();

    const sheet = page.getByRole('dialog', { name: `Edit ${teamName}` });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel('Team name')).toHaveValue(teamName);
    await expect(sheet.getByLabel('What they handle')).toHaveValue('Checks the checks');
    // Membership comes from the detail endpoint, so the lead arrives ticked.
    await expect(sheet.getByRole('checkbox', { name: /AZKASHINE Admin/ })).toBeChecked();

    await sheet.getByLabel('Team name').fill(renamed);
    await page.getByRole('button', { name: 'Save changes' }).click();

    await expect(page.locator('article', { hasText: renamed })).toBeVisible();
  });

  test('archiving removes a team from the list', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/teams');

    const card = page.locator('article', { hasText: renamed });
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'Archive' }).click();

    // One-way from the UI, so it asks first and says so.
    const confirm = page.getByRole('dialog', { name: `Archive ${renamed}?` });
    await expect(confirm).toBeVisible();
    await expect(confirm.getByText(/no way to bring it back from here/)).toBeVisible();

    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(card).toBeVisible();

    await card.getByRole('button', { name: 'Archive' }).click();
    await page
      .getByRole('dialog', { name: `Archive ${renamed}?` })
      .getByRole('button', { name: 'Archive' })
      .click();

    await expect(page.locator('article', { hasText: renamed })).toHaveCount(0);
    // The seeded teams are untouched.
    await expect(page.locator('article', { hasText: 'Development' })).toBeVisible();
  });

  test('an archived name can be used again', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/teams');

    // `renamed` was archived by the previous test. Reusing it used to hit the
    // unique index and come back as a bare 500.
    await page.getByRole('button', { name: 'New team' }).click();
    const sheet = page.getByRole('dialog', { name: 'Create a team' });
    await sheet.getByLabel('Team name').fill(renamed);
    await page.getByRole('button', { name: 'Create team' }).click();

    await expect(sheet).toBeHidden();
    await expect(page.locator('article', { hasText: renamed })).toBeVisible();

    // Tidy up after ourselves.
    await page.locator('article', { hasText: renamed }).getByRole('button', { name: 'Archive' }).click();
    await page
      .getByRole('dialog', { name: `Archive ${renamed}?` })
      .getByRole('button', { name: 'Archive' })
      .click();
    await expect(page.locator('article', { hasText: renamed })).toHaveCount(0);
  });

  test('names that differ only in case are refused', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/teams');

    await page.getByRole('button', { name: 'New team' }).click();
    const sheet = page.getByRole('dialog', { name: 'Create a team' });
    await sheet.getByLabel('Team name').fill('dEvElOpMeNt');
    await page.getByRole('button', { name: 'Create team' }).click();

    await expect(sheet.getByRole('alert')).toContainText('already exists');
    await sheet.getByRole('button', { name: 'Close' }).first().click();
  });

  test('the list is ordered without capitals jumping the queue', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/teams');
    await page.locator('article').first().waitFor();

    const names = await page.locator('article h2').allInnerTexts();
    const expected = [...names].sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' }),
    );
    expect(names).toEqual(expected);
  });
});
