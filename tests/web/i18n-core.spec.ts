import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { asStudent, session } from './account-fixtures';

// German and English for listings, messaging and groups (evidence row 21, criterion 2):
// loading, empty, error and retry states, validation, labels for keyboard and screen-reader
// users, WCAG 2.2 AA in German, and 320px layouts in both languages. Mocked backend only:
// this is not staging or device evidence.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const me = session().user.id;
const other = '00000000-0000-0000-0000-000000000002';
const listingId = '00000000-0000-0000-0000-000000000101';
const conversationId = '00000000-0000-0000-0000-000000000201';
const groupId = '00000000-0000-0000-0000-000000000301';
const de = { cookies: [], origins: [] };

type Mode = { listings?: 'empty' | 'one' | 'error' | 'slow'; conversations?: 'empty' | 'one' | 'error'; groups?: 'empty' | 'one' | 'error' };
const listing = {
  id: listingId, owner_id: other, kind: 'housing', status: 'active', audience: 'members', title: 'Room near campus',
  description: 'Quiet furnished room.', city: 'Berlin', price_cents: 62000, currency: 'EUR',
  created_at: '2026-10-11T10:00:00Z', updated_at: '2026-10-11T10:00:00Z',
  housing_details: { listing_id: listingId, housing_type: 'wg', furnished: true, bills_included: true }, marketplace_details: null, listing_media: [],
};
const group = { id: groupId, owner_id: other, name: 'Physics study circle', description: '', city: 'Berlin', topic: 'University', audience: 'members', created_at: '2026-10-11T10:00:00Z', updated_at: '2026-10-11T10:00:00Z' };

async function backend(page: Page, mode: Mode) {
  const state = { ...mode };
  // An 'error' mode keeps failing (other parts of the page may ask too) until recover().
  await page.route('https://stuora-test.invalid/**', async route => {
    const req = route.request(), url = new URL(req.url()), end = url.pathname.split('/').at(-1)!;
    const get = req.method() === 'GET';
    if (end === 'token') return route.fulfill({ json: session() });
    if (end === 'profiles') return route.fulfill({ json: { id: me, display_name: 'Alice', city: 'Berlin', bio: '', is_discoverable: false, discoverable_consented_at: null, student_status: 'unverified', account_kind: 'student', avatar_path: null, created_at: '2026-10-11T10:00:00Z', updated_at: '2026-10-11T10:00:00Z' }, contentType: 'application/vnd.pgrst.object+json' });
    if (end === 'my_student_verification') return route.fulfill({ json: { verified_student: false, via_login_email: false, affiliations: [], pending_requests: [] } });
    if (['am_i_moderator', 'am_i_platform_admin'].includes(end)) return route.fulfill({ json: false });
    if (['student_benefits', 'moderation_notices', 'saved_listings'].includes(end) && get) return route.fulfill({ json: [] });
    if (end === 'listings' && get) {
      if (state.listings === 'error') return route.fulfill({ status: 500, json: { message: 'down' } });
      if (state.listings === 'slow') { await new Promise(r => setTimeout(r, 1500)); return route.fulfill({ json: [] }); }
      return route.fulfill({ json: state.listings === 'one' ? [listing] : [] });
    }
    if (end === 'conversations' && get) {
      if (state.conversations === 'error') return route.fulfill({ status: 500, json: { message: 'down' } });
      return route.fulfill({ json: state.conversations === 'one' ? [{ id: conversationId, title: 'Listing: Room near campus', created_at: '2026-10-11T10:00:00Z' }] : [] });
    }
    if (end === 'messages' && get) return route.fulfill({ json: [{ id: '00000000-0000-0000-0000-000000000401', conversation_id: conversationId, sender_id: other, body: 'Hi, is the room still free?', created_at: '2026-10-11T18:05:00Z' }] });
    if (end === 'conversation_safety_state') return route.fulfill({ json: { closed: false, blocked_by_me: false, other_member_left: false } });
    if (end === 'student_groups' && get) {
      if (state.groups === 'error') return route.fulfill({ status: 500, json: { message: 'down' } });
      return route.fulfill({ json: state.groups === 'one' ? [group] : [] });
    }
    if (['student_group_members', 'student_group_messages', 'student_group_bans'].includes(end) && get) return route.fulfill({ json: [] });
    return route.fulfill({ status: 404, json: { message: `Unexpected test endpoint: ${req.method()} ${url.pathname}` } });
  });
  return { recover: () => { for (const k of ['listings', 'conversations', 'groups'] as const) if (state[k] === 'error') state[k] = 'empty'; } };
}
const axe = async (page: Page) => {
  await page.waitForLoadState('networkidle');
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(result.violations.map(v => `${v.id}: ${v.nodes.length} ${v.nodes.map(n => n.target.join(' ') + ' ' + n.failureSummary?.replace(/\s+/g, ' ')).join(' | ').slice(0, 600)}`)).toEqual([]);
};
// The visible switch sits in the desktop header and on Home/Explore/You on phones (PR #69).
// Where it is not on screen, the remembered choice changes the language the same way.
const toEnglish = async (page: Page) => {
  const radio = page.getByRole('radio', { name: 'English', exact: true }).first();
  if (await radio.isVisible()) return radio.click();
  await page.evaluate(() => localStorage.setItem('gismate:language', 'en'));
  await page.reload();
};

