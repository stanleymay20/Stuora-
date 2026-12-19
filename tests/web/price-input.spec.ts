import { expect, test, type Page } from '@playwright/test';
import { asStudent, session } from './account-fixtures';

// Typed prices (row 21): German "590,50" and English "590.50" are the same amount; grouped or
// mixed separators are rejected; exact cents reach the server; a language switch mid-edit
// keeps the typed value valid. Mocked backend only (evidence class M).
const me = session().user.id;
const fresh = { cookies: [], origins: [] };
const existingId = '00000000-0000-0000-0000-000000000701';

function backend() {
  const saves: Record<string, unknown>[] = [];
  const listingQueries: URLSearchParams[] = [];
  const stored = { id: existingId, owner_id: me, kind: 'housing', status: 'active', audience: 'members', title: 'Room near campus', description: '', city: 'Berlin', price_cents: 62000, currency: 'EUR', created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z', housing_details: { listing_id: existingId, housing_type: 'room', furnished: false, bills_included: false }, marketplace_details: null, listing_media: [] };
  return {
    saves, listingQueries,
    install: (page: Page) => page.route('https://stuora-test.invalid/**', async route => {
      const req = route.request(), url = new URL(req.url()), end = url.pathname.split('/').at(-1)!;
      if (end === 'token') return route.fulfill({ json: session() });
      if (end === 'profiles') return route.fulfill({ json: { id: me, display_name: 'Alice', city: 'Berlin', bio: '', is_discoverable: false, discoverable_consented_at: null, student_status: 'unverified', account_kind: 'student', avatar_path: null, created_at: '2026-10-11T10:00:00Z', updated_at: '2026-10-11T10:00:00Z' }, contentType: 'application/vnd.pgrst.object+json' });
      if (end === 'my_student_verification') return route.fulfill({ json: { verified_student: false, via_login_email: false, affiliations: [], pending_requests: [] } });
      if (['am_i_moderator', 'am_i_platform_admin'].includes(end)) return route.fulfill({ json: false });
      if (['student_benefits', 'moderation_notices', 'saved_listings'].includes(end)) return route.fulfill({ json: [] });
      if (end === 'save_student_listing') { saves.push(req.postDataJSON()); return route.fulfill({ json: existingId }); }
      if (end === 'listings' && req.method() === 'GET') {
        listingQueries.push(url.searchParams);
        if (url.searchParams.get('id') === `eq.${existingId}`) return route.fulfill({ json: stored, contentType: 'application/vnd.pgrst.object+json' });
        return route.fulfill({ json: [stored] });
      }
      return route.fulfill({ status: 404, json: { message: `Unexpected test endpoint: ${req.method()} ${url.pathname}` } });
    }),
  };
}
const toEnglish = async (page: Page) => {
  const radio = page.getByRole('radio', { name: 'English', exact: true }).first();
  if (await radio.isVisible()) return radio.click();
  await page.evaluate(() => localStorage.setItem('gismate:language', 'en'));
  await page.reload();
};

test.describe('German price entry', () => {
  test.use({ storageState: fresh, locale: 'de-DE' });

  test('a decimal comma is accepted and sends exact cents; grouping is rejected with German guidance', async ({ page }) => {
    const api = backend(); await asStudent(page); await api.install(page);
    await page.goto('/?stuora=create-housing');
    await page.getByLabel('Titel der Anzeige').fill('Room near campus');
    await page.getByLabel('Monatsmiete (EUR)').fill('1.200');
    await page.getByRole('button', { name: 'Anzeige veröffentlichen' }).click();
    await expect(page.getByRole('alert')).toHaveText(/ohne Tausenderpunkte, zum Beispiel 590 oder 590,50\.$/);
    expect(api.saves).toHaveLength(0);
    await page.getByLabel('Monatsmiete (EUR)').fill('590,29');
    await page.getByRole('button', { name: 'Anzeige veröffentlichen' }).click();
    await expect.poll(() => api.saves.length).toBe(1);
    expect(api.saves[0].p_price_cents).toBe(59029);
  });

  test('switching language mid-edit keeps the typed value valid', async ({ page }) => {
    const api = backend(); await asStudent(page); await api.install(page);
    await page.goto('/?stuora=create-housing');
    await page.getByLabel('Titel der Anzeige').fill('Room near campus');
    await page.getByLabel('Monatsmiete (EUR)').fill('590,5');
    await toEnglish(page);
    // A reload (phones) clears the unsaved form; type it again in English then.
    if (await page.getByLabel('Listing title').inputValue() === '') {
      await page.getByLabel('Listing title').fill('Room near campus');
      await page.getByLabel('Monthly rent (EUR)').fill('590,5');
    }
    await expect(page.getByLabel('Monthly rent (EUR)')).toHaveValue('590,5');
    await page.getByRole('button', { name: 'Publish listing' }).click();
    await expect.poll(() => api.saves.length).toBe(1);
    expect(api.saves[0].p_price_cents).toBe(59050);
  });

  test('editing prefills the German decimal mark, and the price filter applies exact cents', async ({ page }) => {
    const api = backend(); await asStudent(page); await api.install(page);
    await page.goto('/?stuora=housing');
    await page.getByRole('button', { name: 'Room near campus ansehen' }).click();
    await page.getByRole('button', { name: 'Anzeige bearbeiten' }).click();
    await expect(page.getByLabel('Monatsmiete (EUR)')).toHaveValue('620,00');
    await page.getByRole('button', { name: 'Änderungen speichern' }).click();
    await expect.poll(() => api.saves.length).toBe(1);
    expect(api.saves[0].p_price_cents).toBe(62000);
    await page.goto('/?stuora=housing');
    const filters = page.getByRole('button', { name: 'Filter einblenden' });
    if (await filters.isVisible()) await filters.click();
    const max = page.getByLabel('Höchstpreis der Anzeige (EUR)');
    // A second separator is refused as it is typed.
    await max.pressSequentially('500,5,');
    await expect(max).toHaveValue('500,5');
    await expect.poll(() => api.listingQueries.some(q => q.get('price_cents') === 'lte.50050')).toBe(true);
  });
});

test.describe('English price entry', () => {
  test.use({ storageState: 'tests/web/storage-en.json', locale: 'en-GB' });

  test('a decimal point is accepted; mixed separators and three decimals are rejected', async ({ page }) => {
    const api = backend(); await asStudent(page); await api.install(page);
    await page.goto('/?stuora=create-housing');
    await page.getByLabel('Listing title').fill('Room near campus');
    for (const bad of ['1,200.50', '590.505']) {
      await page.getByLabel('Monthly rent (EUR)').fill(bad);
      await page.getByRole('button', { name: 'Publish listing' }).click();
      await expect(page.getByRole('alert')).toHaveText(/no thousands separators, for example 590 or 590\.50\.$/);
    }
    expect(api.saves).toHaveLength(0);
    await page.getByLabel('Monthly rent (EUR)').fill('590.50');
    await page.getByRole('button', { name: 'Publish listing' }).click();
    await expect.poll(() => api.saves.length).toBe(1);
    expect(api.saves[0].p_price_cents).toBe(59050);
  });
});
