import { expect, test } from '@playwright/test';
import { asStudent, backend } from './account-fixtures';

// Optional university verification for a personal-email member. The server
// decides everything; these tests check the client sends only what the
// contract allows and reports each server answer truthfully.
test('a personal-email member verifies a university address with an emailed code and can request a missing university', async ({ page }) => {
  await asStudent(page, 'pat@gmail.example');
  await backend(page);
  let verified = false;
  const codesRequested: unknown[] = [];
  const confirms: unknown[] = [];
  const requests: unknown[] = [];
  await page.route('https://stuora-test.invalid/rest/v1/profiles**', async route => {
    if (route.request().method() !== 'GET') return route.fallback();
    return route.fulfill({ contentType: 'application/vnd.pgrst.object+json', json: {
      id: '00000000-0000-0000-0000-000000000001', display_name: 'Pat', city: 'Köln', bio: '', is_discoverable: false,
      discoverable_consented_at: null, student_status: verified ? 'verified' : 'unverified', account_kind: 'student',
      avatar_path: null, discovery_audience: 'members', created_at: new Date().toISOString(), updated_at: new Date().toISOString() } });
  });
  await page.route('https://stuora-test.invalid/rest/v1/rpc/my_student_verification', route => route.fulfill({ json: {
    verified_student: verified, via_login_email: false, pending_requests: [],
    affiliations: verified ? [{ id: 'aff-1', institution: 'GISMA University of Applied Sciences', email: 'pat.p@gisma-student.com',
      grants_student: true, verified_at: '2026-12-09T10:00:00Z', expires_at: '2027-12-09T10:00:00Z' }] : [] } }));
  await page.route('https://stuora-test.invalid/functions/v1/institution-email', async route => {
    const body = route.request().postDataJSON();
    codesRequested.push(body);
    if (body.email === 'someone@unknown-uni.example') {
      return route.fulfill({ status: 422, json: { code: 'UNAVAILABLE', error: "We can't verify this address. If your university is missing, request it in the app." } });
    }
    return route.fulfill({ json: { status: 'sent', institution: 'GISMA University of Applied Sciences', grantsStudent: true } });
  });
  await page.route('https://stuora-test.invalid/rest/v1/rpc/confirm_institution_email', async route => {
    const body = route.request().postDataJSON();
    confirms.push(body);
    if (body.p_code !== '48291375') return route.fulfill({ json: { status: 'incorrect', attempts_left: 3 } });
    verified = true;
    return route.fulfill({ json: { status: 'verified', verified_student: true, needs_manual_review: false } });
  });
  await page.route('https://stuora-test.invalid/rest/v1/rpc/request_institution', async route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: 'req-1' });
  });

  await page.goto('/?stuora=profile');
  const card = page.getByTestId('university-verification');
  await expect(card).toBeVisible();
  await expect(page.getByText(/Member · Student verification optional/).first()).toBeVisible();

  // Unknown address: the server's neutral message is shown; no code step.
  await card.getByLabel('University email').fill('someone@unknown-uni.example');
  await card.getByRole('button', { name: 'Send verification code' }).click();
  await expect(card.getByText(/We can't verify this address/)).toBeVisible();
  await expect(card.getByLabel('Verification code', { exact: true })).toHaveCount(0);

  await card.getByLabel('University email').fill(' Pat.P@gisma-student.com ');
  await card.getByRole('button', { name: 'Send verification code' }).click();
  await expect(card.getByText(/We sent an 8-digit code to pat\.p@gisma-student\.com/)).toBeVisible();
  expect(codesRequested.at(-1)).toEqual({ email: 'Pat.P@gisma-student.com' });

  await card.getByLabel('Verification code', { exact: true }).fill('11111111');
  await card.getByRole('button', { name: 'Confirm code' }).click();
  await expect(card.getByText('That code is not right. 3 attempts left.')).toBeVisible();
  await card.getByLabel('Verification code', { exact: true }).fill('48291375');
  await card.getByRole('button', { name: 'Confirm code' }).click();
  await expect(card.getByText('Verified. Student-only features are now open to you.')).toBeVisible();
  await expect(card.getByText(/pat\.p@gisma-student\.com · Student until/)).toBeVisible();
  await expect(page.getByText(/Member · Verified student/).first()).toBeVisible();
  // The client sends only the code: never a user id, email or status.
  expect(confirms).toEqual([{ p_code: '11111111' }, { p_code: '48291375' }]);

  await card.getByRole('button', { name: 'My university is not supported yet' }).click();
  await card.getByLabel('University name').fill('Freie Universität Berlin');
  await card.getByLabel('Student email domain').fill('fu-berlin.example');
  await card.getByLabel('Country code').fill('DE');
  await card.getByRole('button', { name: 'Send university request' }).click();
  await expect(card.getByText(/An administrator will check the university/)).toBeVisible();
  expect(requests).toEqual([{ p_name: 'Freie Universität Berlin', p_email_domain: 'fu-berlin.example', p_country_code: 'DE', p_website: null }]);
});

test('a malformed code is rejected locally without calling the server', async ({ page }) => {
  await asStudent(page, 'pat@gmail.example');
  await backend(page);
  let confirmCalls = 0;
  await page.route('https://stuora-test.invalid/rest/v1/profiles**', route => route.request().method() === 'GET'
    ? route.fulfill({ contentType: 'application/vnd.pgrst.object+json', json: { id: '00000000-0000-0000-0000-000000000001', display_name: 'Pat',
      city: 'Köln', bio: '', is_discoverable: false, discoverable_consented_at: null, student_status: 'unverified', account_kind: 'student',
      avatar_path: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() } })
    : route.fallback());
  await page.route('https://stuora-test.invalid/rest/v1/rpc/my_student_verification', route => route.fulfill({ json: {
    verified_student: false, via_login_email: false, affiliations: [], pending_requests: [] } }));
  await page.route('https://stuora-test.invalid/functions/v1/institution-email', route =>
    route.fulfill({ json: { status: 'sent', institution: 'GISMA University of Applied Sciences', grantsStudent: true } }));
  await page.route('https://stuora-test.invalid/rest/v1/rpc/confirm_institution_email', route => { confirmCalls++; return route.fulfill({ json: { status: 'expired' } }); });
  await page.goto('/?stuora=profile');
  const card = page.getByTestId('university-verification');
  await card.getByLabel('University email').fill('pat@gisma-student.com');
  await card.getByRole('button', { name: 'Send verification code' }).click();
  // Eight characters but not digits: the field accepts it, the client refuses it.
  await card.getByLabel('Verification code', { exact: true }).fill('12a45b78');
  await card.getByRole('button', { name: 'Confirm code' }).click();
  await expect(card.getByText('Enter the 8-digit code from the email.')).toBeVisible();
  expect(confirmCalls).toBe(0);
});
