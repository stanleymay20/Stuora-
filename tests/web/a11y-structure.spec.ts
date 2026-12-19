import { expect, test } from '@playwright/test';
import { backend } from './account-fixtures';

// What axe cannot judge: can someone using only a keyboard or a screen reader tell which page
// this is, jump to its content, and get back out of a dialog where they were?
test.beforeEach(async ({ page }) => {
  await backend(page);
  await page.route('**/rest/v1/listings?*', route => route.fulfill({ json: [] }));
});

test('every destination has its own title, one main heading and landmarks, in both languages', async ({ page }) => {
  for (const [slug, en] of [
    ['housing', 'Housing'], ['marketplace', 'Marketplace'], ['events', 'Events'], ['messages', 'Messages'], ['privacy', 'Privacy notice'],
  ] as const) {
    await page.goto('/?stuora=' + slug);
    await expect(page).toHaveTitle(`${en} · GISMATE`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('navigation')).toHaveCount(1);
  }
  await page.goto('/');
  await expect(page).toHaveTitle('GISMATE');
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await page.getByRole('radio', { name: 'Deutsch', exact: true }).first().click();
  for (const [slug, de] of [['housing', 'Wohnen'], ['marketplace', 'Marktplatz'], ['messages', 'Nachrichten']] as const) {
    await page.goto('/?stuora=' + slug);
    await expect(page).toHaveTitle(`${de} · GISMATE`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  }
});

test('the Bot dialog is named, keeps keyboard focus, closes with Escape and returns focus to its button', async ({ page }) => {
  await page.goto('/');
  const launcher = page.getByTestId('floating-stuora-bot');
  await launcher.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'GISMATE Bot' });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(d => document.activeElement === document.body || d.contains(document.activeElement)), `Tab ${i + 1} stays inside`).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(launcher).toBeFocused();
});
