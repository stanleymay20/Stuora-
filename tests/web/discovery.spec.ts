import { expect, test } from '@playwright/test';
import { account, backend, signin, asStudent, returnToApp } from './account-fixtures';
test('People requires login and reads opted-in profile fields with retry and reload', async ({ page }) => {
  await backend(page); await page.goto('/');
  await page.getByRole('button', { name: 'Browse People', exact: true }).click();
  // Signed out: the student-only gate replaces the directory.
  await expect(page.getByTestId('student-catalogue-gate')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in to browse' })).toBeVisible();
  await account(page); await signin(page);
  let fail = true;
  await page.route('**/rest/v1/profiles?*', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('is_discoverable') !== 'eq.true') return route.fallback();
    expect(params.get('select')).toBe('id,display_name,city,bio');
    if (fail) { fail = false; return route.fulfill({ status: 403, json: { message: 'temporary' } }); }
    return route.fulfill({ json: [{ id: 'person-test', display_name: 'Database student', city: 'Potsdam', bio: 'Public bio from the database' }] });
  });
  if (await page.getByText('Explore', { exact: true }).count()) await page.getByText('Explore', { exact: true }).click();
  else await page.getByText('People', { exact: true }).first().click();
  // Explore shows only the chosen section's categories; People lives under Student Life.
  await page.getByRole('button', { name: 'Open Student Life section' }).click();
  await page.getByRole('button', { name: 'Browse People', exact: true }).click();
  await expect(page.getByText(/Could not load people/)).toBeVisible();
  await page.getByRole('button', { name: 'Retry people' }).click();
  await expect(page.getByText('Database student', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Browse People', exact: true }).click();
  await expect(page.getByText('Public bio from the database')).toBeVisible();
});
test('Savings uses verified backend prices with errors, refresh and no invented account total', async ({ page }) => {
  await backend(page); let rows: unknown[] = []; let fail = true;
  await page.route('**/rest/v1/student_benefits?*', async route => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get('verified_at')).toBe('not.is.null');
    expect(params.get('or')).toMatch(/^\(ends_at\.is\.null,ends_at\.gt\.\d{4}-/);
    if (fail) { fail = false; return route.fulfill({ status: 403, json: { message: 'temporary' } }); }
    return route.fulfill({ json: rows });
  });
  await page.goto('/'); await page.getByRole('button', { name: 'Open Student Savings' }).click();
  await expect(page.getByText(/Could not load benefits/)).toBeVisible();
  await page.getByRole('button', { name: 'Retry benefits' }).click();
  await expect(page.getByText('No verified benefits available yet.')).toBeVisible();
  rows = [{ id: 'test-benefit', title: 'Database offer', sponsor_name: 'Real partner record', original_price_cents: 1250, student_price_cents: 850, currency: 'EUR', description: 'From the backend', eligibility_text: 'Student ID', starts_at: null, ends_at: null, terms_url: 'https://example.invalid/terms', verified_at: '2026-10-01T00:00:00Z' }];
  rows.push({ ...rows[0] as object, id: 'future-benefit', title: 'Not started yet', starts_at: '2099-01-01T00:00:00Z' });
  await returnToApp(page);  // no manual refresh: benefits reload on return to the app
  await expect(page.getByText('Database offer', { exact: true })).toBeVisible();
  await expect(page.getByText('Not started yet')).toHaveCount(0);
  await expect(page.getByText('Funded by Real partner record')).toBeVisible();
  // Amounts follow the app language (English here, on a de-DE device): en-GB format.
  await expect(page.getByText('€12.50', { exact: true })).toBeVisible();
  await expect(page.getByText('€8.50', { exact: true })).toBeVisible();
  await expect(page.getByText('€4.00 (32%)', { exact: true })).toBeVisible();
  await expect(page.getByText(/42,80|Savings this month|Demo Partner/)).toHaveCount(0);
  await page.route('**/rest/v1/student_benefits?*', async route => {
    const kind = new URL(route.request().url()).searchParams.get('offer_kind');
    expect(kind).toBe('eq.subscription');
    return route.fulfill({ json: [{
      ...rows[0] as object, offer_kind: 'subscription', title: 'Test student access',
      student_price_cents: 0, subscription_terms: 'One month free, no card, no renewal.',
      redemption_instructions: 'Verify your student email with the partner.',
      redemption_url: 'https://example.invalid/redeem',
    }] });
  });
  await page.getByRole('button', { name: 'Free subscriptions' }).click();
  await expect(page.getByText('Subscription terms: One month free, no card, no renewal.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Redeem with partner' })).toBeVisible();
  await page.getByRole('button', { name: 'Close Student Savings' }).click();
});

