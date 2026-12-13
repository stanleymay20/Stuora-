import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { account, backend, signin } from './account-fixtures';

// WCAG 2.2 AA (axe-core) on the in-app provider details added in PR #67: the
// results list with a saved item, the details view, the saved filter, both
// languages, and the VBB planner inside the details. Same rules as a11y.spec.ts:
// every violation fails, plus aria-prohibited-attr from "incomplete".
test.skip(process.env.EXPO_PUBLIC_STUORA_EXTERNAL_FEEDS !== 'enabled', 'Build with external feeds enabled.');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
async function audit(page: Page, label: string) {
  await page.waitForLoadState('networkidle');
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const problems = [...result.violations, ...result.incomplete.filter(v => v.id === 'aria-prohibited-attr')]
    .map(v => `${label}: ${v.id} (${v.impact ?? 'n/a'}): ${v.nodes.length} × ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`);
  expect(problems, problems.join('\n')).toEqual([]);
  expect(result.passes.length).toBeGreaterThan(10);
}

test('provider details, saving, language switch and VBB planner meet WCAG 2.2 AA', async ({ page }) => {
  await backend(page);
  await page.route('**/rest/v1/listings?*', route => route.fulfill({ json: [] }));
  await page.route('**/functions/v1/external-data', route => {
    const body = route.request().postDataJSON();
    if (body.action === 'status') return route.fulfill({ json: { transit: { environment: 'test' } } });
    return route.fulfill({ json: { sources: [{ id: 'ticketmaster', label: 'Ticketmaster', url: 'https://www.ticketmaster.de/', status: 'ok' }], items: [{
      id: 'ticketmaster:a11y', source: 'ticketmaster', title: 'Accessible concert fixture', subtitle: 'Venue', location: 'Potsdam',
      startsAt: '2027-01-03T19:00:00Z', postedAt: null, url: 'https://www.ticketmaster.de/event/a11y' }] } });
  });
  await account(page); await signin(page);
  await page.getByText('Home', { exact: true }).click();
  await page.getByRole('button', { name: 'Browse Events', exact: true }).first().click();
  await page.getByLabel('Filter listings by city').fill('Potsdam');
  await page.getByRole('radio', { name: 'Deutsch', exact: true }).click();   // audited in German first, then English
  const card = page.getByRole('button', { name: /Accessible concert fixture/ });
  await expect(card).toBeVisible();
  await audit(page, 'results');
  await card.click();
  // Checked at once, not after the page settles: during an opening animation
  // react-native-web exposed aria-modal without a dialog role.
  expect(await page.locator('[aria-modal="true"]:not([role="dialog"])').count(), 'aria-modal without role=dialog while opening').toBe(0);
  const details = page.getByTestId('provider-details');
  await expect(details).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await audit(page, 'details (de)');
  await details.getByRole('button', { name: 'Merken', exact: true }).click();
  await expect(details.getByText('Aus Merkliste entfernen')).toBeVisible();
  await audit(page, 'details saved (de)');
  await page.getByRole('dialog').getByRole('radio', { name: 'English', exact: true }).click();
  await details.getByText('Plan journey').click();
  await expect(details.getByLabel('Destination')).toBeVisible();
  await audit(page, 'details + VBB planner (en)');
  await page.getByRole('button', { name: /‹ Back/ }).click();
  await page.getByText(/Gemerkt in dieser Suche|Saved in these results/).click();
  await audit(page, 'saved filter on');
});
