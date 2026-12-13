// Phase 3 run p3a1213 on staging: multi-user isolation, messaging, blocking, group privacy,
// exports, assistant isolation and account deletion through the normal application.
//   npx playwright test -c playwright.staging.config.ts
// Uses ONLY the existing manifest (.local/qa-accounts-p3a1213.json) and ledger; creates no
// accounts. Session tokens stay inside each page; page.evaluate returns ids and counts only.
// Results: .local/p3a1213-results.json (ids, statuses; no credentials, tokens or emails).
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });
type Account = { key: string; id: string; email: string; password: string };
const manifest: { run: string; accounts: Account[] } = JSON.parse(readFileSync('.local/qa-accounts-p3a1213.json', 'utf8'));
const ledger = JSON.parse(readFileSync('.local/p3a1213-ledger.json', 'utf8'));
const acct = (key: string) => manifest.accounts.find(a => a.key === key)!;
const ITEM = '761b533d-045b-4e34-a0ac-3e7883080b9a', JOB = '2c473379-4c6f-4bc1-81a6-f3d544fa5185', GROUP = '89bd9d53-674e-4c4c-88cb-e9e6b6459333';
const results: Record<string, unknown> = { run: manifest.run, started: new Date().toISOString(), tests: {} };
const record = (id: string, outcome: 'PASS' | 'FAIL', evidence: unknown) => { (results.tests as Record<string, unknown>)[id] = { outcome, evidence }; };
const save = () => writeFileSync('.local/p3a1213-results.json', JSON.stringify(results, null, 2), { mode: 0o600 });

const contexts: Record<string, { context: BrowserContext; page: Page }> = {};

/** The same route as the local fixtures: Home, then the "You" tab shows the sign-in form. */
async function openAccountTab(page: Page) {
  await page.goto('/');
  await page.getByText('You', { exact: true }).first().click();
}

/** Sign in through the app's own form in an isolated context. Never logs the password. */
async function signIn(browser: Browser, key: string) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await openAccountTab(page);
  const a = acct(key);
  await page.getByLabel('Email', { exact: true }).fill(a.email);
  try { await page.getByLabel('Password', { exact: true }).fill(a.password); }
  catch { throw new Error(`could not fill the password field for ${key}`); }   // never echo the value
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Your GISMATE Passport')).toBeVisible({ timeout: 30_000 });
  const who = await page.evaluate(() => JSON.parse(localStorage.getItem('sb-uptjcspizukpjcoayhtn-auth-token') || 'null')?.user?.id ?? null);
  expect(who, `signed in as ${key}`).toBe(a.id);
  contexts[key] = { context, page };
}