test('People lets members view opt-in public profiles and filter by city without exposing secrets', async ({ page }) => {
  await backend(page);
  await account(page); await signin(page);
  await page.route('**/rest/v1/profiles?*', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('is_discoverable') !== 'eq.true') return route.fallback();
    expect(params.get('select')).toBe('id,display_name,city,bio');
    expect(params.get('email')).toBeNull();
    const city = params.get('city');
    const people = city ? [{ id:'member-1', display_name:'Public member', city:'Potsdam', bio:'Sharing a public academic bio' }]
      : [{ id:'member-1', display_name:'Public member', city:'Potsdam', bio:'Sharing a public academic bio' }];
    return route.fulfill({ json:people });
  });
  // The account helper leaves us on Profile after sign-in. Return to Explore first.
  await page.getByText('Explore', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Open Student Life section' }).click();
  await page.getByRole('button', { name:'Browse People', exact:true }).click();
  await expect(page.getByRole('button',{name:'View Public member profile'})).toBeVisible();
  await page.getByRole('textbox',{name:'Filter people by city'}).fill('Potsdam');
  await expect(page.getByRole('button',{name:'Clear city filter'})).toBeVisible();
  await page.getByRole('button',{name:'View Public member profile'}).click();
  await expect(page.getByText('Sharing a public academic bio',{exact:true})).toBeVisible();
  await expect(page.getByText('Shared publicly with signed-in GISMATE members')).toBeVisible();
  await expect(page.getByText('Private conversations currently begin from real marketplace or housing listings.')).toBeVisible();
  await expect(page.getByText(/@example|phone number|date of birth/i)).toHaveCount(0);
  await page.getByRole('button',{name:'Back to people'}).click();
  await expect(page.getByRole('button',{name:'View Public member profile'})).toBeVisible();
  await page.getByRole('button',{name:'Clear city filter'}).click();
  await expect(page.getByRole('textbox',{name:'Filter people by city'})).toHaveValue('');
});

test('Funding requires student access and remembers self-reported applications on this device', async ({ page }) => {
  await backend(page);
  async function openSavings() {
    await page.goto('/');
    await page.getByRole('button', { name: 'Open Student Savings' }).click();
  }
  const browse = page.getByRole('button', { name: 'Browse scholarships and grants' });
  await openSavings();
  await expect(browse).toHaveCount(0);
  await asStudent(page);
  await openSavings();
  await browse.click();
  await expect(page.getByText('Erasmus+ traineeship abroad', { exact: true })).toBeVisible();
  await expect(page.getByText(/B2 level is accepted, also without a certificate/)).toBeVisible();
  // Verified on fes.de 14 Dec 2026: €992, +€255 with a child, up to €633 gross earnings; the
  // three-semester rule is only on FES's undated English page, so the card says to confirm it.
  await expect(page.getByText(/€992 a month plus health insurance, and €255 more a month if you have a child\. You may earn up to €633 gross/)).toBeVisible();
  await expect(page.getByText(/confirm with FES before applying/)).toBeVisible();
  await expect(page.getByText(/€400/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'FES information in English' })).toBeVisible();
  await page.getByRole('button', { name: 'Save opportunity' }).first().click();
  await expect(page.getByText('My status: Saved')).toBeVisible();
  await page.getByRole('button', { name: 'Mark as applied' }).first().click();
  await expect(page.getByText('My status: Applied')).toBeVisible();
  await openSavings();
  await browse.click();
  await expect(page.getByText('My status: Applied')).toBeVisible();
  await page.getByRole('button', { name: 'Clear status' }).click();
  await expect(page.getByText('My status: Applied')).toHaveCount(0);
});
