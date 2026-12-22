import { expect, test, type Page } from '@playwright/test';
import { asStudent, backend } from './account-fixtures';

// UX audit 22 Dec, measured on staging: at 320 px (German) the home Search button sat outside its
// search field (field 32-288 px, button 300-375 px) and the city dialog's first buttons started at
// -155 px, off screen. Both must stay inside their container and the viewport.
test.use({ viewport: { width: 320, height: 700 } });

const searchRow = (page: Page) => page.evaluate(() => {
  const input = document.querySelector('input')!, row = input.parentElement!;
  const button = [...row.querySelectorAll('[role=button]')].pop()!;
  const r = (e: Element) => { const x = e.getBoundingClientRect(); return { left: x.left, right: x.right }; };
  return { row: r(row), button: r(button), text: button.textContent };
});
const dialogButtons = (page: Page, labels: RegExp) => page.evaluate(source => {
  const re = new RegExp(source, 'i');
  return [...document.querySelectorAll('[role=button]')].filter(e => re.test(e.getAttribute('aria-label') || ''))
    .map(e => { const x = e.getBoundingClientRect(); return { label: e.getAttribute('aria-label'), left: x.left, right: x.right }; });
}, labels.source);

for (const [locale, choose, search, labels] of [
  ['en-GB', 'Choose student city', 'Search', /^(Cancel city selection|Check city name|Save student city)$/],
  ['de-DE', 'Studienstadt wählen', 'Suchen', /^(Stadtauswahl abbrechen|Städtenamen prüfen|Studienstadt speichern)$/],
] as const) {
  test.describe(locale, () => {
    test.use({ locale, storageState: { cookies: [], origins: [] } });
    test('home Search button stays inside its field and on screen', async ({ page }) => {
      await asStudent(page); await backend(page);
      await page.goto('/');
      await expect(page.getByRole('button').filter({ hasText: new RegExp(`^${search}$`) }).first()).toBeVisible();
      const m = await searchRow(page);
      expect(m.text).toBe(search);
      expect(m.button.left).toBeGreaterThanOrEqual(m.row.left);
      expect(m.button.right).toBeLessThanOrEqual(m.row.right + 0.5);
      expect(m.button.right).toBeLessThanOrEqual(320);
    });
    test('city dialog buttons stay on screen', async ({ page }) => {
      await asStudent(page); await backend(page);
      await page.goto('/');
      await page.getByRole('button', { name: choose }).first().click();
      await expect(page.getByRole('button', { name: labels.source.split('|').pop()!.replace(/[)$]/g, '') })).toBeVisible();
      const buttons = await dialogButtons(page, labels);
      expect(buttons.length).toBeGreaterThanOrEqual(2);
      for (const b of buttons) { expect(b.left, b.label!).toBeGreaterThanOrEqual(0); expect(b.right, b.label!).toBeLessThanOrEqual(320); }
    });
  });
}
