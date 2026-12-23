import { expect, test, type Page } from '@playwright/test';
import { session } from './account-fixtures';

// Review of #154 (13:49), launch blocker: export and deletion state must belong to the signed-in account.
// A DIRECT switch A -> B (stored session replaced, tab visible again; the auth client announces B with no
// sign-out between) must never deliver A's export under B, nor keep A's password, phrase or unresolved
// deletion. Mocked backend: not live evidence.
const A = session().user;
const B = session('bob@gisma-student.com', '00000000-0000-0000-0000-00000000000b').user;
const subOf = (auth = '') => { try { return JSON.parse(Buffer.from(auth.replace(/^Bearer /, '').split('.')[1], 'base64url').toString()).sub; } catch { return ''; } };
const SECRET = 'A-PRIVATE-EXPORT-DATA';

async function world(page: Page, opts: { exportDelayMs?: number; deletion?: 'lost' } = {}) {
  const log = { exports: [] as string[], deletes: [] as string[] };
  await page.route('https://stuora-test.invalid/**', async route => {
    const req = route.request(), url = new URL(req.url()), end = url.pathname.split('/').at(-1)!;
    const who = subOf(req.headers()['authorization']);
    if (end === 'token') return route.fulfill({ json: req.postDataJSON()?.email === B.email ? session(B.email, B.id) : session() });
    if (end === 'logout') return route.fulfill({ status: 204 });
    if (end === 'user') return route.fulfill({ json: who === B.id ? B : A });
    if (end === 'profiles') return route.fulfill({ json: { id: who, display_name: who === B.id ? 'Bob' : 'Alice', city: 'Berlin', bio: '', is_discoverable: false, discoverable_consented_at: null, student_status: 'unverified', account_kind: 'student' }, contentType: 'application/vnd.pgrst.object+json' });
    if (end === 'my_student_verification') return route.fulfill({ json: { verified_student: false, via_login_email: false, affiliations: [], pending_requests: [] } });
    if (end === 'export_my_data') {
      log.exports.push(who);
      if (opts.exportDelayMs) await new Promise(r => setTimeout(r, opts.exportDelayMs));
      return route.fulfill({ json: { account: { id: who, email: who === B.id ? B.email : A.email, note: who === B.id ? 'B data' : SECRET } } }).catch(() => {});
    }
    if (end === 'delete-account') { log.deletes.push(who); return opts.deletion === 'lost' ? route.abort('connectionreset') : route.fulfill({ status: 503, json: { code: 'QUOTA', error: 'x' } }); }
    return route.fulfill({ json: [] });
  });
  return log;
}
async function signInAs(page: Page, email: string) {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
}
/** Direct switch: replace the stored session with B's and make the tab visible again (no sign-out). */
async function switchToB(page: Page) {
  await page.evaluate(value => localStorage.setItem('sb-stuora-test-auth-token', value), JSON.stringify(session(B.email, B.id)));
  for (const visible of [false, true]) await page.evaluate(v => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v ? 'visible' : 'hidden' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  }, visible);
  await expect(page.getByText(B.email).first()).toBeVisible({ timeout: 10_000 });
}

test('a slow export started by A is discarded after a direct switch to B: nothing downloaded', async ({ page }) => {
  const log = await world(page, { exportDelayMs: 2_500 });
  const downloads: string[] = [];
  page.on('download', async d => { downloads.push(d.suggestedFilename()); });
  await page.goto('/?stuora=profile'); await signInAs(page, A.email);
  await page.getByRole('button', { name: /Download my data/ }).click();
  await expect.poll(() => log.exports.length).toBe(1);
  await switchToB(page);
  await page.waitForTimeout(3_500);                          // A's export answer has arrived by now
  expect(log.exports).toEqual([A.id]);
  expect(downloads, 'A export must not be delivered under B').toEqual([]);
  await expect(page.getByText(SECRET)).toHaveCount(0);
  // B's own export still works.
  await page.getByRole('button', { name: /Download my data/ }).click();
  await expect.poll(() => downloads.length).toBe(1);
  expect(log.exports).toEqual([A.id, B.id]);
});

