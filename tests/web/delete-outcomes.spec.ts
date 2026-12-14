import { expect, test, type Page } from '@playwright/test';
import { backend } from './account-fixtures';

// Account deletion failures never claim more than is known (Round 2). Each server outcome
// is shown in English and German. Local fixtures only (evidence class M): no real deletion.
const fresh = { cookies: [], origins: [] };
type Reply = { status: number; json?: Record<string, unknown>; abort?: boolean };
const d = (filesRemoved: number, filesUncertain: boolean) => ({ deletion: { filesRemoved, filesUncertain, accountDeleted: false } });

const cases: { name: string; reply: Reply; en: string; de: string }[] = [
  { name: 'password missing (reason)', reply: { status: 401, json: { code: 'REAUTH_REQUIRED', error: 'Enter your password to confirm', reason: 'missing' } },
    en: 'Enter your password to confirm it is you.', de: 'Gib dein Passwort ein, um zu bestätigen, dass du es bist.' },
  { name: 'password wrong (reason)', reply: { status: 401, json: { code: 'REAUTH_REQUIRED', error: 'That password did not work', reason: 'wrong' } },
    en: 'That password did not work. Please try again.', de: 'Das Passwort ist falsch. Bitte versuch es erneut.' },
  { name: 'password missing (legacy server)', reply: { status: 401, json: { code: 'REAUTH_REQUIRED', error: 'Enter your password to confirm' } },
    en: 'Enter your password to confirm it is you.', de: 'Gib dein Passwort ein, um zu bestätigen, dass du es bist.' },
  { name: 'no response', reply: { status: 0, abort: true },
    en: 'No response. Check whether your account still exists before trying again.', de: 'Keine Antwort. Prüfe vor einem erneuten Versuch, ob dein Konto noch besteht.' },
  { name: 'quota unavailable', reply: { status: 503, json: { code: 'QUOTA', error: 'Account deletion is temporarily unavailable' } },
    en: 'Account deletion is temporarily unavailable.', de: 'Das Löschen des Kontos ist vorübergehend nicht möglich.' },
  { name: 'storage listing failed, nothing removed', reply: { status: 503, json: { code: 'STORAGE', error: 'Could not list stored files; nothing was deleted', ...d(0, false) } },
    en: 'Your stored files could not be listed. Nothing was deleted.', de: 'Die gespeicherten Dateien konnten nicht aufgelistet werden. Es wurde nichts gelöscht.' },
  { name: 'storage remove failed (uncertain)', reply: { status: 503, json: { code: 'STORAGE', error: 'Could not remove stored files; your account was not deleted', ...d(0, true) } },
    en: 'Your account was not deleted. Some of your files may already have been removed. Please try again.', de: 'Dein Konto wurde nicht gelöscht. Einige deiner Dateien wurden möglicherweise schon entfernt. Bitte versuch es erneut.' },
  { name: 'storage limit', reply: { status: 503, json: { code: 'STORAGE_LIMIT', error: 'Too many stored files; contact support', ...d(0, false) } },
    en: 'Too many stored files. Please contact support.', de: 'Zu viele gespeicherte Dateien. Bitte kontaktiere den Support.' },
  { name: 'confirmed partial removal', reply: { status: 503, json: { code: 'AUTH', error: 'Files were removed but the account could not be deleted; retry', ...d(3, false) } },
    en: 'Some of your files were removed, but your account was not deleted. Please try again.', de: 'Einige deiner Dateien wurden entfernt, aber dein Konto wurde nicht gelöscht. Bitte versuch es erneut.' },
  { name: 'account delete failed, nothing removed', reply: { status: 503, json: { code: 'ACCOUNT_DELETE_FAILED', error: 'The account could not be deleted and no files were removed; retry', ...d(0, false) } },
    en: 'Your account could not be deleted. Nothing was removed. Please try again.', de: 'Dein Konto konnte nicht gelöscht werden. Es wurde nichts entfernt. Bitte versuch es erneut.' },
  { name: 'legacy partial text (may be false)', reply: { status: 503, json: { code: 'AUTH', error: 'Files were removed but the account could not be deleted; retry' } },
    en: 'Your account was not deleted. Some of your files may already have been removed. Please try again.', de: 'Dein Konto wurde nicht gelöscht. Einige deiner Dateien wurden möglicherweise schon entfernt. Bitte versuch es erneut.' },
  { name: '200 without ok is not success', reply: { status: 200, json: { removedObjects: 0 } },
    en: 'Account deletion is temporarily unavailable.', de: 'Das Löschen des Kontos ist vorübergehend nicht möglich.' },
];

async function openDeletion(page: Page, language: 'en' | 'de', reply: Reply) {
  await backend(page);
  await page.route('**/functions/v1/delete-account', route => reply.abort
    ? route.abort('connectionreset')
    : route.fulfill({ status: reply.status, json: reply.json }));
  await page.goto('/');
  await page.getByText(language === 'de' ? 'Ich' : 'You', { exact: true }).first().click();
  await page.getByLabel(language === 'de' ? 'E-Mail' : 'Email', { exact: true }).fill('alice@gisma-student.com');
  await page.getByLabel(language === 'de' ? 'Passwort' : 'Password', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: language === 'de' ? 'Anmelden' : 'Sign in', exact: true }).click();
  await page.getByLabel(language === 'de' ? 'Anzeigename' : 'Display name').fill('Alice Student');
  await page.getByLabel(language === 'de' ? 'Stadt' : 'City', { exact: true }).fill('Aachen');
  await page.getByRole('button', { name: language === 'de' ? 'Profil erstellen' : 'Create profile', exact: true }).click();
  await page.getByRole('button', { name: language === 'de' ? 'Konto löschen' : 'Delete account' }).click();
  await page.getByLabel(language === 'de' ? 'Passwort zur Bestätigung der Löschung' : 'Password to confirm deletion').fill('correct horse battery');
  await page.getByLabel(language === 'de' ? 'Bestätigungssatz' : 'Confirmation phrase').fill(language === 'de' ? 'MEIN KONTO LÖSCHEN' : 'DELETE MY ACCOUNT');
  await page.getByRole('button', { name: language === 'de' ? 'Endgültig löschen' : 'Permanently delete' }).click();
}

for (const language of ['en', 'de'] as const) {
  test.describe(`deletion outcomes (${language})`, () => {
    test.use({ storageState: language === 'de' ? fresh : 'tests/web/storage-en.json', locale: language === 'de' ? 'de-DE' : 'en-GB' });
    for (const c of cases) {
      test(c.name, async ({ page }) => {
        await openDeletion(page, language, c.reply);
        await expect(page.getByRole('alert')).toHaveText(language === 'de' ? c.de : c.en);
        // Still signed in: a failure never signs the student out as if deleted.
        await expect(page.getByRole('button', { name: language === 'de' ? 'Konto löschen' : 'Delete account' }).or(page.getByRole('button', { name: language === 'de' ? 'Endgültig löschen' : 'Permanently delete' }))).toBeVisible();
      });
    }
  });
}
