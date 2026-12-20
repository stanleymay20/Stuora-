import { expect, test } from '@playwright/test';
import { account, backend, signin } from './account-fixtures';
test('profile creation, editing, privacy, reload persistence and logout', async ({ page }) => {
  const api = await backend(page);
  await account(page);
  await signin(page);
  await expect(page.getByLabel('Display name')).toBeVisible();
  await page.getByLabel('Display name').fill('Alice Student');
  await expect(page.getByLabel('City', { exact: true })).toBeEmpty();
  await expect(page.getByRole('switch', { name: 'Profile discoverable' })).toHaveAttribute('aria-checked', 'false');
  await page.getByLabel('City', { exact: true }).fill('Aachen');
  await page.getByLabel('Bio', { exact: true }).fill('New to university');
  await page.getByRole('button', { name: 'Create profile', exact: true }).click();
  await expect(page.getByText('Your profile has been saved.')).toBeVisible();
  // Access comes from the confirmed GISMA email; never show a misleading 'unverified' status.
  await expect(page.getByText(/Member · Verified student/).first()).toBeVisible();
  await expect(page.getByText(/unverified/)).toHaveCount(0);
  await page.getByLabel('Bio', { exact: true }).fill('Looking for flatmates');
  await page.getByRole('switch', { name: 'Profile discoverable' }).click();
  await page.getByRole('button', { name: 'Save profile', exact: true }).click();
  // Profile PATCH (without is_discoverable) plus the consent RPC.
  await expect.poll(api.writes).toBe(3);
  await page.reload();
  await page.getByText('You', { exact: true }).click();
  await expect(page.getByLabel('Display name')).toHaveValue('Alice Student');
  await expect(page.getByLabel('Bio', { exact: true })).toHaveValue('Looking for flatmates');
  await expect(page.getByRole('switch', { name: 'Profile discoverable' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByLabel('City', { exact: true })).toHaveValue('Aachen');
  // Existing students can choose to return to private status explicitly.
  await page.getByRole('switch', { name: 'Profile discoverable' }).click();
  await page.getByRole('button', { name: 'Save profile', exact: true }).click();
  // Wait for BOTH the profile PATCH and the consent RPC to be handled.
  // Reloading before these asynchronous writes finish flakes on slower CI.
  await expect.poll(api.writes).toBe(5);
  await page.reload();
  await page.getByText('You', { exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Profile discoverable' })).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText('Welcome to GISMATE', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByText('You', { exact: true }).click();
  await expect(page.getByText('Welcome to GISMATE', { exact: true })).toBeVisible();
});

test('confirmation-required signup never shows a signed-in account', async ({ page }) => {
  await backend(page); await account(page);
  await page.getByRole('button', { name: 'New here? Create an account' }).click();
  await page.getByLabel('Email', { exact: true }).fill('new@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('signup-password');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByText('Confirm that you are at least 16 and accept the terms of use to create an account.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'I am at least 16 years old' }).click();
  await page.getByRole('checkbox', { name: 'I accept the terms of use and have read the privacy notice' }).click();
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByText(/Check your email and confirm your account, then return to GISMATE./)).toBeVisible();
  await expect(page.getByLabel('Display name')).toHaveCount(0);
});

test('GISMATE resend-confirmation is available after signup and rate-limits accidental repeats', async ({ page }) => {
  const api = await backend(page); await account(page);
  await page.getByRole('button', { name: 'New here? Create an account' }).click();
  await page.getByLabel('Email', { exact: true }).fill('pending@gisma-student.com');
  await page.getByLabel('Password', { exact: true }).fill('valid-password');
  await page.getByRole('checkbox', { name: 'I am at least 16 years old' }).click();
  await page.getByRole('checkbox', { name: 'I accept the terms of use and have read the privacy notice' }).click();
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByText(/Check your email and confirm your account, then return to GISMATE./)).toBeVisible();
  await page.getByRole('button', { name: 'Resend confirmation email' }).click();
  await expect(page.getByText(/If your account is awaiting confirmation, check your inbox for a new GISMATE email\./)).toBeVisible();
  expect(api.confirmationsResent()).toBe(1);
  await page.getByRole('button', { name: 'Resend confirmation email' }).click();
  await expect(page.getByText('Please wait a minute before requesting another confirmation email.')).toBeVisible();
  expect(api.confirmationsResent()).toBe(1);
});
test('GISMATE confirmation resend is accessible after reload, with non-enumerating rate limit messaging', async ({ page }) => {
  const api = await backend(page,false,429); await account(page);
  await page.getByRole('button', { name: 'Resend confirmation email' }).click();
  await expect(page.getByText('Enter a valid email address.')).toBeVisible();
  expect(api.confirmationsResent()).toBe(0);
  await page.getByLabel('Email', { exact: true }).fill('unknown@gisma-student.com');
  await page.getByRole('button', { name: 'Resend confirmation email' }).click();
  await expect(page.getByText(/If your account is awaiting confirmation, please check your inbox\. You can try again later\./)).toBeVisible();
  expect(api.confirmationsResent()).toBe(1);
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('unknown@gisma-student.com');
  await expect(page.getByText('Email rate limit exceeded')).toHaveCount(0);
});

test('validation and auth errors preserve retryable state', async ({ page }) => {
  const api = await backend(page); await account(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Enter a valid email address.')).toBeVisible();
  await signin(page, 'bad-password');
  await expect(page.getByText("That email or password didn't work. Check your details, or use Forgot password to set a new one.")).toBeVisible();
  await signin(page);
  await page.getByRole('button', { name: 'Create profile', exact: true }).click();
  await expect(page.getByText('Your name must be between 2 and 80 characters.')).toBeVisible();
  expect(api.writes()).toBe(0);
});

test('profile fetch errors offer retry, never an accidental create form', async ({ page }) => {
  await backend(page, true); await account(page); await signin(page);
  await expect(page.getByText('Could not load your profile. Please retry.')).toBeVisible();
  await expect(page.getByLabel('Display name')).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry profile' }).click();
  await expect(page.getByLabel('Display name')).toBeVisible();
});

test('stalled profile read times out, retries and ignores its late response', async ({ page }) => {
  await backend(page);
  await page.clock.install();
  let held = false;
  let settled = false;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/rest/v1/profiles?**', async route => {
    if (held) return route.fallback();
    held = true;
    await waiting;
    await route.fulfill({ json: { id: '00000000-0000-0000-0000-000000000001', display_name: 'Late profile', city: 'Berlin' } }).catch(() => {});
    settled = true;
  });
  await account(page); await signin(page);
  await expect.poll(() => held).toBe(true);
  await expect(page.getByLabel('Display name')).toHaveCount(0);
  await page.clock.fastForward(15001);
  await expect(page.getByText('Could not load your profile. Check your connection and retry.')).toBeVisible();
  await expect(page.getByLabel('Display name')).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry profile' }).click();
  await expect(page.getByLabel('Display name')).toHaveValue('');
  release();
  await expect.poll(() => settled).toBe(true);
  await page.clock.runFor(100);
  await expect(page.getByRole('button', { name: 'Create profile', exact: true })).toBeVisible();
  await expect(page.getByLabel('Display name')).toHaveValue('');
});

