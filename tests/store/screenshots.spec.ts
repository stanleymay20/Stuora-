import { test, type Page } from '@playwright/test';
import { asStudent, backend } from '../web/account-fixtures';

// Store screenshots from the web build. ILLUSTRATIVE SAMPLE CONTENT ONLY:
// invented listings with no real people, addresses or photos of anyone.
const now = '2026-12-01T09:00:00Z';
const sample = (id: string, kind: 'housing' | 'marketplace', title: string, description: string, price: number, extra: object) => ({
  id, owner_id: 'sample-owner', kind, status: 'active', title, description, city: 'Berlin', price_cents: price, currency: 'EUR',
  created_at: now, updated_at: now, review_status: 'not_required', reviewed_at: null, audience: 'members',
  housing_details: null, marketplace_details: null, listing_media: [], ...extra,
});
const housing = [
  sample('h1', 'housing', 'Bright room in a 3-person flatshare', 'Furnished, 5 minutes to the U-Bahn. Available from January.', 52000,
    { housing_details: { listing_id: 'h1', housing_type: 'wg', rent_cents: 52000, furnished: true, bills_included: true } }),
  sample('h2', 'housing', 'Studio near the river, 6-month sublet', 'Quiet street, washing machine, balcony.', 79000,
    { housing_details: { listing_id: 'h2', housing_type: 'sublet', rent_cents: 79000, furnished: true, bills_included: false } }),
  sample('h3', 'housing', 'Room for a semester abroad student', 'Shared kitchen, fast Wi-Fi, bike storage.', 48500,
    { housing_details: { listing_id: 'h3', housing_type: 'room', rent_cents: 48500, furnished: false, bills_included: true } }),
];
const market = [
  sample('m1', 'marketplace', 'Desk lamp, works perfectly', 'Collect in Neukölln.', 0, { marketplace_details: { listing_id: 'm1', condition: 'good' } }),
  sample('m2', 'marketplace', 'German B1 course books', 'Two books with notes in pencil.', 1500, { marketplace_details: { listing_id: 'm2', condition: 'good' } }),
  sample('m3', 'marketplace', 'City bike, 28 inch', 'New brakes and lights.', 9000, { marketplace_details: { listing_id: 'm3', condition: 'like_new' } }),
];

async function withSamples(page: Page) {
  await asStudent(page, 'sam@example.com');
  await backend(page);
  await page.route('https://stuora-test.invalid/rest/v1/listings?*', route => {
    const kind = new URL(route.request().url()).searchParams.get('kind');
    return route.fulfill({ json: kind === 'eq.housing' ? housing : kind === 'eq.marketplace' ? market : [] });
  });
}

for (const [name, url, signedIn] of [
  ['01-welcome', '/', false],
  ['02-housing', '/?stuora=housing', true],
  ['03-marketplace', '/?stuora=marketplace', true],
  ['04-guidelines', '/?stuora=safety', false],
] as const) {
  test(name, async ({ page }, info) => {
    if (signedIn) await withSamples(page); else await backend(page);
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(800);
    await page.screenshot({ path: `store-screenshots/${info.project.name}/${name}.png` });
  });
}
