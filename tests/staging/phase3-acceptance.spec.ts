// Phase 3 multi-user acceptance on GISMATE STAGING (QA preview only), for one approved run.
//   QA_RUN=<run id> npx playwright test -c playwright.staging.config.ts
// Inputs (git-ignored, 0600, created only for an APPROVED run):
//   .local/qa-accounts-<run>.json  { run, accounts: [{ key, id, email, password }] }  (never printed)
//   .local/<run>-ledger.json       { run, resources: [{ type, id, owner, kind?, query? }] }
// Creates no accounts. Sessions stay inside each page; page.evaluate returns only statuses, ids
// and counts. Results: .local/<run>-results.json (no credentials, tokens or emails).
//
// Evidence rules:
//   * An EMPTY result counts as isolation evidence only if the request SUCCEEDED (2xx) and a
//     positive control on the same endpoint, by an account that should see the row, returned it.
//     A 401/403/5xx or a network failure is never "isolated"; it fails the test.
//   * A refusal (e.g. sending while blocked) must be a 4xx and must leave no row behind.
//   * After deletion, sign-in is attempted for EVERY account and must be refused (HTTP 400,
//     no session stored).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { countIfOk, loginRefused, ok2xx, resultIds } from './evidence';

test.describe.configure({ mode: 'serial' });
const RUN = process.env.QA_RUN ?? '';
if (!/^[a-z0-9]{4,16}$/.test(RUN)) throw new Error('Set QA_RUN to the approved run id');
const manifestPath = `.local/qa-accounts-${RUN}.json`, ledgerPath = `.local/${RUN}-ledger.json`;
if (!existsSync(manifestPath) || !existsSync(ledgerPath)) throw new Error(`Missing manifest or ledger for run ${RUN}`);
type Account = { key: string; id: string; email: string; password: string };
type Resource = { type: string; id: string; owner: string; kind?: string; query?: string };
const manifest: { run: string; accounts: Account[] } = JSON.parse(readFileSync(manifestPath, 'utf8'));
const ledger: { run: string; resources: Resource[] } = JSON.parse(readFileSync(ledgerPath, 'utf8'));
if (manifest.run !== RUN || ledger.run !== RUN) throw new Error('Manifest or ledger belongs to another run');
const KEYS = ['member_a', 'member_b', 'member_c', 'moderator', 'employer_applicant', 'employer_approved'] as const;
const acct = (key: string) => { const a = manifest.accounts.find(x => x.key === key); if (!a) throw new Error(`manifest lacks ${key}`); return a; };
const resource = (pred: (r: Resource) => boolean, what: string) => { const r = ledger.resources.find(pred); if (!r) throw new Error(`ledger lacks ${what}`); return r; };
const ITEM = resource(r => r.type === 'listing' && r.owner === 'member_a' && r.kind === 'marketplace', 'member A marketplace listing (kind "marketplace", with "query")');
const JOB = resource(r => r.type === 'listing' && r.owner === 'member_a' && r.kind === 'job', 'member A pending job (kind "job")');
const GROUP = resource(r => r.type === 'student_group' && r.owner === 'member_a', 'member A group');
if (!ITEM.query) throw new Error('marketplace ledger entry needs "query" (words from its title) for the assistant positive control');

const SUPABASE = 'https://uptjcspizukpjcoayhtn.supabase.co';
const PUBLISHABLE = 'sb_publishable_9uh4CcS6so8z4pXqmQ1Q5w_23tbv5Az';
const STORAGE_KEY = 'sb-uptjcspizukpjcoayhtn-auth-token';
const results: Record<string, unknown> = { run: RUN, started: new Date().toISOString(), tests: {} };
const record = (id: string, ok: boolean, evidence: unknown) => { (results.tests as Record<string, unknown>)[id] = { outcome: ok ? 'PASS' : 'FAIL', evidence }; };
const save = () => writeFileSync(`.local/${RUN}-results.json`, JSON.stringify(results, null, 2), { mode: 0o600 });
const contexts: Record<string, { context: BrowserContext; page: Page }> = {};

