import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { backend } from './account-fixtures';

// German and English from launch (evidence register row 21): device detection, the
// visible Deutsch | English switch, a remembered choice, <html lang>, Stanley's
// section names, and WCAG 2.2 AA in German.
const fresh = { cookies: [], origins: [] };
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.describe('German device, no stored choice', () => {
  test.use({ storageState: fresh, locale: 'de-DE' });
  test('starts in German with the professor\'s three sections, and passes WCAG 2.2 AA', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.getByRole('radio', { name: 'Deutsch', exact: true })).toBeChecked();
    await expect(page.getByText('Nach Kategorie stöbern')).toBeVisible();
    for (const name of ['Hochschule', 'Campusleben', 'Karriere & Marktplatz']) await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    for (const name of ['Wohnen', 'Stellenangebote', 'Veranstaltungen', 'Marktplatz', 'Gruppen', 'Ausflüge'])
      await expect(page.getByRole('button', { name: `${name} durchsuchen`, exact: true }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(result.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });
});

test.describe('English device, no stored choice', () => {
  test.use({ storageState: fresh, locale: 'en-GB' });
  test('starts in English', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('radio', { name: 'English', exact: true })).toBeChecked();
    await expect(page.getByText('Browse by category')).toBeVisible();
    await expect(page.getByText('Careers & Marketplace', { exact: true }).first()).toBeVisible();
  });
});

test.describe('switching', () => {
  test.use({ storageState: fresh, locale: 'en-GB' });
  test('the switch changes every navigation label and html lang at once, and the choice survives a reload', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('radio', { name: 'Deutsch', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.getByText('Nach Kategorie stöbern')).toBeVisible();
    await expect(page.getByText('Browse by category')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.getByRole('radio', { name: 'Deutsch', exact: true })).toBeChecked();
    await page.getByRole('radio', { name: 'English', exact: true }).click();
    await expect(page.getByText('Browse by category')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('gismate:language'))).toBe('en');
  });
});

