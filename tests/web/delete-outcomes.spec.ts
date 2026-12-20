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
    en: 'We got no clear answer. Right now your account still exists, but the deletion may still be running, and some of your files may already be gone. Wait a few minutes, then check again.',
    de: 'Wir haben keine eindeutige Antwort erhalten. Im Moment besteht dein Konto noch, aber die Löschung läuft möglicherweise noch, und einige deiner Dateien sind vielleicht schon weg. Warte ein paar Minuten und prüfe es dann erneut.' },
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
    en: 'We got no clear answer. Right now your account still exists, but the deletion may still be running, and some of your files may already be gone. Wait a few minutes, then check again.',
    de: 'Wir haben keine eindeutige Antwort erhalten. Im Moment besteht dein Konto noch, aber die Löschung läuft möglicherweise noch, und einige deiner Dateien sind vielleicht schon weg. Warte ein paar Minuten und prüfe es dann erneut.' },
  { name: 'server could not tell', reply: { status: 503, json: { code: 'ACCOUNT_UNCONFIRMED', error: 'x', deletion: { filesRemoved: 1, filesUncertain: false, accountDeleted: null } } },
    en: 'We got no clear answer. Right now your account still exists, but the deletion may still be running, and some of your files may already be gone. Wait a few minutes, then check again.',
    de: 'Wir haben keine eindeutige Antwort erhalten. Im Moment besteht dein Konto noch, aber die Löschung läuft möglicherweise noch, und einige deiner Dateien sind vielleicht schon weg. Warte ein paar Minuten und prüfe es dann erneut.' },
];

async function openDeletion(page: Page, language: 'en' | 'de', reply: Reply, onSent: () => Promise<void> = async () => {}, after: () => Promise<void> = async () => {}) {
  await backend(page);
  await after();
  await page.route('**/functions/v1/delete-account', async route => {
    if (route.request().method() === 'POST') await onSent();
    return reply.abort ? route.abort('connectionreset') : route.fulfill({ status: reply.status, json: reply.json });
  });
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

// The sign-in service's answer about the account: what the app may claim depends only on this.
type State = 'exists' | 'gone' | 'session-ended' | 'down';
async function accountIs(page: Page, state: () => State) {
  await page.route('**/auth/v1/user', route => {
    const now = state();
    if (now === 'exists') return route.fallback();
    if (now === 'down') return route.abort('connectionreset');
    return route.fulfill({ status: 403, json: now === 'gone'
      ? { code: 403, error_code: 'user_not_found', msg: 'User from sub claim in JWT does not exist' }
      : { code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' } });
  });
}
const me = '00000000-0000-0000-0000-000000000001', other = '00000000-0000-0000-0000-000000000002';
const seed = (page: Page) => page.evaluate(([a, b]) => { for (const id of [a, b]) { localStorage.setItem('arrival-guide:v1:' + id, '{}'); localStorage.setItem('funding:' + id + ':x', '1'); } }, [me, other]);
const left = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(k => /arrival-guide|funding:/.test(k)).sort());
const OTHERS = ['arrival-guide:v1:' + other, 'funding:' + other + ':x'];
const lost: Reply = { status: 0, abort: true };

test.describe('deletion with an uncertain outcome', () => {
  test.use({ storageState: 'tests/web/storage-en.json', locale: 'en-GB' });

  test('the account was deleted but the answer was lost: confirmed, cleaned, signed out', async ({ page }) => {
    await page.addInitScript(([a, b]) => { for (const id of [a, b]) { localStorage.setItem('arrival-guide:v1:' + id, '{}'); localStorage.setItem('funding:' + id + ':x', '1'); } }, [me, other]);
    let sent = false;
    await openWith(page, lost, () => { sent = true; }, () => sent ? 'gone' : 'exists');
    await expect(page.getByRole('alert')).toHaveText('Your account has been deleted.');
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    expect(await left(page)).toEqual(OTHERS);
  });

  test('nobody can tell: no claim, still signed in, and "Check again" resolves it without deleting twice', async ({ page }) => {
    let state: State = 'exists', requests = 0;
    await openWith(page, lost, () => { requests++; state = 'down'; }, () => state);
    await expect(page.getByRole('alert')).toHaveText('We could not confirm whether your account was deleted. Check again before you try to delete it once more.');
    await seed(page);
    await page.getByRole('button', { name: 'Check again' }).click();
    await expect(page.getByRole('alert')).toHaveText(/could not confirm/);
    expect(await left(page)).toEqual(['arrival-guide:v1:' + me, 'arrival-guide:v1:' + other, 'funding:' + me + ':x', 'funding:' + other + ':x']);
    state = 'gone';
    await page.getByRole('button', { name: 'Check again' }).click();
    await expect(page.getByRole('alert')).toHaveText('Your account has been deleted.');
    expect(await left(page)).toEqual(OTHERS); expect(requests).toBe(1);
  });

  test('an ended session proves nothing: the app says it does not know', async ({ page }) => {
    let state: State = 'exists';
    await openWith(page, lost, () => { state = 'session-ended'; }, () => state);
    await expect(page.getByRole('alert').first()).toHaveText(/could not confirm whether your account was deleted/);
    await expect(page.getByText('Your account has been deleted', { exact: false })).toHaveCount(0);
  });

  test('a second try after an unnoticed deletion is refused by the server and recognised', async ({ page }) => {
    let state: State = 'exists';
    await openWith(page, { status: 401, json: { code: 'AUTH', error: 'Invalid user session' } }, () => { state = 'gone'; }, () => state);
    await expect(page.getByRole('alert')).toHaveText('Your account has been deleted.');
  });

  test('deleted, but the device refuses to forget: both facts are shown', async ({ page }) => {
    await openWith(page, { status: 200, json: { ok: true } }, async () => {
      await page.evaluate(id => { localStorage.setItem('funding:' + id + ':x', '1'); const real = Storage.prototype.removeItem;
        Storage.prototype.removeItem = function (k: string) { if (k.startsWith('funding:')) throw new Error('blocked'); return real.call(this, k); }; }, me);
    }, () => 'exists');
    await expect(page.getByRole('alert')).toHaveText('Your account has been deleted, but not everything could be removed from this device. Clear the stored data of this app or website.');
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  });

  test('another account signs in on the same device meanwhile: its session and data stay', async ({ page }) => {
    await openWith(page, { status: 200, json: { ok: true } }, async () => {
      await seed(page);
      await page.evaluate(id => { const key = Object.keys(localStorage).find(k => /auth-token$/.test(k) || /"access_token"/.test(localStorage.getItem(k) ?? ''))!;
        const s = JSON.parse(localStorage.getItem(key)!); s.user.id = id; localStorage.setItem(key, JSON.stringify(s)); }, other);
    }, () => 'exists');
    await expect.poll(() => left(page)).toEqual(OTHERS);
    expect(await page.evaluate(id => Object.values(localStorage).some(v => /access_token/.test(String(v)) && String(v).includes(id)), other)).toBe(true);
  });
});

/** Signs in, sends the deletion; `onSent` runs when the server receives it, before its answer. */
async function openWith(page: Page, reply: Reply, onSent: () => void | Promise<void>, state: () => State) {
  await openDeletion(page, 'en', reply, async () => { await onSent(); }, () => accountIs(page, state));
}