/** Runs one API call inside the account's page with its own session; returns status + data. */
async function api(key: string, method: string, path: string, body?: unknown) {
  return contexts[key].page.evaluate(async ({ method, path, body }) => {
    const s = JSON.parse(localStorage.getItem('sb-uptjcspizukpjcoayhtn-auth-token') || 'null');
    const r = await fetch('https://uptjcspizukpjcoayhtn.supabase.co' + path, { method,
      headers: { apikey: 'sb_publishable_9uh4CcS6so8z4pXqmQ1Q5w_23tbv5Az', Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text(); let data: unknown = null; try { data = text ? JSON.parse(text) : null; } catch { data = 'non-JSON'; }
    return { status: r.status, data };
  }, { method, path, body });
}
const rows = (r: { data: unknown }) => (Array.isArray(r.data) ? r.data : []) as Record<string, unknown>[];

test.afterAll(async () => { results.finished = new Date().toISOString(); save(); for (const c of Object.values(contexts)) await c.context.close().catch(() => undefined); });

test('AUTH: all six QA accounts sign in through the normal form, each in its own context', async ({ browser }) => {
  for (const key of ['member_a', 'member_b', 'member_c', 'moderator', 'employer_applicant', 'employer_approved']) await signIn(browser, key);
  record('AUTH-3', 'PASS', { signedIn: Object.keys(contexts) });
});

test('ISO-1: B and C cannot read A\'s pending job; both can read A\'s marketplace item (positive control)', async () => {
  for (const key of ['member_b', 'member_c']) {
    const job = await api(key, 'GET', `/rest/v1/listings?select=id&id=eq.${JOB}`);
    const item = await api(key, 'GET', `/rest/v1/listings?select=id&id=eq.${ITEM}`);
    const ok = job.status === 200 && rows(job).length === 0 && rows(item).length === 1;
    record(`ISO-1-${key}`, ok ? 'PASS' : 'FAIL', { pendingJobRows: rows(job).length, marketplaceRows: rows(item).length });
    expect(ok, `${key}: pending job hidden, marketplace visible`).toBe(true);
  }
});

test('AI-1: the assistant never shows B the pending job, and does show B the marketplace item', async () => {
  const jobs = await api('member_b', 'POST', '/functions/v1/stuora-assistant', { query: 'Jobs in Berlin', selectedCity: 'Berlin' });
  const ids = ((jobs.data as { results?: { id: string }[] })?.results ?? []).map(r => r.id);
  const items = await api('member_b', 'POST', '/functions/v1/stuora-assistant', { query: '"desk lamp" in Berlin', selectedCity: 'Berlin' });
  const itemIds = ((items.data as { results?: { id: string }[] })?.results ?? []).map(r => r.id);
  const ok = jobs.status === 200 && !ids.includes(JOB) && items.status === 200 && itemIds.includes(ITEM);
  record('AI-1', ok ? 'PASS' : 'FAIL', { jobsStatus: jobs.status, jobResultIds: ids, itemStatus: items.status, itemResultIds: itemIds });
  expect(ok).toBe(true);
});

let conversation = '';
test('MSG-1/2/3: B messages A; C cannot read; A blocks (B refused); A unblocks (B delivered)', async () => {
  const start = await api('member_b', 'POST', '/rest/v1/rpc/start_listing_conversation', { p_listing_id: ITEM });
  conversation = String(start.data);
  ledger.resources.push({ type: 'conversation', id: conversation, owner: 'member_b' });
  const send = (text: string) => api('member_b', 'POST', '/rest/v1/messages', { conversation_id: conversation, sender_id: acct('member_b').id, body: text });
  const m1 = await send('QA test p3a1213 message 1');
  const aSees = await api('member_a', 'GET', `/rest/v1/messages?select=id&conversation_id=eq.${conversation}`);
  const cSees = await api('member_c', 'GET', `/rest/v1/messages?select=id&conversation_id=eq.${conversation}`);
  const block = await api('member_a', 'POST', '/rest/v1/rpc/set_conversation_block', { p_conversation: conversation, p_block: true });
  const blocked = await send('QA test p3a1213 message while blocked');
  const unblock = await api('member_a', 'POST', '/rest/v1/rpc/set_conversation_block', { p_conversation: conversation, p_block: false });
  const m2 = await send('QA test p3a1213 message after unblock');
  const evidence = { start: start.status, firstMessage: m1.status, aRows: rows(aSees).length, cRows: rows(cSees).length,
    block: block.status, sendWhileBlocked: blocked.status, unblock: unblock.status, afterUnblock: m2.status };
  const ok = start.status === 200 && m1.status === 201 && rows(aSees).length === 1 && rows(cSees).length === 0
    && block.status === 200 && blocked.status >= 400 && unblock.status === 200 && m2.status === 201;
  record('MSG-1-3', ok ? 'PASS' : 'FAIL', evidence);
  expect(ok, JSON.stringify(evidence)).toBe(true);
});

test('GROUP-1: B joins A\'s group and posts; C (not a member) cannot read the posts', async () => {
  const join = await api('member_b', 'POST', '/rest/v1/student_group_members', { group_id: GROUP, user_id: acct('member_b').id });
  const post = await api('member_b', 'POST', '/rest/v1/rpc/send_student_group_message', { p_group_id: GROUP, p_body: 'QA test p3a1213 group post' });
  const aSees = await api('member_a', 'GET', `/rest/v1/student_group_messages?select=id&group_id=eq.${GROUP}`);
  const cSees = await api('member_c', 'GET', `/rest/v1/student_group_messages?select=id&group_id=eq.${GROUP}`);
  const cMembers = await api('member_c', 'GET', `/rest/v1/student_group_members?select=user_id&group_id=eq.${GROUP}`);
  const evidence = { join: join.status, post: post.status, ownerRows: rows(aSees).length, nonMemberPostRows: rows(cSees).length, nonMemberMemberRows: rows(cMembers).length };
  const ok = join.status === 201 && post.status === 200 && rows(aSees).length === 1 && rows(cSees).length === 0;
  record('GROUP-1', ok ? 'PASS' : 'FAIL', evidence);
  expect(ok, JSON.stringify(evidence)).toBe(true);
});

test('DATA-1/2: exports contain the account\'s own data and no other account\'s email', async () => {
  for (const [key, other] of [['member_a', 'member_b'], ['member_b', 'member_a']] as const) {
    const ex = await api(key, 'POST', '/rest/v1/rpc/export_my_data', {});
    const text = JSON.stringify(ex.data);
    const evidence = { status: ex.status, ownId: text.includes(acct(key).id), otherEmail: text.includes(acct(other).email),
      messagesSent: ((ex.data as { messages_sent?: unknown[] })?.messages_sent ?? []).length };
    const ok = ex.status === 200 && evidence.ownId && !evidence.otherEmail;
    record(`DATA-${key}`, ok ? 'PASS' : 'FAIL', evidence);
    expect(ok, JSON.stringify(evidence)).toBe(true);
  }
});

test('DATA-3: every QA account deletes itself through the normal "Delete account" form; sign-in then fails', async ({ browser }) => {
  writeFileSync('.local/p3a1213-ledger.json', JSON.stringify(ledger, null, 2), { mode: 0o600 });
  const outcomes: Record<string, string> = {};
  for (const key of ['member_c', 'employer_applicant', 'employer_approved', 'moderator', 'member_b', 'member_a']) {
    const { page } = contexts[key];
    await openAccountTab(page);
    await page.getByRole('button', { name: 'Delete account' }).click();
    try { await page.getByLabel('Password to confirm deletion').fill(acct(key).password); }
    catch { throw new Error(`could not fill the deletion password field for ${key}`); }
    await page.getByLabel('Confirmation phrase').fill('DELETE MY ACCOUNT');
    const response = page.waitForResponse(r => r.url().endsWith('/functions/v1/delete-account'), { timeout: 30_000 });
    await page.getByRole('button', { name: 'Permanently delete' }).click();
    outcomes[key] = String((await response).status());
  }
  // A deleted account can no longer sign in (checked for one account, through the form).
  const probe = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const p = await probe.newPage();
  await openAccountTab(p);
  await p.getByLabel('Email', { exact: true }).fill(acct('member_c').email);
  try { await p.getByLabel('Password', { exact: true }).fill(acct('member_c').password); } catch { throw new Error('could not fill password'); }
  const login = p.waitForResponse(r => r.url().includes('/auth/v1/token'), { timeout: 30_000 });
  await p.getByRole('button', { name: 'Sign in', exact: true }).click();
  const loginStatus = (await login).status();
  await probe.close();
  const ok = Object.values(outcomes).every(s => s === '200') && loginStatus === 400;
  record('DATA-3', ok ? 'PASS' : 'FAIL', { deleteStatuses: outcomes, signInAfterDeletion: loginStatus });
  expect(ok, JSON.stringify({ deleteStatuses: outcomes, loginStatus })).toBe(true);
});
