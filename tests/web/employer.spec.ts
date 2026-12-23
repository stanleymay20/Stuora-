import { expect, test, type Page } from '@playwright/test';
import { asStudent, backend, session } from './account-fixtures';

// Local CI UI contracts only. Authorization and moderation run against the
// actual SQL migrations in database-gismate.test.mjs.
test.skip(process.env.EXPO_PUBLIC_GISMATE_EMPLOYERS !== 'enabled', 'Requires the employer review test build');
test('employer application sends only the organisation and domain, never a self-approval', async ({page}) => {
  await asStudent(page,'member@company.example');
  await backend(page);
  let state = '';
  let request: unknown;
  let job: unknown;
  await page.route('**/rest/v1/rpc/employer_requests', route => route.fulfill({ json: state ?
    [{ company:'Test Employer',domain:'company.example',request_id:'req-test',state,work_email:null }] : [] }));
  await page.route('**/rest/v1/rpc/request_employer_review', route => {
    request = route.request().postDataJSON(); state='pending';
    return route.fulfill({json:'req-test'});
  });
  await page.route('**/rest/v1/rpc/submit_employer_job', route => {
    job = route.request().postDataJSON();
    return route.fulfill({json:'job-test'});
  });
  await page.goto('/?stuora=jobs');
  const click = (name:string) => page.getByRole('button',{name,exact:true}).click();
  await click('Register or check employer status');
  await page.getByLabel('Legal organisation name').fill('Test Employer');
  await page.getByLabel('Work email domain').fill('Company.Example');
  await click('Request employer verification');
  await expect(page.getByText('Test Employer · pending')).toBeVisible();
  expect(request).toEqual({p_company:'Test Employer',p_domain:'company.example'});
  await expect(page.getByRole('button',{name:'Post as Test Employer'})).toHaveCount(0);
  state='approved';
  await click('Refresh employer status');
  await click('Post as Test Employer');
  await expect(page.getByLabel('Company',{exact:true})).toHaveCount(0);
  for(const [name,value] of [['Title','Test position'],['City','Berlin'],['Description','Local CI only'],['Compensation','EUR 20/hour']])
    await page.getByLabel(name,{exact:true}).fill(value);
  await click('Publish');
  await expect(page.getByText(/Submitted for review/)).toBeVisible();
  expect(job).toEqual({p_request:'req-test',p_audience:'members',p_title:'Test position',p_city:'Berlin',
    p_description:'Local CI only',p_pay:'EUR 20/hour',p_mode:'onsite'});
});

// U-15 (corrected). Local CI UI contract with a mocked server; not live acceptance.
const jobRow = (id: string, title: string, extra: Record<string, unknown> = {}) => ({ id, owner_id: 'o-' + id, title, city: 'Berlin',
  description: 'Synthetic CI job', price_cents: 0, created_at: '2026-12-22T00:00:00Z', review_status: 'approved', audience: 'members',
  job_details: { company_name: 'Test Employer', compensation_text: 'EUR 20/hour', workplace_mode: 'onsite' }, ...extra });
async function jobsBackend(page: Page, rows: () => unknown[]) {
  const stats = { listingReads: 0, checks: 0, inFlight: 0, maxInFlight: 0, bodies: [] as unknown[] };
  await page.route('**/rest/v1/listings?*', route => {
    if (route.request().method() !== 'GET' || !route.request().url().includes('kind=eq.job')) return route.fallback();
    stats.listingReads++;
    const url = new URL(route.request().url());
    const [from, to] = (route.request().headers()['range'] ?? `0-${url.searchParams.get('limit') ?? 999}`).split('-').map(Number);
    return route.fulfill({ json: rows().slice(from, (Number.isFinite(to) ? to : 999) + 1) });
  });
  // In-flight as the browser sees it: a request ends when answered or when the client aborts it.
  const isCheck = (r: { url(): string }) => r.url().includes('/rest/v1/rpc/is_employer_job');
  page.on('request', r => { if (isCheck(r)) { stats.inFlight++; stats.maxInFlight = Math.max(stats.maxInFlight, stats.inFlight); } });
  page.on('requestfinished', r => { if (isCheck(r)) stats.inFlight--; });
  page.on('requestfailed', r => { if (isCheck(r)) stats.inFlight--; });
  return stats;
}
async function answer(page: Page, stats: Awaited<ReturnType<typeof jobsBackend>>, decide: (id: string) => boolean | 'error' | 'hang') {
  await page.route('**/rest/v1/rpc/is_employer_job', async route => {
    const body = route.request().postDataJSON() as { p_listing: string };
    stats.bodies.push(body); stats.checks++;
    const d = decide(body.p_listing);
    {
      if (d === 'hang') { await new Promise(r => setTimeout(r, 15_000)); await route.abort().catch(() => {}); return; }
      if (d === 'error') return await route.fulfill({ status: 500, json: { message: 'fail' } });
      return await route.fulfill({ json: d }).catch(() => {});
    }
  });
}
const card = (page: Page, title: string) => page.getByRole('button', { name: `View ${title}` });

