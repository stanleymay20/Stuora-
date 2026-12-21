import { expect, test, type Page } from '@playwright/test';
import { asStudent } from './account-fixtures';

// On slow phones the start page used to grow above the category tiles while sign-in, city and previews
// loaded. A tile moved by 148 px between finger down and finger up, and the tap was lost.
async function slowStart(page: Page, rate: number, delays: { profile: number; listings: number }) {
  await asStudent(page);
  await page.route('**/auth/v1/**', r => r.fulfill({ json: {} }));
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/rest/v1/listings?*', async r => { await new Promise(f => setTimeout(f, delays.listings)); await r.fulfill({ json: [] }); });
  await page.route('**/rest/v1/profiles?*', async r => { await new Promise(f => setTimeout(f, delays.profile)); await r.fulfill({ json: [{ id: new URL(r.request().url()).searchParams.get('id')?.replace('eq.', ''), display_name: 'Alice', city: 'Berlin', account_kind: 'student', student_status: 'verified' }] }); });
  await page.addInitScript(() => {
    const seen: number[] = []; (window as unknown as { tops: number[] }).tops = seen;
    const watch = () => { const tile = document.querySelector('[aria-label="Browse Marketplace"]'); if (tile) { let y = tile.getBoundingClientRect().top; for (let e = tile.parentElement; e; e = e.parentElement) y += e.scrollTop; y = Math.round(y); if (seen.at(-1) !== y) seen.push(y); } requestAnimationFrame(watch); };
    document.addEventListener('DOMContentLoaded', watch);
  });
  const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  await page.goto('/', { waitUntil: 'commit' });
}

for (const [rate, profile, listings] of [[4, 0, 0], [6, 250, 0], [8, 0, 250], [10, 400, 150]]) {
  test(`a tap on a category tile is never lost while the start page loads (${rate}x slower, profile +${profile} ms, listings +${listings} ms)`, async ({ page }) => {
    await slowStart(page, rate, { profile, listings });
    const tile = page.getByRole('button', { name: 'Browse Marketplace', exact: true });
    await tile.click({ timeout: 20_000 });
    await expect(page).toHaveURL(/stuora=marketplace/, { timeout: 15_000 });
  });
}

test('once a category tile is visible it stays where it is', async ({ page }) => {
  await slowStart(page, 4, { profile: 300, listings: 300 });
  await expect(page.getByRole('button', { name: 'Browse Marketplace', exact: true })).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(2500);
  const tops = await page.evaluate(() => (window as unknown as { tops: number[] }).tops);
  expect(Math.max(...tops) - Math.min(...tops), `positions: ${tops}`).toBeLessThanOrEqual(8);
});

test('the tiles also appear when the previews never answer', async ({ page }) => {
  await asStudent(page);
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/rest/v1/listings?*', () => { /* no answer */ });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Browse Marketplace', exact: true })).toBeVisible({ timeout: 8_000 });
});

for (const [label, listings] of [['previews answer after the 4-second fallback', 7000], ['previews never answer and time out after 15 seconds', -1]] as const) {
  test(`tiles stay in place and usable when ${label}`, async ({ page }) => {
    test.setTimeout(60_000);
    await slowStart(page, 2, { profile: 6000, listings: listings < 0 ? 600_000 : listings });
    const tile = page.getByRole('button', { name: 'Browse Marketplace', exact: true });
    await expect(tile).toBeVisible({ timeout: 8_000 });
    const shownAt = await page.evaluate(() => (window as unknown as { tops: number[] }).tops.length);
    await page.waitForTimeout(listings < 0 ? 17_000 : 6_000);
    const tops = await page.evaluate(n => (window as unknown as { tops: number[] }).tops.slice(n - 1), shownAt);
    expect(Math.max(...tops) - Math.min(...tops), `positions after the tiles appeared: ${tops}`).toBeLessThanOrEqual(8);
    await expect(page.getByText('These listings are taking longer to load. Open them with "See all".')).toHaveCount(2);
    await tile.click();
    await expect(page).toHaveURL(/stuora=marketplace/);
  });
}