test('signing out cancels a stalled profile read and its timeout', async ({ page }) => {
  await backend(page); await page.clock.install();
  let held = false;
  let settled = false;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/rest/v1/profiles?**', async route => {
    held = true; await waiting;
    await route.fulfill({ json: { id: '00000000-0000-0000-0000-000000000001', display_name: 'Old account', city: 'Berlin' } }).catch(() => {});
    settled = true;
  });
  await account(page); await signin(page);
  await expect.poll(() => held).toBe(true);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText('Welcome to GISMATE', { exact: true })).toBeVisible();
  release(); await expect.poll(() => settled).toBe(true);
  await page.clock.fastForward(15001);
  await expect(page.getByText(/Could not load your profile/)).toHaveCount(0);
  await expect(page.getByLabel('Display name')).toHaveCount(0);
});

test('account data controls are available and deletion needs explicit confirmation', async ({ page }) => {
  const api = await backend(page);
  await account(page);
  await signin(page);
  await page.getByLabel('Display name').fill('Alice Student');
  await page.getByLabel('City', { exact: true }).fill('Aachen');
  await page.getByRole('button', { name: 'Create profile', exact: true }).click();
  await expect(page.getByText('Your profile has been saved.')).toBeVisible();
  await expect(page.getByTestId('legacy-discovery-banner')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Download my data' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete account' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByRole('button', { name: 'Permanently delete' }).click();
  await expect(page.getByText('Type DELETE MY ACCOUNT to confirm.')).toBeVisible();
  expect(api.writes()).toBe(1);
});

test('account deletion also removes this account\'s device-local data, and only this account\'s', async ({ page }) => {
  await backend(page);
  let deleted = 0;
  await page.route('**/functions/v1/delete-account', route => { deleted++; return route.fulfill({ json: { ok: true } }); });
  await account(page);
  await signin(page);
  await page.getByLabel('Display name').fill('Alice Student');
  await page.getByLabel('City', { exact: true }).fill('Aachen');
  await page.getByRole('button', { name: 'Create profile', exact: true }).click();
  await expect(page.getByText('Your profile has been saved.')).toBeVisible();
  const me = '00000000-0000-0000-0000-000000000001', other = '00000000-0000-0000-0000-000000000002';
  await page.evaluate(([me, other]) => {
    for (const id of [me, other]) {
      localStorage.setItem('arrival-guide:v1:' + id, '{}');
      localStorage.setItem('funding:' + id + ':award', '1');
      localStorage.setItem('gismate:provider-saved:' + id + ':events', '["ticketmaster:x"]');
      localStorage.setItem('stuora.selected-city.' + id, 'Berlin');
    }
    localStorage.setItem('unrelated-setting', 'kept');
  }, [me, other]);
  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByLabel('Password to confirm deletion').fill('correct horse battery');
  await page.getByLabel('Confirmation phrase').fill('DELETE MY ACCOUNT');
  await page.getByRole('button', { name: 'Permanently delete' }).click();
  await expect.poll(() => deleted).toBe(1);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(k => /arrival-guide|funding:|provider-saved|selected-city\.[0-9a-f]/.test(k)).sort()))
    .toEqual(['arrival-guide:v1:' + other, 'funding:' + other + ':award', 'gismate:provider-saved:' + other + ':events', 'stuora.selected-city.' + other]);
  expect(await page.evaluate(() => localStorage.getItem('unrelated-setting'))).toBe('kept');
});
