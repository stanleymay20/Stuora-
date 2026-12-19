import { expect, test, type Page } from '@playwright/test';
import { asStudent, session } from './account-fixtures';

// Combined-stack check (integration branch only): the German parser from #66 together with
// the German interface from #77. Mocked backend (evidence class M).
const fresh = { cookies: [], origins: [] };
async function backend(page: Page) {
  const me = session().user.id;
  await page.route('https://stuora-test.invalid/**', async route => {
    const url = new URL(route.request().url()), end = url.pathname.split('/').at(-1)!;
    if (end === 'token') return route.fulfill({ json: session() });
    if (end === 'profiles') return route.fulfill({ json: { id: me, display_name: 'Alice', city: 'Berlin', bio: '', is_discoverable: false, discoverable_consented_at: null, student_status: 'unverified', account_kind: 'student', avatar_path: null, created_at: '2026-10-11T10:00:00Z', updated_at: '2026-10-11T10:00:00Z' }, contentType: 'application/vnd.pgrst.object+json' });
    if (end === 'my_student_verification') return route.fulfill({ json: { verified_student: false, via_login_email: false, affiliations: [], pending_requests: [] } });
    if (['am_i_moderator', 'am_i_platform_admin'].includes(end)) return route.fulfill({ json: false });
    return route.fulfill({ json: [] });
  });
}
test.describe('German bot with the German parser', () => {
  test.use({ storageState: fresh, locale: 'de-DE' });
  test('the German suggestion finds housing, and a German trip answer names the destination', async ({ page }) => {
    await asStudent(page); await backend(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'GISMATE Bot öffnen' }).click();
    await page.getByRole('button', { name: 'Wohnungen in Berlin' }).click();
    await expect(page.getByText('Keine passenden Wohnungsanzeigen gefunden in Berlin. Versuch eine andere Stadt oder eine breitere Suche.')).toBeVisible();
    await page.getByRole('textbox', { name: 'GISMATE Bot fragen' }).fill('Reise von Berlin nach Prag');
    await page.getByRole('button', { name: 'GISMATE Bot fragen' }).click();
    await expect(page.getByText('Keine passenden Ausflüge gefunden von Berlin nach Prag. Versuch eine andere Stadt oder eine breitere Suche.')).toBeVisible();
  });
});