// A message key rendered as text (e.g. "listing.loadFailed") means a missed t() call.
test.afterEach(async ({ page }) => {
  const text = await page.locator('body').innerText().catch(() => '');
  expect(text.match(/\b(account|data|auth|validation|session|nav|section|category|home|language|listing|msg|group|report|audience)\.[A-Za-z][A-Za-z.]*\b/g) ?? []).toEqual([]);
});

test.describe('German listings', () => {
  test.use({ storageState: de, locale: 'de-DE' });

  test('empty, error and retry states are German, follow a language switch, and pass WCAG 2.2 AA', async ({ page }) => {
    await asStudent(page);
    const api = await backend(page, { listings: 'error' });
    await page.goto('/?stuora=housing');
    // Let the debounced city filter (from the profile) finish loading too, so the retry
    // button is the next request.
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500);
    await expect(page.getByRole('alert')).toHaveText('Anzeigen konnten nicht geladen werden. Prüfe deine Verbindung und versuch es erneut.');
    api.recover();
    await page.getByRole('button', { name: 'Anzeigen erneut laden' }).click();
    await expect(page.getByText('Keine Wohnungsanzeigen gefunden.')).toBeVisible();
    // The profile city counts as a filter, so the filtered empty message applies.
    await expect(page.getByText(/Keine echten Anzeigen passen zu diesen Filtern/)).toBeVisible();
    await axe(page);
    await toEnglish(page);
    await expect(page.getByText('No housing listings found.')).toBeVisible();
  });

  test('loading state is announced in German', async ({ page }) => {
    await asStudent(page);
    await backend(page, { listings: 'slow' });
    await page.goto('/?stuora=housing');
    await expect(page.getByLabel('Anzeigen werden geladen')).toBeVisible();
    await expect(page.getByText('Keine Wohnungsanzeigen gefunden.')).toBeVisible();
  });

  test('a listing shows German labels, German price format and German report reasons; the content stays as written', async ({ page }) => {
    await asStudent(page);
    await backend(page, { listings: 'one' });
    await page.goto('/?stuora=housing');
    await page.getByRole('button', { name: 'Room near campus ansehen' }).click();
    await expect(page.getByText('620 € / Monat').first()).toBeVisible();
    await expect(page.getByText('WG-Zimmer · Möbliert · Nebenkosten inklusive')).toBeVisible();
    // User content is never translated.
    await expect(page.getByText('Quiet furnished room.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Anbieter:in anschreiben' })).toBeVisible();
    await axe(page);
    await page.getByRole('button', { name: 'Anzeige melden' }).click();
    await expect(page.getByText('An GISMATE melden')).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Betrug oder Abzocke' })).toBeVisible();
    await axe(page);
  });

  test('the create form validates in German and every choice is named as it is shown', async ({ page }) => {
    await asStudent(page);
    await backend(page, { listings: 'empty' });
    await page.goto('/?stuora=create-housing');
    await expect(page.getByText('Wohnungsanzeige veröffentlichen')).toBeVisible();
    for (const name of ['Zimmer', 'WG-Zimmer', 'Wohnung', 'Zwischenmiete']) await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    // Raw values (e.g. "wg") are no longer used as accessible names.
    await expect(page.getByRole('button', { name: 'wg', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Anzeige veröffentlichen' }).click();
    await expect(page.getByRole('alert')).toHaveText('Der Titel muss zwischen 3 und 140 Zeichen lang sein.');
    await axe(page);
    await toEnglish(page);
    await page.getByRole('button', { name: 'Publish listing' }).click();
    await expect(page.getByRole('alert')).toHaveText('Title must be between 3 and 140 characters.');
  });
});

test.describe('German messages', () => {
  test.use({ storageState: de, locale: 'de-DE' });

  test('empty, error and retry states are German and pass WCAG 2.2 AA', async ({ page }) => {
    await asStudent(page);
    const api = await backend(page, { conversations: 'error' });
    await page.goto('/?stuora=messages');
    await expect(page.getByRole('alert')).toHaveText('Unterhaltungen konnten nicht geladen werden. Prüfe deine Verbindung und versuch es erneut.');
    api.recover();
    await page.getByRole('button', { name: 'Unterhaltungen erneut laden' }).click();
    await expect(page.getByText('Noch keine Unterhaltungen')).toBeVisible();
    await axe(page);
  });

  test('a conversation is German around the content, with German dates and times', async ({ page }) => {
    await asStudent(page);
    await backend(page, { conversations: 'one' });
    await page.goto('/?stuora=messages');
    await page.getByRole('button', { name: 'Unterhaltung Listing: Room near campus öffnen' }).click();
    await expect(page.getByText('Hi, is the room still free?')).toBeVisible();
    await expect(page.getByText('Nur ihr beide könnt das lesen.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Diese Person blockieren' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Diese Nachricht melden' })).toBeVisible();
    await expect(page.getByLabel('Nachricht', { exact: true })).toHaveAttribute('placeholder', 'Schreib eine Nachricht…');
    // de-DE date (11.10.2026) where a list is visible; time always in 24-hour form.
    if ((page.viewportSize()?.width ?? 0) >= 760) await expect(page.getByText('11.10.2026')).toBeVisible();
    await expect(page.getByText(/^\d{2}:\d{2}$/).first()).toBeVisible();
    await axe(page);
  });
});

test.describe('German groups', () => {
  test.use({ storageState: de, locale: 'de-DE' });

  test('error, retry and empty states are German, and topics are translated while their values stay unchanged', async ({ page }) => {
    await asStudent(page);
    const api = await backend(page, { groups: 'error' });
    await page.goto('/?stuora=groups');
    await expect(page.getByRole('alert')).toHaveText('Gruppen konnten nicht geladen werden. Bitte versuch es erneut.');
    api.recover();
    await page.getByRole('button', { name: 'Gruppen erneut laden' }).click();
    await expect(page.getByText('Keine Studierendengruppen gefunden.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nach Thema filtern: Hochschule' })).toBeVisible();
    await axe(page);
  });

  test('a group card and detail show the German topic; the create form validates in German', async ({ page }) => {
    await asStudent(page);
    await backend(page, { groups: 'one' });
    await page.goto('/?stuora=groups');
    await expect(page.getByText('Hochschule · Berlin')).toBeVisible();
    await page.getByRole('button', { name: 'Gruppe Physics study circle öffnen' }).click();
    await expect(page.getByText('Die Gruppe hat noch keine Beschreibung.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Gruppe beitreten' })).toBeVisible();
    await axe(page);
    await page.getByRole('button', { name: 'Zurück zu allen Gruppen' }).click();
    await page.getByRole('button', { name: 'Gruppe gründen' }).click();
    await page.getByRole('button', { name: 'Gruppe veröffentlichen' }).click();
    await expect(page.getByRole('alert')).toHaveText('Gib einen Gruppennamen und eine Stadt an.');
    await axe(page);
  });
});

// 320 CSS px (WCAG 1.4.10 reflow): no horizontal scrolling in either language. German words
// are longer, so German is the harder case.
for (const language of ['de', 'en'] as const) {
  test.describe(`320px, ${language}`, () => {
    test.use({ storageState: language === 'de' ? de : 'tests/web/storage-en.json', locale: language === 'de' ? 'de-DE' : 'en-GB', viewport: { width: 320, height: 740 } });
    for (const [route, mode, ready] of [
      ['housing', { listings: 'one' }, language === 'de' ? 'Verfügbare Anzeigen' : 'Available listings'],
      ['create-housing', {}, language === 'de' ? 'Wohnungsanzeige veröffentlichen' : 'Publish housing listing'],
      ['messages', { conversations: 'one' }, language === 'de' ? 'Nachrichten' : 'Messages'],
      ['groups', { groups: 'one' }, language === 'de' ? 'Studierendengruppen' : 'Student Groups'],
    ] as const) {
      test(`${route} reflows without horizontal scrolling`, async ({ page }) => {
        await asStudent(page);
        await backend(page, mode as Mode);
        await page.goto(`/?stuora=${route}`);
        await expect(page.getByText(ready, { exact: true }).first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
      });
    }
  });
}
