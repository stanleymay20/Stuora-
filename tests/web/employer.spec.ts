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
async function jobsBackend(page: Page, rows: () => unknown[], sources?: (ids: string[], who: string) => { listing_id: string; source: string }[]) {
  const stats = { listingReads: 0, checks: 0, bodies: [] as unknown[], batches: [] as string[][], readClientMax: async () => 0 } as { listingReads: number; checks: number; bodies: unknown[]; batches: string[][]; readClientMax: () => Promise<number>; maxInFlight?: number };
  // Without `sources` the server behaves like stuora-staging today: job_sources does not exist yet
  // (migration #151 not applied), so the client falls back to per-card is_employer_job checks.
  await page.route('**/rest/v1/rpc/job_sources', route => {
    const ids = (route.request().postDataJSON() as { p_listings: string[] }).p_listings;
    stats.batches.push(ids);
    if (!sources) return route.fulfill({ status: 404, json: { code: 'PGRST202', message: 'Could not find the function public.job_sources(p_listings) in the schema cache' } });
    let who = ''; try { who = JSON.parse(Buffer.from((route.request().headers()['authorization'] ?? '').replace(/^Bearer /, '').split('.')[1], 'base64url').toString()).sub; } catch { /* none */ }
    return route.fulfill({ json: sources(ids, who) });
  });
  await page.route('**/rest/v1/listings?*', route => {
    if (route.request().method() !== 'GET' || !route.request().url().includes('kind=eq.job')) return route.fallback();
    stats.listingReads++;
    const url = new URL(route.request().url());
    const [from, to] = (route.request().headers()['range'] ?? `0-${url.searchParams.get('limit') ?? 999}`).split('-').map(Number);
    return route.fulfill({ json: rows().slice(from, (Number.isFinite(to) ? to : 999) + 1) });
  });
  // In-flight as the browser sees it: a request ends when answered or when the client aborts it.
  const isCheck = (r: { url(): string }) => r.url().includes('/rest/v1/rpc/is_employer_job');
  // In-flight = the CLIENT's outstanding checks, counted inside the page from fetch() call to settle
  // (answered, failed or aborted). Playwright's requestfinished/requestfailed events can arrive after the
  // page has already started its next batch, which made the earlier event-based count briefly read 7
  // under load (CI and local, also on QA) although the client never had more than 6 outstanding.
  // A check the client aborted may still be processed by a real server: client abort is not server
  // cancellation, so this bounds the client only.
  void isCheck;
  await page.addInitScript(() => {
    const w = window as unknown as { __checks: { now: number; max: number } };
    w.__checks = { now: 0, max: 0 };
    const original = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (!url.includes('/rest/v1/rpc/is_employer_job')) return original(input, init);
      w.__checks.now++; w.__checks.max = Math.max(w.__checks.max, w.__checks.now);
      return original(input, init).finally(() => { w.__checks.now--; });
    };
  });
  Object.defineProperty(stats, 'maxInFlight', { get: () => clientMax, enumerable: true });
  let clientMax = 0;
  stats.readClientMax = async () => { clientMax = await page.evaluate(() => (window as unknown as { __checks: { max: number } }).__checks.max); return clientMax; };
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
  expect(await stats.readClientMax()).toBeLessThanOrEqual(6);
  // Two more pages: still at most 24 checks per refresh, and later cards get no label.
  await page.getByRole('button', { name: 'Load more listings' }).click();
  await page.getByRole('button', { name: 'Load more listings' }).click();
  await expect(card(page, 'Job 50')).toBeVisible();
  const afterPages = stats.checks;
  await page.clock.fastForward(61_000 + 8_000);
  await expect.poll(() => stats.checks).toBeGreaterThan(afterPages);
  await page.clock.fastForward(20_000);
  expect(stats.checks - afterPages).toBeLessThanOrEqual(24);
  expect(await stats.readClientMax()).toBeLessThanOrEqual(6);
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

