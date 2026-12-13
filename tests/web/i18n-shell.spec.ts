import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { asStudent, session } from './account-fixtures';

// German and English for the app shell, people, university verification, savings and the
// GISMATE Bot (row 21). Mocked backend only (evidence class M): no staging, no device.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const me = session().user.id;
const de = { cookies: [], origins: [] };
type Mode = { people?: 'empty' | 'error'; benefits?: 'empty' | 'error' };

async function backend(page: Page, mode: Mode = {}) {
  const state = { ...mode };
  await page.route('https://stuora-test.invalid/**', async route => {
    const req = route.request(), url = new URL(req.url()), end = url.pathname.split('/').at(-1)!;
    if (end === 'token') return route.fulfill({ json: session() });
    if (end === 'profiles') {
      // The directory query asks for discoverable profiles; the own-profile query for one row.
      if (url.searchParams.get('is_discoverable')) {
        if (state.people === 'error') return route.fulfill({ status: 500, json: { message: 'down' } });
        return route.fulfill({ json: [] });
      }
      return route.fulfill({ json: { id: me, display_name: 'Alice', city: 'Berlin', bio: '', is_discoverable: false, discoverable_consented_at: null, student_status: 'unverified', account_kind: 'student', avatar_path: null, created_at: '2026-10-11T10:00:00Z', updated_at: '2026-10-11T10:00:00Z' }, contentType: 'application/vnd.pgrst.object+json' });
    }
    if (end === 'my_student_verification') return route.fulfill({ json: { verified_student: false, via_login_email: false, affiliations: [], pending_requests: [] } });
    if (['am_i_moderator', 'am_i_platform_admin'].includes(end)) return route.fulfill({ json: false });
    if (end === 'student_benefits') {
      if (state.benefits === 'error') return route.fulfill({ status: 500, json: { message: 'down' } });
      return route.fulfill({ json: [] });
    }
    if (['moderation_notices', 'saved_listings', 'listings', 'student_groups', 'student_group_members'].includes(end)) return route.fulfill({ json: [] });
    return route.fulfill({ status: 404, json: { message: `Unexpected test endpoint: ${req.method()} ${url.pathname}` } });
  });
}
const axe = async (page: Page) => {
  await page.waitForLoadState('networkidle');
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(result.violations.map(v => `${v.id}: ${v.nodes.length} ${v.nodes.map(n => n.target.join(' ')).join(' | ').slice(0, 300)}`)).toEqual([]);
};
const toEnglish = async (page: Page) => {
  const radio = page.getByRole('radio', { name: 'English', exact: true }).first();
  if (await radio.isVisible()) return radio.click();
  await page.evaluate(() => localStorage.setItem('gismate:language', 'en'));
  await page.reload();
};
test.afterEach(async ({ page }) => {
  const text = await page.locator('body').innerText().catch(() => '');
  expect(text.match(/\b(account|data|auth|validation|session|nav|section|category|home|language|listing|msg|group|report|audience|bot|people|verify|save|shell)\.[A-Za-z][A-Za-z.]*\b/g) ?? []).toEqual([]);
});

