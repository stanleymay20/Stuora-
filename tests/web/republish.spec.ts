import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { asStudent, session } from './account-fixtures';

// R-15: listings closed during a suspension stay closed after reinstatement. The account page
// explains this in English and German and lets the owner republish each one after confirming.
// Mocked backend only: the server rules are covered by tests/database-gismate.test.mjs (R-15)
// and tests/rpc-authorization.test.mjs; this is not staging or device evidence.
const me = session().user.id;
const room = '00000000-0000-0000-0000-00000000a001';
const trip = '00000000-0000-0000-0000-00000000a002';
const gone = '00000000-0000-0000-0000-00000000a003';
const rows = [
  { id: room, title: 'Room near campus', kind: 'housing', city: 'Berlin' },
  { id: trip, title: 'Potsdam trip', kind: 'trip', city: 'Potsdam' },
  { id: gone, title: 'Old bike', kind: 'marketplace', city: 'Berlin' },
];

async function backend(page: Page, { listFails = false } = {}) {
  const calls: string[] = [];
  let open = [room, trip, gone];
  let failList = listFails;
  await page.route('https://stuora-test.invalid/**', async route => {
    const req = route.request(), url = new URL(req.url()), end = url.pathname.split('/').at(-1)!;
    if (end === 'token') return route.fulfill({ json: session() });
    if (end === 'profiles') return route.fulfill({ json: { id: me, display_name: 'Alice', city: 'Berlin', bio: '', is_discoverable: false, discoverable_consented_at: null, student_status: 'unverified', account_kind: 'student', avatar_path: null, created_at: '2026-10-11T10:00:00Z', updated_at: '2026-10-11T10:00:00Z' }, contentType: 'application/vnd.pgrst.object+json' });
    if (end === 'my_student_verification') return route.fulfill({ json: { verified_student: false, via_login_email: false, affiliations: [], pending_requests: [] } });
    if (['am_i_moderator', 'am_i_platform_admin'].includes(end)) return route.fulfill({ json: false });
    if (['student_benefits', 'moderation_notices', 'saved_listings'].includes(end)) return route.fulfill({ json: [] });
    if (end === 'my_republishable_listings') {
      if (failList) { failList = false; return route.fulfill({ status: 500, json: { message: 'down' } }); }
      return route.fulfill({ json: open });
    }
    if (end === 'listings' && req.method() === 'GET') {
      // The component asks only for the recorded ids, its own, and closed.
      if (url.searchParams.get('id')?.startsWith('in.')) {
        expect(url.searchParams.get('owner_id')).toBe(`eq.${me}`);
        expect(url.searchParams.get('status')).toBe('eq.closed');
        return route.fulfill({ json: rows.filter(r => open.includes(r.id)) });
      }
      // Housing list: a republished room is active again.
      if (url.searchParams.get('kind') === 'eq.housing' && !open.includes(room))
        return route.fulfill({ json: [{ id: room, owner_id: me, kind: 'housing', status: 'active', title: 'Room near campus', description: '', city: 'Berlin', price_cents: 50000, created_at: '2026-12-22T00:00:00Z', housing_details: { housing_type: 'room', rent_cents: 50000, furnished: true, bills_included: true }, marketplace_details: null, listing_media: [] }] });
      return route.fulfill({ json: [] });
    }
    if (end === 'republish_listing_after_suspension') {
      const id = req.postDataJSON()?.p_listing as string;
      calls.push(id);
      if (id === gone) return route.fulfill({ status: 403, json: { code: '42501', message: 'This listing cannot be republished' } });
      open = open.filter(x => x !== id);
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: { message: `Unexpected test endpoint: ${req.method()} ${url.pathname}` } });
  });
  return { calls };
}
const you = async (page: Page, label: string) => { await page.goto('/'); await page.getByText(label, { exact: true }).first().click(); };