// #151 batched client: ONE job_sources call per refresh replaces up to 24 per-card checks; 'Community
// post' only from an affirmative server answer; any other failure shows nothing and never fans out.
test('batched provenance: one request per refresh, employer and community labels, unavailable shows nothing', async ({ page }) => {
  await asStudent(page); await backend(page);
  const rows = Array.from({ length: 30 }, (_, n) => jobRow(`j-${n}`, `Job ${n}`));
  const stats = await jobsBackend(page, () => rows, ids => ids.map(id => ({ listing_id: id, source: id === 'j-1' ? 'employer' : id === 'j-2' ? 'community' : 'unavailable' })));
  await answer(page, stats, () => true);   // per-card path must NOT be used when job_sources exists
  await page.goto('/?stuora=jobs');
  await expect(card(page, 'Job 1').getByText('Verified employer', { exact: true })).toBeVisible();
  await expect(card(page, 'Job 2').getByText('Community post', { exact: true })).toBeVisible();
  await expect(card(page, 'Job 3').getByText(/Verified employer|Community post/)).toHaveCount(0);
  expect(stats.batches.length).toBe(1);
  expect(stats.batches[0].length).toBeLessThanOrEqual(24);
  expect(stats.checks, 'no per-card fan-out').toBe(0);
});
test('batched provenance: a server error shows no labels and does not fall back to per-card checks', async ({ page }) => {
  await asStudent(page); await backend(page);
  const stats = await jobsBackend(page, () => [jobRow('j-1', 'Job 1')], () => { throw new Error('unused'); });
  await page.unroute('**/rest/v1/rpc/job_sources');
  await page.route('**/rest/v1/rpc/job_sources', route => { stats.batches.push([]); return route.fulfill({ status: 500, json: { code: 'XX000', message: 'boom' } }); });
  await answer(page, stats, () => true);
  await page.goto('/?stuora=jobs');
  await expect(card(page, 'Job 1')).toBeVisible();
  await expect.poll(() => stats.batches.length).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  await expect(page.getByText(/Verified employer|Community post/)).toHaveCount(0);
  expect(stats.checks).toBe(0);
});
test('batched provenance: answers for ids that were not asked are ignored', async ({ page }) => {
  await asStudent(page); await backend(page);
  const stats = await jobsBackend(page, () => [jobRow('j-1', 'Job 1')], () => [{ listing_id: 'j-1', source: 'community' }, { listing_id: 'j-other', source: 'employer' }]);
  await answer(page, stats, () => false);
  await page.goto('/?stuora=jobs');
  await expect(card(page, 'Job 1').getByText('Community post', { exact: true })).toBeVisible();
  await expect(page.getByText('Verified employer', { exact: true })).toHaveCount(0);
});
test('batched provenance: losing employer status re-queries the list; German labels', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => localStorage.setItem('gismate:language', 'de'));
  await asStudent(page); await backend(page);
  let source = 'employer';
  const stats = await jobsBackend(page, () => [jobRow('j-1', 'Werkstudent'), jobRow('j-2', 'Nachhilfe')], ids => ids.map(id => ({ listing_id: id, source: id === 'j-1' ? source : 'community' })));
  await page.goto('/?stuora=jobs');
  await expect(page.getByText('Verifizierter Arbeitgeber', { exact: true })).toBeVisible();
  await expect(page.getByText('Community-Beitrag', { exact: true })).toBeVisible();
  const reads = stats.listingReads;
  source = 'unavailable';
  await page.clock.fastForward(61_000);
  await expect(page.getByText('Verifizierter Arbeitgeber', { exact: true })).toHaveCount(0);
  await expect.poll(() => stats.listingReads).toBeGreaterThan(reads);
});