test('job cards: verified label only on a server true; false, error and row flags show nothing', async ({ page }) => {
  await asStudent(page); await backend(page);
  const stats = await jobsBackend(page, () => [jobRow('j-emp', 'Employer vacancy'), jobRow('j-no', 'Unverified job', { employer_verified: true, verified: true }), jobRow('j-err', 'Unchecked job')]);
  await answer(page, stats, id => id === 'j-emp' ? true : id === 'j-err' ? 'error' : false);
  await page.goto('/?stuora=jobs');
  await expect(card(page, 'Employer vacancy').getByText('Verified employer', { exact: true })).toBeVisible();
  for (const title of ['Unverified job', 'Unchecked job']) await expect(card(page, title).getByText('Verified employer', { exact: true })).toHaveCount(0);
  // No provenance is claimed for anything the server did not verify.
  await expect(page.getByText(/Community post|Community-Beitrag/)).toHaveCount(0);
  expect(stats.bodies.every(b => JSON.stringify(Object.keys(b as object)) === '["p_listing"]')).toBe(true);
});

test('job cards: revocation removes the label at the next check and re-queries the list', async ({ page }) => {
  await page.clock.install();
  await asStudent(page); await backend(page);
  let visible = true;
  const stats = await jobsBackend(page, () => visible ? [jobRow('j-emp', 'Employer vacancy'), jobRow('j-2', 'Other job')] : [jobRow('j-2', 'Other job')]);
  let verified = true;
  await answer(page, stats, id => id === 'j-emp' && verified);
  await page.goto('/?stuora=jobs');
  await expect(card(page, 'Employer vacancy').getByText('Verified employer', { exact: true })).toBeVisible();
  const readsBefore = stats.listingReads;
  verified = false; visible = false;
  await page.clock.fastForward(61_000);
  await expect(page.getByText('Verified employer', { exact: true })).toHaveCount(0);
  await expect.poll(() => stats.listingReads).toBeGreaterThan(readsBefore);
  await expect(card(page, 'Employer vacancy')).toHaveCount(0);
});

test('job cards: requests are bounded across pages, batches and slow answers', async ({ page }) => {
  await page.clock.install();
  await asStudent(page); await backend(page);
  const rows = Array.from({ length: 60 }, (_, n) => jobRow(`j-${n}`, `Job ${n}`));
  const stats = await jobsBackend(page, () => rows);
  await answer(page, stats, id => id === 'j-3' ? 'hang' : id === 'j-1');
  await page.goto('/?stuora=jobs');
  await expect(card(page, 'Job 1').getByText('Verified employer', { exact: true })).toBeVisible({ timeout: 20_000 });
  expect(stats.checks).toBeLessThanOrEqual(24);
  expect(stats.maxInFlight).toBeLessThanOrEqual(6);
  // Two more pages: still at most 24 checks per refresh, and later cards get no label.
  await page.getByRole('button', { name: 'Load more listings' }).click();
  await page.getByRole('button', { name: 'Load more listings' }).click();
  await expect(card(page, 'Job 50')).toBeVisible();
  const afterPages = stats.checks;
  await page.clock.fastForward(61_000 + 8_000);
  await expect.poll(() => stats.checks).toBeGreaterThan(afterPages);
  await page.clock.fastForward(20_000);
  expect(stats.checks - afterPages).toBeLessThanOrEqual(24);
  expect(stats.maxInFlight).toBeLessThanOrEqual(6);
  await expect(card(page, 'Job 30').getByText('Verified employer', { exact: true })).toHaveCount(0);
});

test('job cards: no checks while hidden; an expired session removes the label', async ({ page }) => {
  await page.clock.install();
  await asStudent(page); await backend(page);
  const stats = await jobsBackend(page, () => [jobRow('j-emp', 'Employer vacancy')]);
  await answer(page, stats, () => true);
  await page.goto('/?stuora=jobs');
  await expect(page.getByText('Verified employer', { exact: true })).toBeVisible();
  const before = stats.checks;
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.clock.fastForward(3 * 61_000);
  expect(stats.checks).toBe(before);
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect.poll(() => stats.checks).toBeGreaterThan(before);
  // Let the refresh on return finish (label back) before the answers change, so its 60 s timer exists.
  await expect(page.getByText('Verified employer', { exact: true })).toBeVisible();
  // Expired session: the next answers fail, so the label goes. (Real sign-out and A→B: separate test.)
  await page.unroute('**/rest/v1/rpc/is_employer_job');
  await answer(page, stats, () => 'error');
  await page.clock.fastForward(61_000);
  await expect(page.getByText('Verified employer', { exact: true })).toHaveCount(0);
});