test('English: explains why listings stay closed, republishes only after confirming, and reports outcomes', async ({ page }) => {
  await asStudent(page);
  const api = await backend(page);
  await you(page, 'You');
  const card = page.getByTestId('suspension-closed-listings');
  await expect(card.getByRole('heading', { name: 'Closed during your suspension' })).toBeVisible();
  await expect(card).toContainText('Lifting the suspension does not reopen them.');
  await expect(card).toContainText('Housing · Berlin');
  await expect(card).toContainText('Trip · Potsdam');

  // Cancel changes nothing.
  await card.getByRole('button', { name: 'Republish Room near campus' }).click();
  await expect(card).toContainText('It becomes visible again to the same audience as before.');
  await card.getByRole('button', { name: 'Keep closed' }).click();
  expect(api.calls).toEqual([]);

  await card.getByRole('button', { name: 'Republish Room near campus' }).click();
  await card.getByRole('button', { name: 'Yes, republish' }).click();
  await expect(card).toContainText('"Room near campus" is visible again.');
  await expect(card.getByText('Room near campus', { exact: true })).toHaveCount(0);

  await card.getByRole('button', { name: 'Republish Potsdam trip' }).click();
  await expect(card).toContainText('Moderators review it again before anyone can see it.');
  await card.getByRole('button', { name: 'Yes, republish' }).click();
  await expect(card).toContainText('"Potsdam trip" was sent for review.');

  await card.getByRole('button', { name: 'Republish Old bike' }).click();
  await card.getByRole('button', { name: 'Yes, republish' }).click();
  await expect(card.getByRole('alert')).toHaveText('This listing can no longer be republished. It may have been changed or removed.');
  await expect(card.getByText('Old bike', { exact: true })).toBeVisible();
  expect(api.calls).toEqual([room, trip, gone]);
});

test.describe('German', () => {
  test.use({ storageState: { cookies: [], origins: [] }, locale: 'de-DE' });
  test('the explanation, confirmation and result are German; titles stay as written; WCAG 2.2 AA', async ({ page }) => {
    await asStudent(page);
    await backend(page);
    await you(page, 'Ich');
    const card = page.getByTestId('suspension-closed-listings');
    await expect(card.getByRole('heading', { name: 'Während deiner Sperre geschlossen' })).toBeVisible();
    await expect(card).toContainText('Die Aufhebung der Sperre öffnet sie nicht wieder.');
    await expect(card).toContainText('Ausflug · Potsdam');
    await page.waitForLoadState('networkidle');
    const result = await new AxeBuilder({ page }).include('[data-testid="suspension-closed-listings"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(result.violations.map(v => v.id)).toEqual([]);
    await card.getByRole('button', { name: '„Room near campus“ erneut veröffentlichen' }).click();
    await expect(card).toContainText('Die Anzeige ist dann wieder für dieselbe Zielgruppe sichtbar wie vorher.');
    await card.getByRole('button', { name: 'Ja, erneut veröffentlichen' }).click();
    await expect(card).toContainText('„Room near campus“ ist wieder sichtbar.');
  });

  test('a failed load says so in German and can be retried', async ({ page }) => {
    await asStudent(page);
    await backend(page, { listFails: true });
    await you(page, 'Ich');
    const card = page.getByTestId('suspension-closed-listings');
    await expect(card.getByRole('alert')).toHaveText('Die während deiner Sperre geschlossenen Anzeigen konnten nicht geladen werden.');
    await card.getByRole('button', { name: 'Erneut versuchen' }).click();
    await expect(card.getByRole('heading', { name: 'Während deiner Sperre geschlossen' })).toBeVisible();
  });
});

// Review of #153: republishing inside the app reaches the listing screens. On the current layout the
// account page and Housing are never mounted together, so Housing loads afresh when opened; the
// "listings changed" signal covers layouts where both stay mounted.
test('a listing republished on the account page is in Housing when the member opens it, without a refresh', async ({ page }) => {
  await asStudent(page);
  await backend(page);
  await you(page, 'You');
  const card = page.getByTestId('suspension-closed-listings');
  await card.getByRole('button', { name: 'Republish Room near campus' }).click();
  await card.getByRole('button', { name: /^Republish$|^Yes, republish/ }).first().click();
  await expect(card.getByRole('button', { name: 'Republish Room near campus' })).toHaveCount(0);
  await page.getByText('Explore', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Open Student Life section' }).click();
  await page.getByRole('button', { name: 'Browse Housing', exact: true }).click();
  await expect(page.getByRole('button', { name: 'View Room near campus' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh listings' })).toHaveCount(0);
});
