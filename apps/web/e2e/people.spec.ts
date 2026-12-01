import { expect, test } from '@playwright/test';

import { lockOut, navTo, signInAsAdmin, uniqueEmail } from './helpers';

test.describe.configure({ mode: 'serial' });

test.describe('People', () => {
  const name = `UI Member ${Date.now().toString(36)}`;
  const email = uniqueEmail('ui.member');

  test('the dashboard leads with what needs attention', async ({ page }) => {
    await signInAsAdmin(page);

    // The panels an admin should get. What is in them depends on the data,
    // so this checks the page is the real rollup rather than its contents.
    for (const panel of [
      'Needs a look',
      'Milestones overdue',
      'Tickets sitting longest',
      'Maintenance',
      'Money',
      'Project health',
    ]) {
      await expect(page.getByRole('heading', { name: panel, exact: true })).toBeVisible();
    }

    await expect(page.getByRole('button', { name: /^Notifications,/ })).toBeVisible();
  });

  test('the people list opens from the sidebar', async ({ page }) => {
    await signInAsAdmin(page);
    await navTo(page, 'People');

    await expect(page).toHaveURL(/\/people$/);
    await expect(page.getByRole('heading', { name: 'People', level: 1 })).toBeVisible();
    await expect(
      page.getByText('Logins are created here. Nobody can sign themselves up.'),
    ).toBeVisible();

    // The seeded admin is listed, as itself.
    const own = page.locator('article', { hasText: 'AZKASHINE Admin' });
    await expect(own).toBeVisible();
    await expect(own.getByText('Admin', { exact: true })).toBeVisible();
  });

  test('your own row offers no way to lock yourself out', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/people');

    const own = page.locator('article', { hasText: 'AZKASHINE Admin' });
    await expect(own.getByRole('button', { name: 'Deactivate' })).toHaveCount(0);
    await expect(own.getByRole('button', { name: 'Reset password' })).toHaveCount(0);
  });

  test('creating a login hands over a one-time password', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/people');

    await page.getByRole('button', { name: 'New login' }).click();

    const sheet = page.getByRole('dialog', { name: 'Create a login' });
    await expect(sheet).toBeVisible();
    await expect(
      sheet.getByText(/temporary password you hand over/),
    ).toBeVisible();

    // The dangerous option must never be the default, nor first in the list.
    const role = sheet.getByLabel('Role');
    await expect(role).toHaveValue('MEMBER');
    await expect(role.locator('option')).toHaveText([
      'Team member',
      'Manager',
      'Finance',
      'Admin',
    ]);

    // Submit stays disabled until the required fields are in.
    const submit = page.getByRole('button', { name: 'Create login' });
    await expect(submit).toBeDisabled();

    await sheet.getByLabel('Full name').fill(name);
    await sheet.getByLabel('Work email').fill(email);
    await sheet.getByLabel('Role').selectOption('MEMBER');
    await sheet.getByLabel('Designation').fill('QA engineer');
    await sheet.getByRole('checkbox', { name: 'Development' }).check();

    await expect(submit).toBeEnabled();
    await submit.click();

    // The handover panel, shown exactly once.
    const handover = page.getByRole('dialog', { name: 'Hand over these details' });
    await expect(handover).toBeVisible();
    await expect(handover.getByText(`Login created for ${name}`)).toBeVisible();
    await expect(handover.getByText(email)).toBeVisible();
    await expect(handover.getByText('Temporary password')).toBeVisible();
    await expect(handover.getByRole('button', { name: 'Copy' })).toBeVisible();

    const revealed = await handover.locator('code').innerText();
    expect(revealed.trim().length).toBeGreaterThanOrEqual(12);

    await handover.getByRole('button', { name: 'I have passed it on' }).click();
    await expect(handover).toBeHidden();
  });

  test('the new person appears, flagged as not yet set up', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/people');

    const card = page.locator('article', { hasText: name });
    await expect(card).toBeVisible();
    await expect(card.getByText('Team member')).toBeVisible();
    await expect(card.getByText('Password pending')).toBeVisible();
    await expect(card.getByText('Never signed in')).toBeVisible();
    await expect(card.getByText(/QA engineer · Development/)).toBeVisible();
  });

  test('a duplicate email is refused with a readable reason', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/people');
    await page.getByRole('button', { name: 'New login' }).click();

    const sheet = page.getByRole('dialog', { name: 'Create a login' });
    await sheet.getByLabel('Full name').fill('Clashing Name');
    await sheet.getByLabel('Work email').fill(email);
    await page.getByRole('button', { name: 'Create login' }).click();

    await expect(sheet.getByRole('alert')).toContainText('already has an account');
  });

  test('search narrows the list', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/people');
    await expect(page.locator('article', { hasText: name })).toBeVisible();

    await page.getByLabel('Search people').fill('AZKASHINE Admin');
    await expect(page.locator('article', { hasText: name })).toHaveCount(0);
    await expect(page.locator('article', { hasText: 'AZKASHINE Admin' })).toBeVisible();

    await page.getByLabel('Search people').fill('definitely-no-such-person');
    await expect(page.getByText('No one matches that.')).toBeVisible();
  });

  test('deactivating moves someone out of the active list, and restoring brings them back', async ({
    page,
  }) => {
    await signInAsAdmin(page);
    await page.goto('/people');

    const card = page.locator('article', { hasText: name });
    await card.getByRole('button', { name: 'Deactivate' }).click();

    // Destructive, so it asks first.
    const confirm = page.getByRole('dialog', { name: `Deactivate ${name}?` });
    await expect(confirm).toBeVisible();
    await expect(confirm.getByText(/signed out straight away/)).toBeVisible();

    // Backing out leaves them alone.
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
    await expect(card).toBeVisible();

    await card.getByRole('button', { name: 'Deactivate' }).click();
    await page
      .getByRole('dialog', { name: `Deactivate ${name}?` })
      .getByRole('button', { name: 'Deactivate' })
      .click();

    // The list is filtered to active by default, so they drop out of view.
    await expect(page.locator('article', { hasText: name })).toHaveCount(0);

    await page.getByRole('button', { name: 'inactive', exact: true }).click();
    const inactive = page.locator('article', { hasText: name });
    await expect(inactive).toBeVisible();
    await expect(inactive.getByText('Deactivated')).toBeVisible();

    await inactive.getByRole('button', { name: 'Restore' }).click();
    await expect(page.locator('article', { hasText: name })).toHaveCount(0);

    await page.getByRole('button', { name: 'active', exact: true }).click();
    await expect(page.locator('article', { hasText: name })).toBeVisible();
  });

  test('resetting a password asks first, and says it is a reset', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/people');

    const card = page.locator('article', { hasText: name });
    await card.getByRole('button', { name: 'Reset password' }).click();

    const confirm = page.getByRole('dialog', { name: `Reset the password for ${name}?` });
    await expect(confirm).toBeVisible();
    await expect(confirm.getByText(/signed out of every device/)).toBeVisible();

    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();

    await card.getByRole('button', { name: 'Reset password' }).click();
    await page
      .getByRole('dialog', { name: `Reset the password for ${name}?` })
      .getByRole('button', { name: 'Reset password' })
      .click();

    const handover = page.getByRole('dialog', { name: 'Hand over these details' });
    await expect(handover).toBeVisible();
    // A reset is not a new account, and must not claim to be one.
    await expect(handover.getByText(`New password for ${name}`)).toBeVisible();
    await expect(handover.getByText(`Login created for ${name}`)).toHaveCount(0);

    const fresh = await handover.locator('code').innerText();
    expect(fresh.trim().length).toBeGreaterThanOrEqual(12);

    // Shown once, so a stray Escape must not throw it away.
    await page.keyboard.press('Escape');
    await expect(handover).toBeVisible();

    await handover.getByRole('button', { name: 'Copy' }).click();
    await expect(handover.getByRole('button', { name: 'Copied' })).toBeVisible();

    await handover.getByRole('button', { name: 'I have passed it on' }).click();
    await expect(page.locator('article', { hasText: name }).getByText('Password pending')).toBeVisible();
  });

  test('a lockout is visible, clearable, and confirmed on screen', async ({
    page,
    request,
  }) => {
    await signInAsAdmin(page);
    await page.goto('/people');

    // Nothing to clear yet, so the control is not offered.
    const card = page.locator('article', { hasText: name });
    await expect(card.getByRole('button', { name: 'Clear lockout' })).toHaveCount(0);
    await expect(card.getByText('Locked out')).toHaveCount(0);

    await lockOut(request, email);
    await page.reload();

    const locked = page.locator('article', { hasText: name });
    await expect(locked.getByText('Locked out')).toBeVisible();

    await locked.getByRole('button', { name: 'Clear lockout' }).click();

    // The action changes nothing else on the card, so it says so explicitly.
    await expect(page.getByText(/Lockout cleared for/)).toBeVisible();
    await expect(page.locator('article', { hasText: name }).getByText('Locked out')).toHaveCount(0);
  });

  test('typing in the create form does not steal focus or close it', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/people');
    await page.getByRole('button', { name: 'New login' }).click();

    const sheet = page.getByRole('dialog', { name: 'Create a login' });
    await expect(sheet).toBeVisible();

    // Opening lands on the first field, not the Close button behind it.
    await expect(sheet.getByLabel('Full name')).toBeFocused();

    // Regression: the sheet's focus effect depended on an inline `onClose`, so
    // it re-ran on every keystroke and pulled the cursor onto Close. The next
    // space then "clicked" Close and threw the form away.
    await sheet.getByLabel('Full name').type('Priya Nair');
    await expect(sheet.getByLabel('Full name')).toBeFocused();
    await expect(sheet.getByLabel('Full name')).toHaveValue('Priya Nair');
    await expect(sheet).toBeVisible();

    await sheet.getByLabel('Designation').type('QA lead with spaces');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel('Designation')).toHaveValue('QA lead with spaces');

    await sheet.getByRole('button', { name: 'Close' }).click();
  });

  test('a phone number has to look like one', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/people');
    await page.getByRole('button', { name: 'New login' }).click();

    const sheet = page.getByRole('dialog', { name: 'Create a login' });
    await sheet.getByLabel('Full name').fill('Phone Check');
    await sheet.getByLabel('Work email').fill(uniqueEmail('phone'));
    await sheet.getByLabel('Phone').fill('abc-not-a-phone');
    await page.getByRole('button', { name: 'Create login' }).click();

    await expect(sheet.getByRole('alert')).toContainText('phone number');

    // A real one goes through.
    await sheet.getByLabel('Phone').fill('+91 98765 43210');
    await page.getByRole('button', { name: 'Create login' }).click();
    await expect(page.getByRole('dialog', { name: 'Hand over these details' })).toBeVisible();
    await page.getByRole('button', { name: 'I have passed it on' }).click();
  });

  test('a duplicate-email error clears once the address changes', async ({ page }) => {
    await signInAsAdmin(page);
    await page.goto('/people');
    await page.getByRole('button', { name: 'New login' }).click();

    const sheet = page.getByRole('dialog', { name: 'Create a login' });
    await sheet.getByLabel('Full name').fill('Someone Else');
    await sheet.getByLabel('Work email').fill(email);
    await page.getByRole('button', { name: 'Create login' }).click();
    await expect(sheet.getByRole('alert')).toContainText('already has an account');

    await sheet.getByLabel('Work email').fill(uniqueEmail('fresh'));
    await expect(sheet.getByRole('alert')).toHaveCount(0);

    await sheet.getByRole('button', { name: 'Close' }).click();
  });
});