// Coverage (not a regression proof: it also passes with the old session-keyed hook, because a token
// refresh makes the list reload by itself): a revocation seen after a token refresh still ends in a
// re-queried list and no label.
test('batched provenance: a token refresh in between does not lose the loss detection', async ({ page }) => {
  await page.clock.install();
  // A short-lived token, so the auth client refreshes it within the first minute.
  await page.addInitScript(value => localStorage.setItem('sb-stuora-test-auth-token', value), JSON.stringify({ ...session(), expires_at: Math.floor(Date.now() / 1000) + 40, expires_in: 40 }));
  await backend(page);
  let refreshed = 0;
  await page.route('https://stuora-test.invalid/auth/v1/token*', route => { if (route.request().url().includes('refresh_token')) refreshed++; return route.fulfill({ json: session() }); });
  let source = 'employer';
  const stats = await jobsBackend(page, () => [jobRow('j-1', 'Job 1')], ids => ids.map(id => ({ listing_id: id, source })));
  await page.goto('/?stuora=jobs');
  await expect(card(page, 'Job 1').getByText('Verified employer', { exact: true })).toBeVisible();
  const reads = stats.listingReads;
  source = 'unavailable';
  await page.clock.fastForward(35_000);                   // token refreshed before the 60 s label check
  await expect.poll(() => refreshed).toBeGreaterThan(0);
  await page.clock.fastForward(30_000);                   // the 60 s check sees the loss
  await expect(page.getByText('Verified employer', { exact: true })).toHaveCount(0);
  await expect.poll(() => stats.listingReads, 'loss after a token refresh still re-queries').toBeGreaterThan(reads);
});
// Review of #157 (15:09): only the exact PGRST202 code means "migration absent"; anything else, even with
// a matching message, shows nothing and never fans out.
test('batched provenance: a non-PGRST202 error whose message mentions a missing function does not fan out', async ({ page }) => {
  await asStudent(page); await backend(page);
  const stats = await jobsBackend(page, () => [jobRow('j-1', 'Job 1'), jobRow('j-2', 'Job 2')], () => { throw new Error('unused'); });
  await page.unroute('**/rest/v1/rpc/job_sources');
  await page.route('**/rest/v1/rpc/job_sources', route => { stats.batches.push([]); return route.fulfill({ status: 500, json: { code: 'XX000', message: 'Could not find the function public.job_sources(p_listings) in the schema cache' } }); });
  await answer(page, stats, () => true);
  await page.goto('/?stuora=jobs');
  await expect(card(page, 'Job 1')).toBeVisible();
  await expect.poll(() => stats.batches.length).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  await expect(page.getByText(/Verified employer|Community post/)).toHaveCount(0);
  expect(stats.checks, 'no per-card fan-out on a non-PGRST202 error').toBe(0);
});
test('batched provenance: malformed rows are never shown as verified or community', async ({ page }) => {
  await asStudent(page); await backend(page);
  const stats = await jobsBackend(page, () => [jobRow('j-1', 'Job 1'), jobRow('j-2', 'Job 2'), jobRow('j-3', 'Job 3')],
    () => [{ listing_id: 'j-1', source: 'EMPLOYER' }, { listing_id: 'j-2', source: 'unavailable' }, { listing_id: 3 as unknown as string, source: 'employer' }, null as unknown as { listing_id: string; source: string }]);
  await answer(page, stats, () => true);
  await page.goto('/?stuora=jobs');
  await expect(card(page, 'Job 3')).toBeVisible();
  await expect.poll(() => stats.batches.length).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  await expect(page.getByText(/Verified employer|Community post/)).toHaveCount(0);
  expect(stats.checks).toBe(0);
});
// The fallback is a bounded negative cache, not a permanent switch: an open client adopts job_sources
// by itself once the migration is applied, without a reload, and then stops the per-card checks.
test('batched provenance: an open client adopts job_sources after the migration appears, without a reload', async ({ page }) => {
  await page.clock.install();
  await asStudent(page); await backend(page);
  const rows = Array.from({ length: 8 }, (_, n) => jobRow(`j-${n}`, `Job ${n}`));
  const stats = await jobsBackend(page, () => rows);                 // job_sources absent (PGRST202)
  await answer(page, stats, id => id === 'j-1');
  await page.goto('/?stuora=jobs');
  await expect(card(page, 'Job 1').getByText('Verified employer', { exact: true })).toBeVisible();
  expect(stats.batches.length).toBe(1);                                   // one probe, then per-card fallback
  // One fallback refresh asks about all 8 cards. The next refresh is only scheduled once this one has
  // finished, so the clock may not jump before that. Waiting for the first request alone skipped a refresh
  // on a slow runner (CI 23 Dec, #171), and the probe then never came within the loop.
  const refreshed = async (from: number) => {
    await expect.poll(() => stats.batches.length > 1 || stats.checks >= from + rows.length).toBe(true);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __checks: { now: number } }).__checks.now)).toBe(0);
    await page.waitForTimeout(100);
  };
  await refreshed(0);
  const first = stats.checks;
  await page.clock.fastForward(61_000);                                   // within the cache: no re-probe
  await refreshed(first);
  expect(stats.batches.length).toBe(1);
  // The migration is applied on the server while the page stays open.
  await page.unroute('**/rest/v1/rpc/job_sources');
  await page.route('**/rest/v1/rpc/job_sources', route => {
    const ids = (route.request().postDataJSON()?.p_listings ?? []) as string[]; stats.batches.push(ids);
    return route.fulfill({ json: ids.map(id => ({ listing_id: id, source: id === 'j-1' ? 'employer' : id === 'j-2' ? 'community' : 'unavailable' })) });
  });
  // Refresh minute by minute until the bounded cache (5 min from the first probe) has expired and the client
  // probes job_sources again.
  for (let minute = 2; minute <= 7 && stats.batches.length === 1; minute++) {
    const before = stats.checks;
    await page.clock.fastForward(61_000);
    await refreshed(before);
  }
  await expect(card(page, 'Job 2').getByText('Community post', { exact: true })).toBeVisible();
  await expect(card(page, 'Job 1').getByText('Verified employer', { exact: true })).toBeVisible();
  const adopted = stats.checks, batches = stats.batches.length;
  expect(batches).toBeGreaterThan(1);
  await page.clock.fastForward(61_000);                                   // next refresh: batched only
  await expect.poll(() => stats.batches.length).toBe(batches + 1);
  expect(stats.checks, 'no per-card checks once job_sources answers').toBe(adopted);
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
