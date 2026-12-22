import { expect, test } from '@playwright/test';
import { asStudent, backend } from './account-fixtures';

// U-15, feature off: no employer verification is requested and no label is shown.
// Runs in the default build (employer review disabled); local CI contract, not live acceptance.
test.skip(process.env.EXPO_PUBLIC_GISMATE_EMPLOYERS === 'enabled', 'Default build only');

test('with employer review off, job cards make no verification requests and show no label', async ({ page }) => {
  await asStudent(page); await backend(page);
  let checks = 0;
  await page.route('**/rest/v1/rpc/is_employer_job', route => { checks++; return route.fulfill({ json: true }); });
  await page.route('**/rest/v1/listings?*', route => route.request().url().includes('kind=eq.job')
    ? route.fulfill({ json: [{ id: 'j1', owner_id: 'o', title: 'Tutor', city: 'Berlin', description: 'CI', price_cents: 0, created_at: '2026-12-22T00:00:00Z',
        review_status: 'approved', audience: 'members', job_details: { company_name: 'X', compensation_text: 'EUR 20', workplace_mode: 'onsite' } }] })
    : route.fallback());
  await page.goto('/?stuora=jobs');
  await expect(page.getByRole('button', { name: 'View Tutor' })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(checks).toBe(0);
  await expect(page.getByText(/Verified employer|Community post/)).toHaveCount(0);
});