test('without a switch, the delayed export is still delivered to A (no regression)', async ({ page }) => {
  await world(page, { exportDelayMs: 1_500 });
  const downloads: string[] = [];
  page.on('download', d => { downloads.push(d.suggestedFilename()); });
  await page.goto('/?stuora=profile'); await signInAs(page, A.email);
  await page.getByRole('button', { name: /Download my data/ }).click();
  await expect.poll(() => downloads.length, { timeout: 10_000 }).toBe(1);
});

test('A typed password and phrase in the deletion form: a direct switch to B drops both', async ({ page }) => {
  const log = await world(page);
  await page.goto('/?stuora=profile'); await signInAs(page, A.email);
  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByLabel('Password to confirm deletion').fill('A-secret-password');
  await page.getByLabel('Confirmation phrase').fill('DELETE MY ACCOUNT');
  await switchToB(page);
  await expect(page.getByTestId('delete-account-form')).toHaveCount(0);
  await page.getByRole('button', { name: 'Delete account' }).click();
  await expect(page.getByLabel('Password to confirm deletion')).toHaveValue('');
  await expect(page.getByLabel('Confirmation phrase')).toHaveValue('');
  expect(log.deletes).toEqual([]);
});

test("A's unresolved deletion is not carried to B: no 'Check again' with A's token", async ({ page }) => {
  const log = await world(page, { deletion: 'lost' });
  // The sign-in service cannot answer either, so A's deletion stays unresolved.
  await page.route('**/auth/v1/user', route => subOf(route.request().headers()['authorization']) === B.id ? route.fulfill({ json: B }) : route.abort('connectionreset'));
  await page.goto('/?stuora=profile');
  await page.unroute('**/auth/v1/user');
  await page.route('**/auth/v1/user', route => route.fulfill({ json: subOf(route.request().headers()['authorization']) === B.id ? B : A }));
  await signInAs(page, A.email);
  await page.route('**/auth/v1/user', route => subOf(route.request().headers()['authorization']) === B.id ? route.fulfill({ json: B }) : route.abort('connectionreset'));
  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByLabel('Password to confirm deletion').fill('correct horse battery');
  await page.getByLabel('Confirmation phrase').fill('DELETE MY ACCOUNT');
  await page.getByRole('button', { name: 'Permanently delete' }).click();
  await expect(page.getByRole('button', { name: 'Check again' })).toBeVisible();
  expect(log.deletes).toEqual([A.id]);
  await switchToB(page);
  await expect(page.getByRole('button', { name: 'Check again' })).toHaveCount(0);
  await expect(page.getByTestId('delete-account-form')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();   // B stays signed in
  expect(log.deletes, 'no second deletion').toEqual([A.id]);
});

// Review of #161, F161-01: the switch happens while the ownership check itself is waiting. The stored session has
// expired, so reading it triggers a refresh; B signs in (another tab) before that refresh answers with A's session.
test('a switch to B while the ownership check is still waiting: A export is not delivered', async ({ page }) => {
  const log = await world(page);
  const downloads: string[] = [];
  page.on('download', d => { downloads.push(d.suggestedFilename()); });
  let refreshes = 0, releaseRefresh = () => {}, releaseExport = () => {};
  await page.route('**/auth/v1/token?grant_type=refresh_token', async route => {
    refreshes++;
    await new Promise<void>(r => { releaseRefresh = r; });
    return route.fulfill({ json: session() });
  });
  await page.route('**/rest/v1/rpc/export_my_data', async route => {
    log.exports.push(A.id);
    await new Promise<void>(r => { releaseExport = r; });
    return route.fulfill({ json: { account: { id: A.id, email: A.email, note: SECRET } } });
  });
  await page.goto('/?stuora=profile'); await signInAs(page, A.email);
  await page.getByRole('button', { name: /Download my data/ }).click();
  await expect.poll(() => log.exports.length).toBe(1);
  await page.evaluate(() => {
    const key = 'sb-stuora-test-auth-token', s = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) - 60 }));
  });
  releaseExport();
  await expect.poll(() => refreshes, 'the ownership check is waiting for the refresh').toBeGreaterThan(0);
  await page.evaluate(s => new BroadcastChannel('sb-stuora-test-auth-token').postMessage({ event: 'SIGNED_IN', session: s }), session(B.email, B.id));
  await expect(page.getByText(B.email).first()).toBeVisible();
  releaseRefresh();
  await page.waitForTimeout(1_500);
  expect(downloads, 'A export must not be delivered after B took over the screen').toEqual([]);
});
