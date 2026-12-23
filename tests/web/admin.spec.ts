import { expect, test } from '@playwright/test';
import { asStudent, backend, openStaffArea } from './account-fixtures';

// Platform administration: university requests, domains and revocation. The
// server checks every call; this checks the screen sends exactly the decisions
// an administrator made, requires a policy and a note, and stays hidden from
// everyone the server does not recognise as an administrator.
const request = {
  id: 'req-1', requester_id: 'student-a', institution_name: 'Example University of Applied Sciences',
  country_code: 'DE', email_domain: 'stud.example-uas.de', website: 'https://www.example-uas.de',
  status: 'pending', review_note: null, reviewed_by: null, reviewed_at: null, created_at: '2026-12-09T09:00:00Z',
};
const affiliation = {
  id: 'aff-1', user_id: 'student-b', display_name: 'Bea', institution: 'GISMA University of Applied Sciences',
  email: 'bea@gisma-student.com', grants_student: true, verified_at: '2026-12-01T09:00:00Z',
  expires_at: '2027-12-01T09:00:00Z', revoked_at: null, revoked_by_admin: false,
};

test('administrators review university requests, add domains and revoke addresses', async ({ page }) => {
  await asStudent(page, 'owner@example.test');
  await backend(page);
  const calls: { fn: string; body: Record<string, unknown> }[] = [];
  await page.route('**/rest/v1/rpc/am_i_platform_admin', route => route.fulfill({ json: true }));
  await page.route('**/rest/v1/rpc/admin_list_institution_requests', route => route.fulfill({ json: [request] }));
  for (const fn of ['admin_review_institution_request', 'admin_revoke_student_affiliation'])
    await page.route(`**/rest/v1/rpc/${fn}`, route => { calls.push({ fn, body: route.request().postDataJSON() }); return route.fulfill({ status: 204, body: '' }); });
  await page.route('**/rest/v1/rpc/admin_upsert_institution_domain', route => { calls.push({ fn: 'upsert', body: route.request().postDataJSON() }); return route.fulfill({ json: 'inst-1' }); });
  await page.route('**/rest/v1/rpc/admin_find_student_affiliations', route => { calls.push({ fn: 'find', body: route.request().postDataJSON() }); return route.fulfill({ json: [affiliation] }); });

  await page.goto('/');
  await page.getByText('You', { exact: true }).click();
  await openStaffArea(page);
  const panel = page.getByTestId('admin-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByText('Example University of Applied Sciences')).toBeVisible();

  // Approving needs a note and an explicit policy; nothing is sent until both are given.
  await panel.getByRole('button', { name: 'Approve' }).click();
  await expect(panel.getByText('Write a note of at least 5 characters.')).toBeVisible();
  await panel.getByLabel('Note for Example University of Applied Sciences').fill('Checked the IT pages: student-only domain.');
  await panel.getByRole('button', { name: 'Approve' }).click();
  await expect(panel.getByText('Choose who receives addresses on this domain before approving.')).toBeVisible();
  expect(calls).toEqual([]);
  await panel.getByRole('radiogroup', { name: 'Policy for stud.example-uas.de' }).getByRole('radio', { name: 'Students only' }).click();
  await panel.getByRole('button', { name: 'Approve' }).click();
  await expect(panel.getByText('Example University of Applied Sciences (stud.example-uas.de) added.')).toBeVisible();
  expect(calls[0]).toEqual({ fn: 'admin_review_institution_request', body: {
    p_request: 'req-1', p_decision: 'approve', p_note: 'Checked the IT pages: student-only domain.', p_policy: 'students', p_include_subdomains: false } });

  // Adding a domain directly normalises it and requires a policy.
  await panel.getByLabel('University name', { exact: true }).fill('Another University');
  await panel.getByLabel('Email domain').fill('Someone@Uni-Another.example');
  await panel.getByLabel('Country code').fill('de');
  await panel.getByRole('button', { name: 'Save domain' }).click();
  await expect(panel.getByText('Choose who receives addresses on this domain.')).toBeVisible();
  await panel.getByRole('radiogroup', { name: 'Policy for the new domain' }).getByRole('radio', { name: 'Staff and students' }).click();
  await panel.getByRole('button', { name: 'Save domain' }).click();
  await expect(panel.getByText('University domain saved.')).toBeVisible();
  expect(calls[1]).toEqual({ fn: 'upsert', body: {
    p_institution_name: 'Another University', p_country_code: 'DE', p_website: null, p_domain: 'uni-another.example',
    p_policy: 'mixed', p_include_subdomains: false, p_active: true } });

  // Revocation: search, then a reason is required.
  await panel.getByLabel('Search verified addresses').fill('bea@');
  await panel.getByRole('button', { name: 'Search' }).click();
  await expect(panel.getByText('bea@gisma-student.com')).toBeVisible();
  await panel.getByRole('button', { name: 'Revoke' }).click();
  await expect(panel.getByText('Write a reason of at least 5 characters.')).toBeVisible();
  await panel.getByLabel('Reason for revoking bea@gisma-student.com').fill('Address shared with a non-student.');
  await panel.getByRole('button', { name: 'Revoke' }).click();
  await expect(panel.getByText('bea@gisma-student.com revoked. It cannot be verified again.')).toBeVisible();
  expect(calls.slice(2)).toEqual([
    { fn: 'find', body: { p_query: 'bea@' } },
    { fn: 'admin_revoke_student_affiliation', body: { p_affiliation: 'aff-1', p_reason: 'Address shared with a non-student.' } },
  ]);
});

test('the administration panel stays hidden from members and moderators', async ({ page }) => {
  await asStudent(page, 'member@example.test');
  await backend(page);
  let listed = 0;
  await page.route('**/rest/v1/rpc/am_i_moderator', route => route.fulfill({ json: true }));
  await page.route('**/rest/v1/rpc/moderation_queue', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/rpc/list_pending_student_activities', route => route.fulfill({ json: [] }));
  await page.route('**/rest/v1/rpc/admin_list_institution_requests', route => { listed++; return route.fulfill({ status: 403, json: { code: '42501', message: 'Administrator access required' } }); });
  await page.goto('/');
  await page.getByText('You', { exact: true }).click();
  await openStaffArea(page);
  await expect(page.getByTestId('moderation-queue')).toBeVisible();
  await expect(page.getByTestId('admin-panel')).toHaveCount(0);
  expect(listed).toBe(0);
});
