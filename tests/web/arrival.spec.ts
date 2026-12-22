import { expect, test } from '@playwright/test';
import { asStudent, backend } from './account-fixtures';

// Diagnostics only (no assertion changed, no retry). QA 81405f64's post-merge CI once timed out in
// 'save arrival choices … after reload' with the button found, visible and stable but the click itself
// never completing: the page's main thread did not answer. Not reproduced locally (180/180 under CPU
// load). If it happens again, this records page errors, console errors and whether the page still runs
// script, so the cause can be identified instead of guessed.
const diagnostics = new WeakMap<object, string[]>();
test.beforeEach(async ({ page }) => {
  const notes: string[] = [];
  diagnostics.set(page, notes);
  page.on('pageerror', e => notes.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') notes.push(`console.error: ${m.text().slice(0, 300)}`); });
  page.on('dialog', d => notes.push(`dialog: ${d.type()}`));
  page.on('framenavigated', f => { if (f === page.mainFrame()) notes.push(`navigated: ${f.url()}`); });
});
test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  const notes = diagnostics.get(page) ?? [];
  const probe = await Promise.race([
    page.evaluate(() => ({ ready: document.readyState, buttons: document.querySelectorAll('[role=button]').length })).then(v => `responsive ${JSON.stringify(v)}`),
    new Promise<string>(r => setTimeout(() => r('main thread did not answer within 3 s'), 3_000)),
  ]).catch(e => `probe failed: ${String(e).slice(0, 200)}`);
  console.log(`[arrival diagnostics] ${info.title}\n  probe: ${probe}\n  ${notes.slice(-30).join('\n  ')}`);
});

test('new arrival can live in Brandenburg, study in Berlin and find ticket help before signing in', async ({ page }) => {
  await backend(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'My first 30 days', exact: true }).click();
  await page.getByRole('button', { name: 'Brandenburg an der Havel' }).click();
  await page.getByRole('button', { name: 'Berlin campus' }).click();
  await expect(page.getByText(/Donaustraße 42, 12043 Berlin/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark done' })).toHaveCount(0);
  await page.getByRole('button', { name: 'I’m stuck' }).nth(1).click();
  await expect(page.getByText(/January 2024 student guide lists potsdam\.reception@gisma\.com/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Email potsdam.reception@gisma.com' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open GISMA contact page' })).toBeVisible();
  const popup = page.waitForEvent('popup');
  await page.context().route('https://service.stadt-brandenburg.de/**', route => route.fulfill({ body: 'City' }));
  await page.getByRole('button', { name: 'Open city registration service' }).click();
  await expect(await popup).toHaveURL(/service\.stadt-brandenburg\.de/);
});

test('student can save arrival choices, reject invalid dates and undo a completed task after reload', async ({ page }) => {
  await backend(page); await asStudent(page);
  async function openGuide() {
    await page.goto('/');
    await page.getByRole('button', { name: 'My first 30 days', exact: true }).click();
  }
  await openGuide();
  await page.getByRole('button', { name: 'Potsdam campus' }).click();
  await page.getByLabel('Arrival date', { exact: true }).fill('2026-02-31');
  await page.getByRole('button', { name: 'Set arrival date' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Enter a valid date' })).toBeVisible();
  await page.getByLabel('Arrival date', { exact: true }).fill('2026-02-01');
  await page.getByRole('button', { name: 'Set arrival date' }).click();
  await page.getByRole('button', { name: 'Mark done' }).first().click();
  await expect(page.getByRole('button', { name: 'Done · undo' })).toBeVisible();
  await openGuide();
  await expect(page.getByText(/Konrad-Zuse-Ring 11/)).toBeVisible();
  await expect(page.getByLabel('Arrival date', { exact: true })).toHaveValue('2026-02-01');
  await page.getByRole('button', { name: 'Done · undo' }).click();
  await expect(page.getByRole('button', { name: 'Mark done' })).toHaveCount(3);
});

test('switching students on one device never shows the previous student’s arrival progress', async ({ page }) => {
  await backend(page); await asStudent(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'My first 30 days', exact: true }).click();
  await page.getByRole('button', { name: 'Potsdam campus' }).click();
  await page.getByRole('button', { name: 'Mark done' }).first().click();
  await expect(page.getByRole('button', { name: 'Done · undo' })).toBeVisible();
  // Student B signs in on the same browser profile.
  await asStudent(page, 'bob@gisma-student.com', '22222222-2222-4222-8222-222222222222');
  await page.goto('/');
  await page.getByRole('button', { name: 'My first 30 days', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Potsdam campus' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Done · undo' })).toHaveCount(0);
  await expect(page.getByText(/Konrad-Zuse-Ring 11/)).toHaveCount(0);
});