// Authentication and account data in German (row 21, pass criterion 2). Same mocked backend
// as the English account tests; English behaviour is covered there, unchanged.
test.describe('German account flows', () => {
  test.use({ storageState: fresh, locale: 'de-DE' });
  // A message key rendered as text (e.g. "account.profileSaved") means a missed t() call.
  test.afterEach(async ({ page }) => {
    const text = await page.locator('body').innerText();
    expect(text.match(/\b(account|data|auth|validation|session|nav|section|category|home|language)\.[A-Za-z][A-Za-z.]*\b/g) ?? []).toEqual([]);
  });
  const openIch = async (page: import('@playwright/test').Page) => {
    await page.goto('/');
    await page.getByText('Ich', { exact: true }).first().click();
    await expect(page.getByText('Willkommen bei GISMATE', { exact: true })).toBeVisible();
  };

  test('sign-in form, validation and provider errors are German, and the form passes WCAG 2.2 AA', async ({ page }) => {
    await backend(page);
    await openIch(page);
    await expect(page.getByLabel('E-Mail', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Passwort', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('Gib eine gültige E-Mail-Adresse ein.');
    await page.getByLabel('E-Mail', { exact: true }).fill('alice@gisma-student.com');
    await page.getByLabel('Passwort', { exact: true }).fill('bad-password');
    await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('E-Mail oder Passwort stimmen nicht.');
    // The provider's own English text never reaches the screen.
    await expect(page.getByText('Invalid login credentials')).toHaveCount(0);
    const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(result.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });

  test('sign-up and password reset are German, with the anti-enumeration wording kept', async ({ page }) => {
    const api = await backend(page);
    await openIch(page);
    await page.getByRole('button', { name: 'Neu hier? Konto erstellen' }).click();
    await expect(page.getByText('GISMATE-Konto erstellen', { exact: true })).toBeVisible();
    await page.getByLabel('E-Mail', { exact: true }).fill('new@example.com');
    await page.getByLabel('Passwort', { exact: true }).fill('long-enough-password');
    await page.getByRole('button', { name: 'Konto erstellen', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('Bestätige, dass du mindestens 16 bist, und akzeptiere die Nutzungsbedingungen, um ein Konto zu erstellen.');
    await page.getByRole('checkbox', { name: 'Ich bin mindestens 16 Jahre alt' }).click();
    await page.getByRole('checkbox', { name: 'Ich akzeptiere die Nutzungsbedingungen und habe die Datenschutzhinweise gelesen' }).click();
    await page.getByRole('button', { name: 'Konto erstellen', exact: true }).click();
    await expect(page.getByText(/Sieh in dein Postfach und bestätige dein Konto/)).toBeVisible();
    await page.getByRole('button', { name: 'Passwort vergessen?' }).click();
    await page.getByRole('button', { name: 'Link zum Zurücksetzen senden' }).click();
    await expect(page.getByText('Falls zu dieser E-Mail ein Konto existiert, wurde ein Link zum Zurücksetzen des Passworts gesendet.')).toBeVisible();
    expect(api.recoveries()).toBe(1);
  });

  test('a message already on screen follows a language switch', async ({ page }) => {
    await backend(page);
    await openIch(page);
    await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('Gib eine gültige E-Mail-Adresse ein.');
    await page.getByRole('radio', { name: 'English', exact: true }).first().click();
    await expect(page.getByRole('alert')).toHaveText('Enter a valid email address.');
  });

  test('deletion asks for the German phrase, and the server still receives its own fixed phrase', async ({ page }) => {
    await backend(page);
    let body: Record<string, unknown> | null = null;
    const failures = [
      { status: 401, code: 'REAUTH_REQUIRED', error: 'That password did not work' },
      { status: 503, code: 'AUTH', error: 'Files were removed but the account could not be deleted; retry' },
      { status: 401, code: 'AUTH', error: 'Invalid user session' },
      { status: 429, code: 'RATE_LIMIT', error: 'Too many attempts. Try again in an hour.' },
      { status: 503, code: 'UNKNOWN', error: 'Unexpected backend detail' },
    ];
    await page.route('**/functions/v1/delete-account', route => {
      body = route.request().postDataJSON();
      const failure = failures.shift();
      return failure ? route.fulfill({ status: failure.status, json: failure }) : route.fulfill({ json: { ok: true } });
    });
    await openIch(page);
    await page.getByLabel('E-Mail', { exact: true }).fill('alice@gisma-student.com');
    await page.getByLabel('Passwort', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
    await expect(page.getByText('Dein GISMATE-Pass', { exact: true })).toBeVisible();
    await page.getByLabel('Anzeigename').fill('Alice Student');
    await page.getByLabel('Stadt', { exact: true }).fill('Aachen');
    await page.getByRole('button', { name: 'Profil erstellen', exact: true }).click();
    await expect(page.getByText('Dein Profil wurde gespeichert.')).toBeVisible();
    await page.getByRole('button', { name: 'Konto löschen' }).click();
    await expect(page.getByText('Tippe MEIN KONTO LÖSCHEN', { exact: true })).toBeVisible();
    await page.getByLabel('Passwort zur Bestätigung der Löschung').fill('correct horse battery');
    // The English phrase is not the German screen's phrase: refused locally, nothing sent.
    await page.getByLabel('Bestätigungssatz').fill('DELETE MY ACCOUNT');
    await page.getByRole('button', { name: 'Endgültig löschen' }).click();
    await expect(page.getByRole('alert')).toHaveText('Tippe MEIN KONTO LÖSCHEN, um zu bestätigen.');
    expect(body).toBeNull();
    const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(result.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    await page.getByLabel('Bestätigungssatz').fill('MEIN KONTO LÖSCHEN');
    await page.getByRole('button', { name: 'Endgültig löschen' }).click();
    await expect(page.getByRole('alert')).toHaveText('Das Passwort ist falsch. Bitte versuch es erneut.');
    await page.getByRole('radio', { name: 'English', exact: true }).first().click();
    await expect(page.getByRole('alert')).toHaveText('That password did not work. Please try again.');
    await page.getByRole('radio', { name: 'Deutsch', exact: true }).first().click();
    const retry = async () => {
      const field = page.getByLabel('Passwort zur Bestätigung der Löschung');
      await expect(field).toHaveValue('');
      await field.fill('correct horse battery');
      await page.getByRole('button', { name: 'Endgültig löschen' }).click();
    };
    for (const message of [
      'Dein Konto wurde nicht gelöscht. Einige deiner Dateien wurden möglicherweise schon entfernt. Bitte versuch es erneut.',
      'Deine Sitzung ist ungültig. Bitte melde dich erneut an.',
      'Zu viele Versuche. Bitte versuch es in einer Stunde erneut.',
      'Dein Konto konnte nicht gelöscht werden. Bitte versuch es erneut.',
    ]) {
      await retry();
      await expect(page.getByRole('alert')).toHaveText(message);
    }
    body = null;
    await retry();
    await expect.poll(() => body).not.toBeNull();
    expect(body).toEqual({ confirmation: 'DELETE MY ACCOUNT', password: 'correct horse battery' });
  });
});
