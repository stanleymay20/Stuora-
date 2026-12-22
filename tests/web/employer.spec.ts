import { expect, test } from '@playwright/test';
import { asStudent, backend } from './account-fixtures';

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

// U-15. Local CI UI contract with a mocked server answer; live revocation evidence is separate.
test('job cards show the server-checked source: verified employer, community post, or nothing', async ({ page }) => {
  await page.clock.install();
  await asStudent(page);
  await backend(page);
  const job = (id: string, title: string, extra: Record<string, unknown> = {}) => ({ id, owner_id: 'o-' + id, title, city: 'Berlin',
    description: 'Synthetic CI job', price_cents: 0, created_at: '2026-12-22T00:00:00Z', review_status: 'approved', audience: 'members',
    job_details: { company_name: 'Test Employer', compensation_text: 'EUR 20/hour', workplace_mode: 'onsite' }, ...extra });
  await page.route('**/rest/v1/listings?*', route => route.request().method() === 'GET' && route.request().url().includes('kind=eq.job')
    ? route.fulfill({ json: [job('j-emp', 'Employer vacancy'), job('j-com', 'Community job', { employer_verified: true, verified: true }), job('j-err', 'Unchecked job')] })
    : route.fallback());
  const answers: Record<string, boolean> = { 'j-emp': true, 'j-com': false };
  const bodies: unknown[] = [];
  await page.route('**/rest/v1/rpc/is_employer_job', route => {
    const body = route.request().postDataJSON() as { p_listing: string };
    bodies.push(body);
    return body.p_listing in answers ? route.fulfill({ json: answers[body.p_listing] }) : route.fulfill({ status: 500, json: { message: 'fail' } });
  });
  await page.goto('/?stuora=jobs');
  const card = (title: string) => page.getByRole('button', { name: `View ${title}` });
  await expect(card('Employer vacancy').getByText('Verified employer', { exact: true })).toBeVisible();
  // A client-side flag on the row is ignored: the server said false.
  await expect(card('Community job').getByText('Community post', { exact: true })).toBeVisible();
  await expect(card('Community job').getByText('Verified employer', { exact: true })).toHaveCount(0);
  // No successful answer: neither label.
  await expect(card('Unchecked job').getByText(/Verified employer|Community post/)).toHaveCount(0);
  expect(bodies.every(b => JSON.stringify(Object.keys(b as object)) === '["p_listing"]')).toBe(true);
  // Revocation: the next check (at most 60 s) removes the badge.
  answers['j-emp'] = false;
  await page.clock.fastForward(61_000);
  await expect(card('Employer vacancy').getByText('Verified employer', { exact: true })).toHaveCount(0);
  await expect(card('Employer vacancy').getByText('Community post', { exact: true })).toBeVisible();
});
test('job cards are labelled in German too', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gismate:language', 'de'));
  await asStudent(page);
  await backend(page);
  await page.route('**/rest/v1/listings?*', route => route.request().url().includes('kind=eq.job')
    ? route.fulfill({ json: [{ id: 'j1', owner_id: 'o', title: 'Werkstudent', city: 'Berlin', description: 'CI', price_cents: 0, created_at: '2026-12-22T00:00:00Z',
        review_status: 'approved', audience: 'members', job_details: { company_name: 'X', compensation_text: 'EUR 20', workplace_mode: 'onsite' } },
      { id: 'j2', owner_id: 'p', title: 'Nachhilfe', city: 'Berlin', description: 'CI', price_cents: 0, created_at: '2026-12-22T00:00:00Z',
        review_status: 'approved', audience: 'members', job_details: { company_name: 'Y', compensation_text: 'EUR 15', workplace_mode: 'onsite' } }] })
    : route.fallback());
  await page.route('**/rest/v1/rpc/is_employer_job', route => route.fulfill({ json: (route.request().postDataJSON() as { p_listing: string }).p_listing === 'j1' }));
  await page.goto('/?stuora=jobs');
  await expect(page.getByText('Verifizierter Arbeitgeber', { exact: true })).toHaveCount(1);
  await expect(page.getByText('Community-Beitrag', { exact: true })).toHaveCount(1);
});