async function openAccountTab(page: Page) {
  await page.goto('/');
  await page.getByText('You', { exact: true }).first().click();
}
/** Fills a credential field; on failure rethrows WITHOUT the value. */
async function fillSecret(page: Page, label: string, value: string, who: string) {
  try { await page.getByLabel(label, { exact: true }).fill(value); }
  catch { throw new Error(`could not fill "${label}" for ${who}`); }
}
/** Signs in through the app's own form in a fresh, isolated context. */
async function signIn(browser: Browser, key: string) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await openAccountTab(page);
  const a = acct(key);
  await page.getByLabel('Email', { exact: true }).fill(a.email);
  await fillSecret(page, 'Password', a.password, key);
  const auth = page.waitForResponse(r => r.request().method() === 'POST' && r.url().startsWith(`${SUPABASE}/auth/v1/token?grant_type=password`), { timeout: 30_000 });
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const status = (await auth).status();
  expect(status, `sign-in status for ${key}`).toBe(200);
  await expect(page.getByText('Your GISMATE Passport')).toBeVisible({ timeout: 30_000 });
  const who = await page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null')?.user?.id ?? null, STORAGE_KEY);
  expect(who, `signed in as ${key}`).toBe(a.id);
  contexts[key] = { context, page };
}
/** One API call with the account's own session, run inside its page. Returns status + data only. */
async function api(key: string, method: string, path: string, body?: unknown) {
  return contexts[key].page.evaluate(async ({ method, path, body, base, apikey, storageKey }) => {
    const s = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (!s?.access_token) return { status: -1, data: 'no session' };
    try {
      const headers: Record<string, string> = { apikey, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' };
      // Prefer is PostgREST-specific and not allowed by the Edge Function CORS policy.
      if (path.startsWith('/rest/v1/')) headers.Prefer = 'return=representation';
      const r = await fetch(base + path, { method, headers,
        body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await r.text(); let data: unknown = null; try { data = text ? JSON.parse(text) : null; } catch { data = 'non-JSON'; }
      return { status: r.status, data };
    } catch { return { status: -2, data: 'network error' }; }
  }, { method, path, body, base: SUPABASE, apikey: PUBLISHABLE, storageKey: STORAGE_KEY });
}

test.afterAll(async () => { results.finished = new Date().toISOString(); save(); for (const c of Object.values(contexts)) await c.context.close().catch(() => undefined); });

test('AUTH-3: all six QA accounts sign in through the normal form, each in its own context', async ({ browser }) => {
  for (const key of KEYS) await signIn(browser, key);
  record('AUTH-3', true, { signedIn: Object.keys(contexts) });
});

test('ISO-1: pending job hidden from B and C (successful queries); owner A sees it; marketplace item visible to all', async () => {
  const owner = await api('member_a', 'GET', `/rest/v1/listings?select=id&id=eq.${JOB.id}`);
  const evidence: Record<string, unknown> = { ownerStatus: owner.status, ownerJobRows: countIfOk(owner) };
  let ok = countIfOk(owner) === 1;                                  // positive control: the row exists and is readable
  for (const key of ['member_b', 'member_c']) {
    const job = await api(key, 'GET', `/rest/v1/listings?select=id&id=eq.${JOB.id}`);
    const item = await api(key, 'GET', `/rest/v1/listings?select=id&id=eq.${ITEM.id}`);
    evidence[key] = { jobStatus: job.status, jobRows: countIfOk(job), itemStatus: item.status, itemRows: countIfOk(item) };
    ok = ok && countIfOk(job) === 0 && countIfOk(item) === 1;       // empty only counts with 2xx + same-endpoint control
  }
  record('ISO-1', ok, evidence);
  expect(ok, JSON.stringify(evidence)).toBe(true);
});

test('AI-1: the assistant never returns the pending job to B; returns it to A; returns the marketplace item to B', async () => {
  const forB = await api('member_b', 'POST', '/functions/v1/stuora-assistant', { query: 'Jobs in Berlin', selectedCity: 'Berlin' });
  const forA = await api('member_a', 'POST', '/functions/v1/stuora-assistant', { query: 'Jobs in Berlin', selectedCity: 'Berlin' });
  const item = await api('member_b', 'POST', '/functions/v1/stuora-assistant', { query: `"${ITEM.query}" in Berlin`, selectedCity: 'Berlin' });
  const b = resultIds(forB), a = resultIds(forA), i = resultIds(item);
  const evidence = { bStatus: forB.status, bIds: b, aStatus: forA.status, aIds: a, itemStatus: item.status, itemIds: i };
  const ok = b !== null && !b.includes(JOB.id) && a !== null && a.includes(JOB.id) && i !== null && i.includes(ITEM.id);
  record('AI-1', ok, evidence);
  expect(ok, JSON.stringify(evidence)).toBe(true);
});

test('MSG-1/2/3: B messages A; C cannot read (successful query); block refuses and stores nothing; unblock restores', async () => {
  const start = await api('member_b', 'POST', '/rest/v1/rpc/start_listing_conversation', { p_listing_id: ITEM.id });
  expect(ok2xx(start.status), `start conversation status ${start.status}`).toBe(true);
  const conversation = String(start.data);
  ledger.resources.push({ type: 'conversation', id: conversation, owner: 'member_b' });
  writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2), { mode: 0o600 });     // record before anything else can fail
  const send = (text: string) => api('member_b', 'POST', '/rest/v1/messages', { conversation_id: conversation, sender_id: acct('member_b').id, body: text });
  const count = (key: string) => api(key, 'GET', `/rest/v1/messages?select=id&conversation_id=eq.${conversation}`);
  const m1 = await send(`QA test ${RUN} message 1`);
  const aSees = await count('member_a'), bSees = await count('member_b'), cSees = await count('member_c');
  const block = await api('member_a', 'POST', '/rest/v1/rpc/set_conversation_block', { p_conversation: conversation, p_block: true });
  const blocked = await send(`QA test ${RUN} message while blocked`);
  const afterBlock = await count('member_a');
  const unblock = await api('member_a', 'POST', '/rest/v1/rpc/set_conversation_block', { p_conversation: conversation, p_block: false });
  const m2 = await send(`QA test ${RUN} message after unblock`);
  const afterUnblock = await count('member_a');
  const evidence = { start: start.status, first: m1.status, aRows: countIfOk(aSees), bRows: countIfOk(bSees), cStatus: cSees.status, cRows: countIfOk(cSees),
    block: block.status, sendWhileBlocked: blocked.status, rowsAfterBlockedSend: countIfOk(afterBlock), unblock: unblock.status, afterUnblock: m2.status, rowsAfterUnblock: countIfOk(afterUnblock) };
  const ok = m1.status === 201 && countIfOk(aSees) === 1 && countIfOk(bSees) === 1 && countIfOk(cSees) === 0
    && ok2xx(block.status) && blocked.status >= 400 && blocked.status < 500 && countIfOk(afterBlock) === 1
    && ok2xx(unblock.status) && m2.status === 201 && countIfOk(afterUnblock) === 2;
  record('MSG-1-3', ok, evidence);
  expect(ok, JSON.stringify(evidence)).toBe(true);
});

test('GROUP-1: B joins and posts; owner A and B read the post; non-member C reads nothing (successful queries)', async () => {
  const join = await api('member_b', 'POST', '/rest/v1/student_group_members', { group_id: GROUP.id, user_id: acct('member_b').id });
  const post = await api('member_b', 'POST', '/rest/v1/rpc/send_student_group_message', { p_group_id: GROUP.id, p_body: `QA test ${RUN} group post` });
  const read = (key: string) => api(key, 'GET', `/rest/v1/student_group_messages?select=id&group_id=eq.${GROUP.id}`);
  const a = await read('member_a'), b = await read('member_b'), c = await read('member_c');
  const members = (key: string) => api(key, 'GET', `/rest/v1/student_group_members?select=user_id&group_id=eq.${GROUP.id}`);
  const bMembers = await members('member_b'), cMembers = await members('member_c');
  const evidence = { join: join.status, post: post.status, ownerRows: countIfOk(a), memberRows: countIfOk(b), nonMemberStatus: c.status, nonMemberPostRows: countIfOk(c),
    memberListStatus: bMembers.status, memberListRows: countIfOk(bMembers),
    nonMemberMemberListStatus: cMembers.status, nonMemberMemberRows: countIfOk(cMembers) };
  const ok = join.status === 201 && ok2xx(post.status) && countIfOk(a) === 1 && countIfOk(b) === 1
    && countIfOk(c) === 0 && (countIfOk(bMembers) ?? 0) > 0 && countIfOk(cMembers) === 0;
  record('GROUP-1', ok, evidence);
  expect(ok, JSON.stringify(evidence)).toBe(true);
});

test('DATA-1/2: each export succeeds, contains the account itself, and no other QA account\'s id or email', async () => {
  for (const key of ['member_a', 'member_b'] as const) {
    const ex = await api(key, 'POST', '/rest/v1/rpc/export_my_data', {});
    const text = ok2xx(ex.status) ? JSON.stringify(ex.data) : '';
    const others = manifest.accounts.filter(x => x.key !== key);
    const evidence = { status: ex.status, ownId: text.includes(acct(key).id),
      otherIds: others.filter(o => text.includes(o.id)).map(o => o.key), otherEmails: others.filter(o => text.includes(o.email)).length };
    // An export holds the account's own rows. It may reference a listing id, but never another
    // account's id or email.
    const ok = ok2xx(ex.status) && evidence.ownId && evidence.otherIds.length === 0 && evidence.otherEmails === 0;
    record(`DATA-${key}`, ok, evidence);
    expect(ok, JSON.stringify(evidence)).toBe(true);
  }
});

// A real deletion whose answer never reaches the app, on a device that also holds data of member B.
// The request goes to the server; only the answer is thrown away. No server reply is invented.
async function deleteWithLostAnswerOnSharedDevice(): Promise<number> {
  const { page } = contexts.member_c, c = acct('member_c').id, b = acct('member_b').id, endpoint = `${SUPABASE}/functions/v1/delete-account`;
  await openAccountTab(page);
  expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null')?.user?.id ?? null, STORAGE_KEY), 'Only member C may be deleted here').toBe(c);
  await page.evaluate(ids => { for (const id of ids) { localStorage.setItem('arrival-guide:v1:' + id, '{}'); localStorage.setItem('funding:' + id + ':qa', '1'); } }, [c, b]);
  const entries = (id: string) => page.evaluate(i => Object.keys(localStorage).filter(k => k.includes(i)).length, id);
  let status = 0, sent = 0, confirmed = false;
  await page.route(endpoint, async route => {
    if (route.request().method() !== 'POST') return route.continue();
    sent++;
    const answer = await route.fetch({ timeout: 60_000 });
    status = answer.status(); confirmed = (await answer.json().catch(() => null))?.ok === true;
    await route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Delete account' }).click();
  await fillSecret(page, 'Password to confirm deletion', acct('member_c').password, 'member_c');
  await page.getByLabel('Confirmation phrase', { exact: true }).fill('DELETE MY ACCOUNT');
  await page.getByRole('button', { name: 'Permanently delete' }).click();
  const told = await page.getByText('Your account has been deleted.', { exact: true }).first().waitFor({ timeout: 60_000 }).then(() => true, () => false);
  await page.unroute(endpoint);
  const session = await page.evaluate(k => localStorage.getItem(k) !== null, STORAGE_KEY);
  const lost = { serverStatus: status, serverConfirmed: confirmed, requestsSent: sent, appSaysDeleted: told, sessionLeft: session };
  const lostOk = status === 200 && confirmed && sent === 1 && told && !session;
  record('DATA-3-lost', lostOk, lost);
  const own = await entries(c), others = await entries(b);
  // The next person on this device signs in and is only that person.
  await page.getByLabel('Email', { exact: true }).fill(acct('member_b').email);
  await fillSecret(page, 'Password', acct('member_b').password, 'member_b');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Your GISMATE Passport')).toBeVisible({ timeout: 30_000 });
  const who = await page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null')?.user?.id ?? null, STORAGE_KEY);
  const shared = { entriesOfDeletedAccount: own, entriesOfOtherAccount: others, nextPersonIsMemberB: who === b, deletedAccountLeftAfterSignIn: await entries(c) };
  const sharedOk = own === 0 && others >= 2 && who === b && shared.deletedAccountLeftAfterSignIn === 0;
  record('DATA-3-shared', sharedOk, shared);
  save();
  expect(lostOk && sharedOk, JSON.stringify({ lost, shared })).toBe(true);
  return status;
}

test('DATA-3: every QA account deletes itself through the normal form; sign-in is then refused for EVERY account', async ({ browser }) => {
  test.setTimeout(360_000); // Six real deletions and six separate sign-in attempts.
  const deleted: Record<string, number> = { member_c: await deleteWithLostAnswerOnSharedDevice() };
  for (const key of ['employer_applicant', 'employer_approved', 'moderator', 'member_b', 'member_a']) {
    const { page } = contexts[key];
    await openAccountTab(page);
    await page.getByRole('button', { name: 'Delete account' }).click();
    await fillSecret(page, 'Password to confirm deletion', acct(key).password, key);
    await page.getByLabel('Confirmation phrase', { exact: true }).fill('DELETE MY ACCOUNT');
    const identity = await page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null')?.user?.id ?? null, STORAGE_KEY);
    expect(identity, 'Only the current QA account may be deleted').toBe(acct(key).id);
    const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url() === `${SUPABASE}/functions/v1/delete-account`, { timeout: 30_000 });
    await page.getByRole('button', { name: 'Permanently delete' }).click();
    const deletion = await response;
    deleted[key] = deletion.status();
    expect(deleted[key], `delete status for ${key}`).toBe(200);
    expect((await deletion.json())?.ok).toBe(true);
  }
  record('DATA-3-delete', true, { deleteStatuses: deleted });
  save();
  const refused: Record<string, { status: number; session: boolean; invalidLogin: boolean }> = {};
  for (const key of KEYS) {
    const probe = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const p = await probe.newPage();
    await openAccountTab(p);
    await p.getByLabel('Email', { exact: true }).fill(acct(key).email);
    await fillSecret(p, 'Password', acct(key).password, key);
    const login = p.waitForResponse(r => r.request().method() === 'POST' && r.url().startsWith(`${SUPABASE}/auth/v1/token?grant_type=password`), { timeout: 30_000 });
    await p.getByRole('button', { name: 'Sign in', exact: true }).click();
    const denied = await login;
    const status = denied.status();
    const body: unknown = await denied.json().catch(() => null);
    const session = await p.evaluate(k => localStorage.getItem(k) !== null, STORAGE_KEY);
    refused[key] = { status, session, invalidLogin: loginRefused(status, body, session) };
    await probe.close();
  }
  const ok = KEYS.every(key => deleted[key] === 200 && refused[key]?.invalidLogin);
  record('DATA-3', ok, { deleteStatuses: deleted, signInAfterDeletion: refused });
  expect(ok, JSON.stringify({ deleted, refused })).toBe(true);
});
