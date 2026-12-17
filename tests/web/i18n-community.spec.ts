import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { asStudent, session } from './account-fixtures';

// German and English for events, jobs and trips (row 21), and the student-only badge on
// community entries (it read the stylesheet instead of the entry). Mocked backend (class M).
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const me = session().user.id;
const de = { cookies: [], origins: [] };
const job = { id: '00000000-0000-0000-0000-000000000801', owner_id: '00000000-0000-0000-0000-000000000802', title: 'Working student, data team', description: 'Python and SQL.', city: 'Berlin', price_cents: 0, created_at: '2026-12-01T10:00:00Z', review_status: 'approved', audience: 'verified_students', job_details: { company_name: 'Example GmbH', compensation_text: '15 EUR/h', workplace_mode: 'hybrid' } };
const event = { id: '00000000-0000-0000-0000-000000000803', owner_id: '00000000-0000-0000-0000-000000000802', title: 'Board game night', description: '', city: 'Berlin', price_cents: 0, created_at: '2026-12-01T10:00:00Z', review_status: 'approved', audience: 'members', event_details: { venue_name: 'Campus café', starts_at: '2027-05-14T16:30:00Z', ends_at: null, capacity: 20 } };

async function backend(page: Page, fail = false) {
  const state = { fail };
  await page.route('https://stuora-test.invalid/**', async route => {
    const req = route.request(), url = new URL(req.url()), end = url.pathname.split('/').at(-1)!;
    if (end === 'token') return route.fulfill({ json: session() });
    if (end === 'profiles') return route.fulfill({ json: { id: me, display_name: 'Alice', city: 'Berlin', bio: '', is_discoverable: false, discoverable_consented_at: null, student_status: 'unverified', account_kind: 'student', avatar_path: null, created_at: '2026-10-11T10:00:00Z', updated_at: '2026-10-11T10:00:00Z' }, contentType: 'application/vnd.pgrst.object+json' });
    if (end === 'my_student_verification') return route.fulfill({ json: { verified_student: false, via_login_email: false, affiliations: [], pending_requests: [] } });
    if (['am_i_moderator', 'am_i_platform_admin'].includes(end)) return route.fulfill({ json: false });
    if (end === 'listings' && req.method() === 'GET') {
      // Exercise retry after the profile's debounced Berlin filter has taken effect.
      // Otherwise the automatic city refresh can race the click and mask a broken retry.
      if (state.fail && url.searchParams.get('city')?.includes('Berlin'))
        return route.fulfill({ status: 500, json: { message: 'down' } });
      const kind = url.searchParams.get('kind');
      return route.fulfill({ json: kind === 'eq.job' ? [job] : kind === 'eq.event' ? [event] : [] });
    }
    return route.fulfill({ json: [] });
  });
  return { recover: () => { state.fail = false; } };
}
const axe = async (page: Page) => {
  await page.waitForLoadState('networkidle');
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(result.violations.map(v => `${v.id}: ${v.nodes.length} ${v.nodes.map(n => n.target.join(' ')).join(' | ').slice(0, 300)}`)).toEqual([]);
};
test.afterEach(async ({ page }) => {
  const text = await page.locator('body').innerText().catch(() => '');
  expect(text.match(/\b(community|activity|error|root|shell|bot|category|listing)\.[A-Za-z][A-Za-z.]*\b/g) ?? []).toEqual([]);
});

test.describe('German community', () => {
  test.use({ storageState: de, locale: 'de-DE' });

  test('jobs: German labels, workplace mode and the student-only badge from the entry', async ({ page }) => {
    await asStudent(page); await backend(page);
    await page.goto('/?stuora=jobs');
    await expect(page.getByText('Aktuelle Jobs aus der Community')).toBeVisible();
    await expect(page.getByText('Arbeitsort: Hybrid').first()).toBeVisible();
    await expect(page.getByText('Nur verifizierte Studierende').first()).toBeVisible();
    // Changing city or search clears the selection, so let the page settle before opening.
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Working student, data team ansehen' }).click();
    await expect(page.getByText('Nur verifizierte Studierende')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Zurück zu Stellenangebote' })).toBeVisible();
    await axe(page);
  });

  test('events: German date in Berlin time; members-only entries have no badge', async ({ page }) => {
    await asStudent(page); await backend(page);
    await page.goto('/?stuora=events');
    await expect(page.getByText(/^Beginn: 14\.05\.2027, 18:30$/).first()).toBeVisible();
    await expect(page.getByText('Plätze: 20').first()).toBeVisible();
    await expect(page.getByText('Nur verifizierte Studierende')).toHaveCount(0);
  });

  test('error and retry, then the composer validates the date in German', async ({ page }) => {
    await asStudent(page);
    const api = await backend(page, true);
    await page.goto('/?stuora=trips');
    await expect(page.getByRole('alert').filter({ hasText: 'Ausflüge konnten nicht von GISMATE geladen werden' })).toBeVisible();
    api.recover();
    await page.getByRole('button', { name: 'Einträge erneut laden' }).click();
    await expect(page.getByText('Keine Ausflüge von Studierenden gefunden.')).toBeVisible();
    await page.getByRole('button', { name: 'Ausflug veröffentlichen' }).click();
    const start = page.getByLabel('Beginn in deiner Ortszeit (JJJJ-MM-TT HH:MM, z. B. 2027-05-14 18:30)', { exact: true });
    await expect(start).toBeVisible();
    await start.fill('2020-01-01 10:00');
    await page.getByRole('button', { name: 'Veröffentlichen', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'zukünftiges Startdatum' })).toBeVisible();
    await axe(page);
  });

  test('an impossible future trip date cannot roll over into March', async ({ page }) => {
    await asStudent(page);
    await backend(page);
    const writes: string[] = [];
    page.on('request', req => {
      if (req.method() === 'POST' && req.url().includes('/rpc/publish_student_activity')) writes.push(req.url());
    });
    await page.goto('/?stuora=trips');
    await expect(page.getByLabel('Einträge nach Stadt filtern')).toHaveValue('Berlin');
    await page.getByRole('button', { name: 'Ausflug veröffentlichen' }).click();
    await page.getByLabel(/^Beginn in deiner Ortszeit/).fill('2099-02-29 12:00');
    await page.getByRole('button', { name: 'Veröffentlichen', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'zukünftiges Startdatum' })).toBeVisible();
    expect(writes).toEqual([]);
  });
});

test.describe('English community', () => {
  test.use({ storageState: 'tests/web/storage-en.json', locale: 'en-GB' });
  test('the student-only badge shows for a verified-students job (it never did before)', async ({ page }) => {
    await asStudent(page); await backend(page);
    await page.goto('/?stuora=jobs');
    await expect(page.getByText('Verified students only').first()).toBeVisible();
    await expect(page.getByText('Workplace: Hybrid').first()).toBeVisible();
  });
});

test.describe('320px, German', () => {
  test.use({ storageState: de, locale: 'de-DE', viewport: { width: 320, height: 740 } });
  for (const route of ['jobs', 'events', 'trips']) {
    test(`${route} reflows without horizontal scrolling`, async ({ page }) => {
      await asStudent(page); await backend(page);
      await page.goto(`/?stuora=${route}`);
      await page.waitForLoadState('networkidle');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  }
});