// Review of #145 (08:27): lifecycle. Hidden DURING a slow first batch of more than six ids.
const setVisible = (page: Page, visible: boolean) => page.evaluate(v => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v ? 'visible' : 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
}, visible);
test('job cards: going to the background during a slow first batch starts nothing more and shows nothing stale', async ({ page }) => {
  await asStudent(page); await backend(page);
  const rows = Array.from({ length: 14 }, (_, n) => jobRow(`j-${n}`, `Job ${n}`));
  const stats = await jobsBackend(page, () => rows);
  let slow = true;
  await page.route('**/rest/v1/rpc/is_employer_job', async route => {
    const id = (route.request().postDataJSON() as { p_listing: string }).p_listing;
    stats.bodies.push({ p_listing: id }); stats.checks++;
    if (slow) await new Promise(r => setTimeout(r, 2_500));
    await route.fulfill({ json: id === 'j-1' || id === 'j-9' }).catch(() => {});
  });
  await page.goto('/?stuora=jobs');
  await expect.poll(() => stats.checks).toBe(6);             // the first batch is in flight
  const reads = stats.listingReads;
  await setVisible(page, false);
  await page.waitForTimeout(6_000);                         // the slow batch settles while hidden
  expect(stats.checks, 'no further batch while hidden').toBe(6);
  await expect(page.getByText('Verified employer', { exact: true })).toHaveCount(0);
  expect(stats.listingReads, 'no re-query while hidden').toBe(reads);
  slow = false;
  await setVisible(page, true);
  await expect(card(page, 'Job 1').getByText('Verified employer', { exact: true })).toBeVisible();
  await expect(card(page, 'Job 9').getByText('Verified employer', { exact: true })).toBeVisible();
  expect(stats.checks - 6, 'one fresh, bounded check on return').toBeLessThanOrEqual(14);
});
test('job cards: a refresh cut short by the background publishes nothing and re-queries nothing', async ({ page }) => {
  await page.clock.install();
  await asStudent(page); await backend(page);
  const stats = await jobsBackend(page, () => [jobRow('j-emp', 'Employer vacancy'), jobRow('j-2', 'Other job')]);
  let slow = false;
  await page.route('**/rest/v1/rpc/is_employer_job', async route => {
    const id = (route.request().postDataJSON() as { p_listing: string }).p_listing; stats.checks++;
    if (slow) await new Promise(r => setTimeout(r, 2_500));
    await route.fulfill({ json: id === 'j-emp' }).catch(() => {});
  });
  await page.goto('/?stuora=jobs');
  await expect(page.getByText('Verified employer', { exact: true })).toBeVisible();
  slow = true;
  const checks = stats.checks;
  await page.clock.fastForward(61_000);                      // the 60 s refresh starts its only batch
  await expect.poll(() => stats.checks).toBeGreaterThan(checks);
  const reads = stats.listingReads;
  await setVisible(page, false);
  await page.waitForTimeout(4_000);                          // that batch settles while hidden
  expect(stats.listingReads, 'an interrupted refresh must not look like a lost verification').toBe(reads);
});
test('job cards: a label is hidden in the background and only comes back after a fresh check', async ({ page }) => {
  await asStudent(page); await backend(page);
  const stats = await jobsBackend(page, () => [jobRow('j-emp', 'Employer vacancy')]);
  let verified = true;
  await answer(page, stats, () => verified);
  await page.goto('/?stuora=jobs');
  await expect(page.getByText('Verified employer', { exact: true })).toBeVisible();
  await setVisible(page, false);
  await expect(page.getByText('Verified employer', { exact: true })).toHaveCount(0);
  verified = false;                                          // revoked while away
  const before = stats.checks;
  await setVisible(page, true);
  await expect.poll(() => stats.checks).toBeGreaterThan(before);
  await page.waitForTimeout(500);
  await expect(page.getByText('Verified employer', { exact: true })).toHaveCount(0);
});
test('job cards: real sign-out and sign-in as another account never show the first account\'s labels', async ({ page }) => {
  const B = { id: '00000000-0000-0000-0000-00000000000b', email: 'bob@gisma-student.com' };
  const subOf = (auth = '') => { try { return JSON.parse(Buffer.from(auth.replace(/^Bearer /, '').split('.')[1], 'base64url').toString()).sub; } catch { return ''; } };
  await asStudent(page); await backend(page);
  await page.route('https://stuora-test.invalid/auth/v1/token*', route => route.fulfill({ json: route.request().postDataJSON()?.email === B.email ? session(B.email, B.id) : session() }));
  await page.route('https://stuora-test.invalid/auth/v1/user*', route => route.fulfill({ json: subOf(route.request().headers()['authorization']) === B.id ? session(B.email, B.id).user : session().user }));
  const stats = await jobsBackend(page, () => [jobRow('j-emp', 'Employer vacancy')]);
  const askedBy: string[] = [];
  await page.route('**/rest/v1/rpc/is_employer_job', route => {
    const who = subOf(route.request().headers()['authorization']); askedBy.push(who); stats.checks++;
    return route.fulfill({ json: who !== B.id });              // verified for A only
  });
  await page.goto('/?stuora=jobs');
  await expect(page.getByText('Verified employer', { exact: true })).toBeVisible();
  await page.getByText('You', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  const afterSignOut = stats.checks;
  await page.getByLabel('Email', { exact: true }).fill(B.email);
  await page.getByLabel('Password', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await page.getByText('Explore', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Open Careers & Marketplace section' }).click();
  await page.getByRole('button', { name: 'Browse Jobs', exact: true }).click();
  await expect(card(page, 'Employer vacancy')).toBeVisible();
  await expect.poll(() => askedBy.slice(afterSignOut).includes(B.id)).toBe(true);
  await page.waitForTimeout(500);
  await expect(page.getByText('Verified employer', { exact: true })).toHaveCount(0);
  expect(askedBy.slice(afterSignOut).every(w => w === B.id), 'after sign-out only B asks').toBe(true);
});

test('job cards are labelled in German', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gismate:language', 'de'));
  await asStudent(page); await backend(page);
  const stats = await jobsBackend(page, () => [jobRow('j1', 'Werkstudent'), jobRow('j2', 'Nachhilfe')]);
  await answer(page, stats, id => id === 'j1');
  await page.goto('/?stuora=jobs');
  await expect(page.getByText('Verifizierter Arbeitgeber', { exact: true })).toHaveCount(1);
});
// Candidate #159 (22 Dec): a background reload (return to the app) keeps the list visible until the
// new answer arrives, instead of emptying it; a failed background reload still says so.
test('job list: a background reload on return keeps the list until the new answer, then updates it', async ({ page }) => {
  await asStudent(page); await backend(page);
  let rows = [jobRow('j-1', 'Job 1')];
  const stats = await jobsBackend(page, () => rows);
  await answer(page, stats, () => false);
  await page.goto('/?stuora=jobs');
  await expect(card(page, 'Job 1')).toBeVisible();
  let release = () => {};
  await page.route('**/rest/v1/listings?*', async route => {
    if (route.request().method() !== 'GET' || !route.request().url().includes('kind=eq.job')) return route.fallback();
    await new Promise<void>(r => { release = r; });
    return route.fallback();
  });
  rows = [jobRow('j-2', 'Job 2'), jobRow('j-1', 'Job 1')];
  await setVisible(page, false); await setVisible(page, true);
  await page.waitForTimeout(500);
  await expect(card(page, 'Job 1'), 'still listed while the reload is pending').toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  release();
  await expect(card(page, 'Job 2')).toBeVisible();
});
// CI 22 Dec (#157 and #164, mobile-web): the label vanished after a revocation but the list was not
// re-queried. Cause: the label hook restarted (same user) and forgot which cards it had confirmed, so
// the next 'not verified' answer was not seen as a loss. Here another tab announces a refreshed session
// for the SAME user between the label appearing and the revocation.
test('job cards: a revocation is still noticed after the label check restarts for the same user', async ({ page }) => {
  await page.clock.install();
  await asStudent(page); await backend(page);
  let visible = true;
  const stats = await jobsBackend(page, () => visible ? [jobRow('j-emp', 'Employer vacancy'), jobRow('j-2', 'Other job')] : [jobRow('j-2', 'Other job')]);
  let verified = true;
  await answer(page, stats, id => id === 'j-emp' && verified);
  await page.goto('/?stuora=jobs');
  await expect(card(page, 'Employer vacancy').getByText('Verified employer', { exact: true })).toBeVisible();
  const readsBefore = stats.listingReads;
  verified = false; visible = false;
  await page.evaluate(s => new BroadcastChannel('sb-stuora-test-auth-token').postMessage({ event: 'TOKEN_REFRESHED', session: s }), session());
  await page.waitForTimeout(500);
  await page.clock.fastForward(61_000);
  await expect.poll(() => stats.listingReads).toBeGreaterThan(readsBefore);
  await expect(card(page, 'Employer vacancy')).toHaveCount(0);
});
