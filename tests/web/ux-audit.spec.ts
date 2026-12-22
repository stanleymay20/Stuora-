import { expect, test, type Page } from '@playwright/test';
import { asStudent, backend } from './account-fixtures';

// Regression checks for the 6 December 2026 UI/UX audit of the 0.1.7 candidate.

const rows = [
  { id: '00000000-0000-0000-0000-000000000901', owner_id: '00000000-0000-0000-0000-000000000902', kind: 'housing', status: 'active', title: 'Bright room in a flat share', description: 'Furnished room.', city: 'Berlin', price_cents: 59000, created_at: '2026-12-01T10:00:00Z', housing_details: { housing_type: 'wg', rent_cents: 59000, furnished: true, bills_included: true }, marketplace_details: null, listing_media: [] },
  { id: '00000000-0000-0000-0000-000000000903', owner_id: '00000000-0000-0000-0000-000000000902', kind: 'marketplace', status: 'active', title: 'Desk and chair', description: 'Pickup only.', city: 'Berlin', price_cents: 0, created_at: '2026-12-02T10:00:00Z', housing_details: null, marketplace_details: { item_condition: 'like_new', pickup_only: true, quantity: 1 }, listing_media: [] },
];

async function withListings(page: Page) {
  await page.route('**/rest/v1/listings?*', async route => {
    const kind = new URL(route.request().url()).searchParams.get('kind')?.replace('eq.', '');
    return route.fulfill({ json: rows.filter(row => !kind || row.kind === kind) });
  });
}

test('listing cards use locale prices, say Free, and hide internal values', async ({ page }) => {
  await asStudent(page); await backend(page); await withListings(page);
  await page.goto('/?stuora=housing');
  const card = page.getByRole('button', { name: 'View Bright room in a flat share' });
  // Prices follow the APP language (2026-12-13), like dates: this test runs the English
  // interface on a de-DE device, so en-GB "€590", never the old hard-coded "€590.00" and no
  // longer the device's "590 €" inside English text. German: see i18n-core.spec.ts.
  await expect(card.getByText('€590 / month')).toBeVisible();
  await expect(card.getByText(/Flat share \(WG\)/)).toBeVisible();
  await expect(card.getByText(/active|wg\b|Photo not added yet/)).toHaveCount(0);
  await card.click();
  await expect(page.getByText('Flat share (WG) · Furnished · Bills included')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to listings' })).toBeVisible();
  await page.goto('/?stuora=marketplace');
  await expect(page.getByRole('button', { name: 'View Desk and chair' }).getByText('Free', { exact: true })).toBeVisible();
});

test('phone controls meet the 44 px touch target and text stays readable', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile-web', 'Phone layout only');
  await asStudent(page); await backend(page); await withListings(page);
  for (const route of ['', '?stuora=housing', '?stuora=events', '?stuora=profile']) {
    await page.goto('/' + route);
    await expect(page.getByRole('button', { name: 'Open Student Savings' })).toBeVisible();
    await page.waitForTimeout(500);
    const issues = await page.evaluate(() => {
      const small: string[] = [];
      for (const el of document.querySelectorAll('[role=button],button,input,textarea')) {
        const box = el.getBoundingClientRect();
        if (!box.width || !box.height || box.bottom < 0 || box.top > window.innerHeight) continue;
        if (box.height < 43.5 || box.width < 43.5) small.push(`${el.getAttribute('aria-label') ?? el.textContent?.trim()} ${Math.round(box.width)}×${Math.round(box.height)}`);
      }
      return small;
    });
    expect(issues, `small targets on ${route || 'home'}`).toEqual([]);
    const label = await page.getByText('Home', { exact: true }).last().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(label).toBeGreaterThanOrEqual(11);
  }
});

test('the floating GISMATE Bot steps aside while scrolling down and returns on scroll up', async ({ page }) => {
  await asStudent(page); await backend(page); await withListings(page);
  await page.goto('/');
  const bot = page.getByTestId('floating-stuora-bot');
  await expect(bot).toBeVisible();
  const scroll = page.getByTestId('home-scroll');
  await scroll.evaluate(el => { el.scrollTop = 200; el.dispatchEvent(new Event('scroll')); });
  await scroll.evaluate(el => { el.scrollTop = 500; el.dispatchEvent(new Event('scroll')); });
  await expect(bot).toHaveCount(0);
  await scroll.evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')); });
  await expect(bot).toBeVisible();
});

test('signed-out visitors get a sign-in action instead of searches that cannot return results', async ({ page }) => {
  await backend(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sign in or join free' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /Search .* listings/ })).toHaveCount(0);
  await page.goto('/?stuora=housing');
  await expect(page.getByRole('textbox', { name: /Search housing listings/ })).toHaveCount(0);
  await expect(page.getByTestId('student-catalogue-gate')).toBeVisible();
});

test('Explore shows only the chosen section categories', async ({ page }) => {
  await asStudent(page); await backend(page);
  await page.goto('/?stuora=events');
  for (const name of ['People', 'Events', 'Trips', 'Housing']) await expect(page.getByRole('button', { name: `Browse ${name}`, exact: true })).toBeVisible();
  for (const name of ['Groups', 'Marketplace', 'Jobs']) await expect(page.getByRole('button', { name: `Browse ${name}`, exact: true })).toHaveCount(0);
});
