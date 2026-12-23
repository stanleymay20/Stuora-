import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { asStudent, backend, openStaffArea } from './account-fixtures';

// German for the arrival guide, funding, sign-in gate, administration and moderation (register row 21),
// with axe WCAG 2.2 AA, 320px reflow and the error/fallback states. Mocked backend (evidence class M).
// Facts (addresses, e-mail, amounts, dates, URLs) must stay identical in both languages.
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const de = { cookies: [], origins: [] };
const axe = async (page: Page, include?: string) => {
  await page.waitForLoadState('networkidle');
  const builder = new AxeBuilder({ page }).withTags(TAGS);
  const result = await (include ? builder.include(include) : builder).analyze();
  expect(result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(' | ').slice(0, 300)}`)).toEqual([]);
};
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
test.afterEach(async ({ page }) => {
  const text = await page.locator('body').innerText().catch(() => '');
  expect(text.match(/\b(arrival|funding|admin|mod|employer|gate|external|known)\.[a-z][A-Za-z.]*\b/g) ?? []).toEqual([]);
});

const request = { id: 'req-1', requester_id: 'student-a', institution_name: 'Beispiel Hochschule', country_code: 'DE', email_domain: 'stud.beispiel-hs.de',
  website: 'https://www.beispiel-hs.de', status: 'pending', review_note: null, reviewed_by: null, reviewed_at: null, created_at: '2026-12-09T09:00:00Z' };
const report = { id: 'r1', created_at: '2026-11-24T10:00:00Z', reason: 'spam', details: 'Doppelt gepostet', status: 'open', target_kind: 'listing',
  listing_id: 'l1', group_message_id: null, message_id: null, reported_user_id: null, content_snapshot: 'Spam-Anzeige', prior_reports: 2,
  decision: null, decision_reason: null, decided_at: null };
const activity = { id: 'a1', kind: 'event', title: 'Karriere-Q&A', description: 'Auf dem Campus', city: 'Berlin', owner_id: 'o1',
  created_at: '2026-11-24T10:00:00Z', details: { venue_name: 'Studierendenzentrum', capacity: 30 } };

test.describe('German', () => {
  test.use({ storageState: de, locale: 'de-DE' });

  test('sign-in gate is German for signed-out visitors', async ({ page }) => {
    await backend(page);
    await page.goto('/?stuora=housing');
    const gate = page.getByTestId('student-catalogue-gate');
    await expect(gate.getByText('Für GISMATE-Mitglieder')).toBeVisible();
    await expect(gate.getByRole('button', { name: 'Anmelden zum Stöbern' })).toBeVisible();
  });

  test('arrival guide: German guidance, unchanged facts, date validation, axe', async ({ page }) => {
    await backend(page); await asStudent(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Meine ersten 30 Tage', exact: true }).click();
    await expect(page.getByText('Deine Checkliste zur Ankunft')).toBeVisible();
    await page.getByRole('button', { name: 'Campus Berlin' }).click();
    await expect(page.getByText('Gib im VBB deinen Startpunkt und dieses Ziel ein: Donaustraße 42, 12043 Berlin')).toBeVisible();
    await page.getByRole('button', { name: 'Ich komme nicht weiter' }).nth(1).click();
    await expect(page.getByText(/Leitfaden von GISMA \(Januar 2024\) nennt .* potsdam\.reception@gisma\.com/)).toBeVisible();
    await page.getByLabel('Ankunftsdatum', { exact: true }).fill('2026-02-31');
    await page.getByRole('button', { name: 'Ankunftsdatum speichern' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Gib ein gültiges Datum im Format JJJJ-MM-TT ein.' })).toBeVisible();
    await axe(page);
  });

  test('funding: German text keeps the exact amounts and deadlines', async ({ page }) => {
    await backend(page); await asStudent(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Studi-Rabatte öffnen' }).click();
    await page.getByRole('button', { name: 'Stipendien und Förderungen ansehen' }).click();
    await expect(page.getByText('Stipendium der Friedrich-Ebert-Stiftung', { exact: true })).toBeVisible();
    // Figures as verified on fes.de on 14 Dec 2026 (docs/GISMATE_SOURCE_REGISTER.md).
    const terms = page.getByText(/^992 € im Monat plus Krankenversicherung/);
    for (const fact of ['255 €', '633 € brutto', '30. November', '31. Mai', 'unter drei Semestern'])
      await expect(terms).toContainText(fact);
    await expect(terms).not.toContainText('400 €');
    await page.getByRole('button', { name: 'Als beworben markieren' }).first().click();
    await expect(page.getByText('Mein Status: Beworben')).toBeVisible();
  });

  test('administration: German labels and validation; server text still shown as sent', async ({ page }) => {
    await asStudent(page, 'owner@example.test'); await backend(page);
    await page.route('**/rest/v1/rpc/am_i_platform_admin', route => route.fulfill({ json: true }));
    await page.route('**/rest/v1/rpc/admin_list_institution_requests', route => route.fulfill({ json: [request] }));
    await page.route('**/rest/v1/rpc/admin_review_institution_request', route => route.fulfill({ status: 400, json: { code: 'P0001', message: 'Domain already listed' } }));
    await page.goto('/');
    await page.getByText('Ich', { exact: true }).click();
    await openStaffArea(page);
    const panel = page.getByTestId('admin-panel');
    await expect(panel.getByRole('heading', { name: 'GISMATE-Verwaltung' })).toBeVisible();
    await panel.getByRole('button', { name: 'Freigeben' }).click();
    await expect(panel.getByText('Schreib eine Notiz mit mindestens 5 Zeichen.')).toBeVisible();
    await panel.getByLabel('Notiz für Beispiel Hochschule').fill('IT-Seiten geprüft.');
    await panel.getByRole('radiogroup', { name: 'Regel für stud.beispiel-hs.de' }).getByRole('radio', { name: 'Nur Studierende' }).click();
    await panel.getByRole('button', { name: 'Freigeben' }).click();
    await expect(panel.getByText('Domain already listed')).toBeVisible();
    await axe(page, '[data-testid="admin-panel"]');
  });

  test('moderation: German reasons, kinds and outcomes; axe', async ({ page }) => {
    await asStudent(page, 'moderator@stuora-staff.example'); await backend(page);
    await page.route('**/rest/v1/rpc/am_i_moderator', route => route.fulfill({ json: true }));
    await page.route('**/rest/v1/rpc/moderation_queue', route => route.fulfill({ json: [report] }));
    await page.route('**/rest/v1/rpc/list_pending_student_activities', route => route.fulfill({ json: [activity] }));
    await page.route('**/rest/v1/rpc/review_student_activity', route => route.fulfill({ status: 204, body: '' }));
    await page.goto('/');
    await page.getByText('Ich', { exact: true }).click();
    await openStaffArea(page);
    const queue = page.getByTestId('moderation-queue');
    await expect(queue.getByText(/^Anzeige · Spam · .* · 2 frühere Meldung\(en\)$/)).toBeVisible();
    await expect(queue.getByRole('button', { name: 'Konto sperren' })).toBeVisible();
    const review = page.getByTestId('activity-review-queue');
    await expect(review.getByText('Ort: Studierendenzentrum')).toBeVisible();
    await review.getByRole('button', { name: 'Karriere-Q&A freigeben' }).click();
    await expect(review.getByText('Schreib eine Begründung mit mindestens 10 Zeichen. Die betroffene Person sieht sie.')).toBeVisible();
    await review.getByLabel('Begründung zur Entscheidung über Karriere-Q&A').fill('Veranstalter und Ort unabhängig bestätigt.');
    await review.getByRole('button', { name: 'Karriere-Q&A freigeben' }).click();
    await expect(review.getByText('Freigegeben. Studierende sehen es jetzt.')).toBeVisible();
    await axe(page, '[data-testid="moderation-queue"]');
  });
});

test.describe('320px, German', () => {
  test.use({ storageState: de, locale: 'de-DE', viewport: { width: 320, height: 740 } });
  test('arrival guide and funding reflow without horizontal scrolling', async ({ page }) => {
    await backend(page); await asStudent(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Meine ersten 30 Tage', exact: true }).click();
    await page.getByRole('button', { name: 'Campus Potsdam' }).click();
    await noOverflow(page);
    await page.getByRole('button', { name: 'Studi-Rabatte öffnen' }).click();
    await page.getByRole('button', { name: 'Stipendien und Förderungen ansehen' }).click();
    await expect(page.getByText('Stipendium der Friedrich-Ebert-Stiftung', { exact: true })).toBeVisible();
    await noOverflow(page);
  });
});
