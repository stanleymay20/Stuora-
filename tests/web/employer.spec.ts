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
