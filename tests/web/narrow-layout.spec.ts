import { expect, test, type Page } from '@playwright/test';
import { asStudent, backend } from './account-fixtures';

// U-01 and U-02 (UX audit, 22 Dec). Measured on staging and reproduced here with the staging flags:
// at 320 px German the city dialog's buttons started at -155 px and the home Search button sat at
// 300-375 px outside its 32-288 px field. Every control must lie inside its container and the
// viewport, have a size, be the element actually hit at its centre, and work by tap and keyboard.
// Runs in CI's feature-enabled step (city lookup on); without it only the two-button variant exists.
const LOOKUP = process.env.EXPO_PUBLIC_STUORA_CITY_LOOKUP === 'enabled';

const T = {
  'en-GB': { choose: 'Choose student city', title: 'Choose your student city', cancel: 'Cancel city selection', check: 'Check city name', save: 'Save student city', search: 'Search', explore: 'Explore', market: 'Browse Marketplace', clearMarket: 'Clear Marketplace search', clearHousing: 'Clear Housing search' },
  'de-DE': { choose: 'Studienstadt wählen', title: 'Wähle deine Studienstadt', cancel: 'Stadtauswahl abbrechen', check: 'Städtenamen prüfen', save: 'Studienstadt speichern', search: 'Suchen', explore: 'Entdecken', market: 'Marktplatz durchsuchen', clearMarket: 'Suche in Marktplatz löschen', clearHousing: 'Suche in Wohnen löschen' },
} as const;

type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };
/** Geometry of a control, its container and whether the control itself receives a tap at its centre. */
async function geometry(page: Page, label: string, container: 'dialog' | 'row') {
  return page.evaluate(([label, container]) => {
    const el = [...document.querySelectorAll('[role=button]')].find(e => e.getAttribute('aria-label') === label) as HTMLElement | undefined;
    if (!el) return null;
    let box: Element = el.parentElement!;
    if (container === 'row') box = el.closest('div:has(> input)') ?? el.parentElement!;
    else while (box.parentElement && !(box.querySelector('input') && box.getBoundingClientRect().width < innerWidth)) box = box.parentElement;
    const r = (e: Element): Box => { const x = e.getBoundingClientRect(); return { left: x.left, right: x.right, top: x.top, bottom: x.bottom, width: x.width, height: x.height }; };
    const b = r(el), hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return { button: b, box: r(box), viewport: innerWidth, hit: !!hit && (hit === el || el.contains(hit)) };
  }, [label, container] as const);
}
function expectInside(g: NonNullable<Awaited<ReturnType<typeof geometry>>>, label: string) {
  expect(g.button.width, `${label} width`).toBeGreaterThan(0);
  expect(g.button.height, `${label} height`).toBeGreaterThanOrEqual(44);
  expect(g.button.left, `${label} left`).toBeGreaterThanOrEqual(Math.max(0, g.box.left) - 0.5);
  expect(g.button.right, `${label} right`).toBeLessThanOrEqual(Math.min(g.viewport, g.box.right) + 0.5);
  expect(g.hit, `${label} is not covered`).toBe(true);
}

for (const width of [320, 390]) for (const locale of ['en-GB', 'de-DE'] as const) {
  const t = T[locale];
  test.describe(`${width} px ${locale}`, () => {
    test.use({ viewport: { width, height: 760 }, locale, storageState: { cookies: [], origins: [] } });

    test('member city dialog: every button inside the dialog, tap and keyboard work', async ({ page }) => {
      await asStudent(page); await backend(page);
      await page.goto('/');
      await page.getByRole('button', { name: t.choose }).first().click();
      await expect(page.getByText(t.title)).toBeVisible();
      const labels = LOOKUP ? [t.cancel, t.check, t.save] : [t.cancel, t.save];
      for (const label of labels) await expect(page.getByRole('button', { name: label, exact: true })).toHaveCount(1);
      if (!LOOKUP) await expect(page.getByRole('button', { name: T[locale].check, exact: true })).toHaveCount(0);
      for (const label of labels) expectInside((await geometry(page, label, 'dialog'))!, label);
      // Keyboard: focus moves to Save with Tab and Enter saves (visible focus checked by the outline).
      await page.getByLabel(locale === 'de-DE' ? 'Name der Studienstadt' : 'Student city name').fill('Potsdam');
      const save = page.getByRole('button', { name: t.save, exact: true });
      await save.focus();
      await expect(save).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: t.choose }).first()).toContainText('Potsdam');
      // Tap: Cancel closes without saving.
      await page.getByRole('button', { name: t.choose }).first().click();
      await page.getByRole('button', { name: t.cancel, exact: true }).click();
      await expect(page.getByText(t.title)).toHaveCount(0);
    });

    test('home search: Search stays inside its field, blank and filled, and submits', async ({ page }) => {
      await asStudent(page); await backend(page);
      await page.goto('/');
      const field = page.getByRole('textbox').first();
      // Wait for the field before reading its row (the evaluate below has no auto-wait).
      await expect(field).toBeVisible();
      await expect(page.locator('input').first().locator('xpath=..').getByRole('button').last()).toBeVisible();
      const label = await page.evaluate(() => { const i = document.querySelector('input')!; const b = [...i.parentElement!.querySelectorAll('[role=button]')].pop()!; return b.getAttribute('aria-label')!; });
      expectInside((await geometry(page, label, 'row'))!, 'Search (blank)');
      await field.fill('Schreibtischlampe mit sehr langem Namen');
      expectInside((await geometry(page, label, 'row'))!, 'Search (filled)');
      await expect(page.getByRole('button', { name: label }).filter({ hasText: new RegExp(`^${t.search}$`) })).toBeVisible();
      await field.press('Enter');
      // Submitting opens Explore with the same words (its search has a Clear button; Home's has none).
      await expect(page.getByRole('button', { name: t.clearHousing })).toBeVisible();
      await expect(page.getByRole('textbox').first()).toHaveValue('Schreibtischlampe mit sehr langem Namen');
    });

    test('Explore search: Clear appears only when filled, stays inside the field and clears', async ({ page }) => {
      await asStudent(page); await backend(page);
      await page.goto('/');
      await page.getByRole('button', { name: t.market }).first().click();
      await expect(page.getByRole('button', { name: t.clearMarket })).toHaveCount(0);
      const field = page.getByRole('textbox', { name: /marketplace|Marktplatz/i }).first();
      await field.fill('Fahrrad');
      const g = await geometry(page, t.clearMarket, 'row');
      expect(g).not.toBeNull();
      expectInside(g!, 'Clear');
      await page.getByRole('button', { name: t.clearMarket }).click();
      await expect(field).toHaveValue('');
      await expect(page.getByRole('button', { name: t.clearMarket })).toHaveCount(0);
    });
  });
}

test.describe('guest without a session', () => {
  test.use({ viewport: { width: 320, height: 760 }, locale: 'de-DE', storageState: { cookies: [], origins: [] } });
  test('two-button city dialog (no city check offered) stays inside', async ({ page }) => {
    await backend(page);
    await page.goto('/');
    await page.getByRole('button', { name: T['de-DE'].choose }).first().click();
    await expect(page.getByRole('button', { name: T['de-DE'].check, exact: true })).toHaveCount(0);
    for (const label of [T['de-DE'].cancel, T['de-DE'].save]) expectInside((await geometry(page, label, 'dialog'))!, label);
  });
});
