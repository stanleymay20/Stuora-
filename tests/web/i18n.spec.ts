import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// German and English from launch (evidence register row 21): device detection, the
// visible Deutsch | English switch, a remembered choice, <html lang>, Stanley's
// section names, and WCAG 2.2 AA in German.
const fresh = { cookies: [], origins: [] };
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.describe('German device, no stored choice', () => {
  test.use({ storageState: fresh, locale: 'de-DE' });
  test('starts in German with the professor\'s three sections, and passes WCAG 2.2 AA', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.getByRole('radio', { name: 'Deutsch', exact: true })).toBeChecked();
    await expect(page.getByText('Nach Kategorie stöbern')).toBeVisible();
    for (const name of ['Uni', 'Leben', 'Karriere & Business']) await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    for (const name of ['Wohnen', 'Stellenangebote', 'Veranstaltungen', 'Marktplatz', 'Gruppen', 'Ausflüge'])
      await expect(page.getByRole('button', { name: `${name} durchsuchen`, exact: true }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(result.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });
});

test.describe('English device, no stored choice', () => {
  test.use({ storageState: fresh, locale: 'en-GB' });
  test('starts in English', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('radio', { name: 'English', exact: true })).toBeChecked();
    await expect(page.getByText('Browse by category')).toBeVisible();
    await expect(page.getByText('Business', { exact: true }).first()).toBeVisible();
  });
});

test.describe('switching', () => {
  test.use({ storageState: fresh, locale: 'en-GB' });
  test('the switch changes every navigation label and html lang at once, and the choice survives a reload', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('radio', { name: 'Deutsch', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.getByText('Nach Kategorie stöbern')).toBeVisible();
    await expect(page.getByText('Browse by category')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.getByRole('radio', { name: 'Deutsch', exact: true })).toBeChecked();
    await page.getByRole('radio', { name: 'English', exact: true }).click();
    await expect(page.getByText('Browse by category')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('gismate:language'))).toBe('en');
  });
});