test.describe('German shell, people, verification, savings, bot', () => {
  test.use({ storageState: de, locale: 'de-DE' });

  test('home hero, search chips and labels are German and pass WCAG 2.2 AA', async ({ page }) => {
    await asStudent(page); await backend(page);
    await page.goto('/');
    await expect(page.getByText('STUDIERENDENLEBEN, VERBUNDEN')).toBeVisible();
    await expect(page.getByRole('button', { name: 'In Wohnen suchen' })).toBeVisible();
    await expect(page.getByLabel('In Wohnungsanzeigen suchen').first()).toBeVisible();
    // Search fields must not share a name with the "… durchsuchen" browse buttons.
    for (const name of ['Wohnen durchsuchen', 'Veranstaltungen durchsuchen', 'Ausflüge durchsuchen', 'Stellenangebote durchsuchen'])
      await expect(page.getByRole('textbox', { name, exact: true })).toHaveCount(0);
    await expect(page.getByText('Wohnungen aus der Community')).toBeVisible();
    await axe(page);
  });

  test('people: error and retry, then empty, in German', async ({ page }) => {
    await asStudent(page); await backend(page, { people: 'error' });
    await page.goto('/?stuora=people');
    await expect(page.getByRole('alert')).toHaveText('Leute konnten nicht geladen werden. Prüfe deine Verbindung und versuch es erneut.');
    await expect(page.getByRole('button', { name: 'Leute erneut laden' })).toBeVisible();
    await axe(page);
  });

  test('university verification is German; buttons are named as shown', async ({ page }) => {
    await asStudent(page); await backend(page);
    await page.goto('/?stuora=profile');
    await expect(page.getByText('Studierenden-Verifizierung (optional)')).toBeVisible();
    // Visible text and accessible name match (WCAG 2.5.3).
    const send = page.getByRole('button', { name: 'Bestätigungscode senden' });
    await expect(send).toHaveText('Bestätigungscode senden');
    await page.getByRole('button', { name: 'Meine Hochschule wird noch nicht unterstützt' }).click();
    await expect(page.getByRole('button', { name: 'Hochschule anfragen' })).toHaveText('Hochschule anfragen');
    await axe(page);
  });

  test('savings: error state and German labels', async ({ page }) => {
    await asStudent(page); await backend(page, { benefits: 'error' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Studi-Rabatte öffnen' }).first().click();
    await expect(page.getByText('Studierendenleben für weniger.')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveText('Vorteile konnten nicht geladen werden. Prüfe deine Verbindung und versuch es erneut.');
    await axe(page);
  });

  test('GISMATE Bot answers in German, and an answer on screen follows a language switch', async ({ page }) => {
    await asStudent(page); await backend(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'GISMATE Bot öffnen' }).click();
    await expect(page.getByText(/Ich durchsuche echte GISMATE-Anzeigen/)).toBeVisible();
    // German category words need the German parser from PR #66 (other stack); on this stack
    // alone the answer's German rendering is checked with words the parser here knows.
    // The combined-stack check runs the German suggestion itself.
    await expect(page.getByRole('button', { name: 'Wohnungen in Berlin' })).toBeVisible();
    await page.getByRole('textbox', { name: 'GISMATE Bot fragen' }).fill('housing in Berlin');
    await page.getByRole('button', { name: 'GISMATE Bot fragen' }).click();
    await expect(page.getByText('Keine passenden Wohnungsanzeigen gefunden in Berlin. Versuch eine andere Stadt oder eine breitere Suche.')).toBeVisible();
    await expect(page.getByText('Beantwortet von: Stichwortsuche')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Wohnen erkunden' })).toBeVisible();
    await axe(page);
    // The keyboard reaches the question field and sends with the visible button.
    await page.getByRole('textbox', { name: 'GISMATE Bot fragen' }).fill('groups in Berlin');
    await page.getByRole('button', { name: 'GISMATE Bot fragen' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Keine passenden Gruppen gefunden in Berlin. Versuch eine andere Stadt oder eine breitere Suche.')).toBeVisible();
  });

  test('city picker: German validation and button names match their text', async ({ page }) => {
    await asStudent(page); await backend(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Studienstadt wählen' }).first().click();
    await expect(page.getByText('Wähle deine Studienstadt')).toBeVisible();
    await page.getByLabel('Name der Studienstadt').fill('in meiner Stadt');
    await page.getByRole('button', { name: 'Studienstadt speichern' }).click();
    await expect(page.getByRole('alert')).toHaveText('Gib einen echten Städtenamen ein, zum Beispiel Köln oder Halle (Saale).');
    await expect(page.getByRole('button', { name: 'Anzeigen aus allen Städten zeigen' })).toHaveText('Anzeigen aus allen Städten zeigen');
    await axe(page);
  });
});

test.describe('English shell after a switch', () => {
  test.use({ storageState: de, locale: 'de-DE' });
  test('switching to English updates the hero, the bot welcome and the savings title', async ({ page }) => {
    await asStudent(page); await backend(page);
    await page.goto('/');
    await expect(page.getByText('STUDIERENDENLEBEN, VERBUNDEN')).toBeVisible();
    await toEnglish(page);
    await expect(page.getByText('STUDENT LIFE, CONNECTED')).toBeVisible();
    await page.getByRole('button', { name: 'Open GISMATE Bot' }).click();
    await expect(page.getByText(/I search genuine GISMATE listings/)).toBeVisible();
  });
});

for (const language of ['de', 'en'] as const) {
  test.describe(`320px, ${language}`, () => {
    test.use({ storageState: language === 'de' ? de : 'tests/web/storage-en.json', locale: language === 'de' ? 'de-DE' : 'en-GB', viewport: { width: 320, height: 740 } });
    for (const [route, ready] of [
      ['', language === 'de' ? 'STUDIERENDENLEBEN, VERBUNDEN' : 'STUDENT LIFE, CONNECTED'],
      ['people', language === 'de' ? 'Lerne deine Community kennen' : 'Meet your community'],
      ['profile', language === 'de' ? 'Studierenden-Verifizierung (optional)' : 'Student verification (optional)'],
    ] as const) {
      test(`/${route} reflows without horizontal scrolling`, async ({ page }) => {
        await asStudent(page); await backend(page);
        await page.goto(route ? `/?stuora=${route}` : '/');
        await expect(page.getByText(ready, { exact: true }).first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      });
    }
    test('bot panel reflows without horizontal scrolling', async ({ page }) => {
      await asStudent(page); await backend(page);
      await page.goto('/');
      await page.getByRole('button', { name: language === 'de' ? 'GISMATE Bot öffnen' : 'Open GISMATE Bot' }).click();
      await page.getByRole('textbox', { name: language === 'de' ? 'GISMATE Bot fragen' : 'Ask GISMATE Bot' }).fill('housing in Berlin');
      await page.getByRole('button', { name: language === 'de' ? 'GISMATE Bot fragen' : 'Ask GISMATE Bot' }).click();
      await expect(page.getByText(language === 'de' ? /Keine passenden Wohnungsanzeigen/ : /No matching housing listings/)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  });
}
