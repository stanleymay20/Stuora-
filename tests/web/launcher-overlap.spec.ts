import { expect, test, type Page } from '@playwright/test';
import { asStudent, backend } from './account-fixtures';

// U-04: the assistant launcher must not cover an interactive control, a result count or the
// focused element. Local CI contract with the mocked backend; not real-device evidence.
test.skip(process.env.EXPO_PUBLIC_STUORA_AI_ASSISTANT !== 'enabled', 'Requires the AI assistant build');

async function overlaps(page: Page, strict: boolean) {
  return page.evaluate(strict => {
    const bot = document.querySelector('[data-testid="floating-stuora-bot"]');
    if (!bot) return { bot: false, covered: [] as string[], firstView: [] as string[] };
    const b = bot.getBoundingClientRect();
    const scroller = [...document.querySelectorAll('div')].find(d => d.scrollHeight > d.clientHeight + 4 && getComputedStyle(d).overflowY !== 'visible');
    const max = scroller ? scroller.scrollHeight - scroller.clientHeight : 0;
    const positions = scroller ? Array.from({ length: Math.ceil(max / 120) + 1 }, (_, n) => Math.min(max, n * 120)) : [0];
    // Per control: seen at some position uncovered? (Phones.) Any overlap at all? (Desktop.)
    const seen = new Map<Element, { name: string; free: boolean; hit: number[] }>();
    const counts = new Set<string>();
    for (const y of positions) {
      if (scroller) scroller.scrollTop = y;
      for (const e of document.querySelectorAll('[role=button],[role=link],a,input,textarea,[role=tab],[role=switch],[role=checkbox]')) {
        if (bot.contains(e) || e.contains(bot)) continue;
        const r = e.getBoundingClientRect();
        if (!r.width || !r.height || r.top < 0 || r.bottom > innerHeight) continue;
        const ix = Math.max(0, Math.min(r.right, b.right) - Math.max(r.left, b.left)), iy = Math.max(0, Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top));
        const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
        const bad = strict ? ix * iy > 0 : (cx > b.left && cx < b.right && cy > b.top && cy < b.bottom) || ix * iy > 0.5 * r.width * r.height;
        const entry = seen.get(e) ?? { name: e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 40) ?? '?', free: false, hit: [] };
        if (bad) entry.hit.push(Math.round(y)); else entry.free = true;
        seen.set(e, entry);
      }
      for (const e of document.querySelectorAll('div,span')) {
        const text = e.childNodes.length === 1 && e.firstChild?.nodeType === 3 ? e.textContent!.trim() : '';
        if (!/^\d+ (shown|angezeigt)$/.test(text)) continue;
        const r = e.getBoundingClientRect();
        if (r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom && r.top < innerHeight && r.bottom > 0) counts.add(`count "${text}" @${Math.round(y)}`);
      }
    }
    if (scroller) scroller.scrollTop = 0;
    const entries = [...seen.values()];
    const covered = [...(strict ? entries.filter(x => x.hit.length) : entries.filter(x => !x.free)).map(x => `${x.name} @${x.hit.join(',')}`), ...(strict ? counts : [])];
    return { bot: true, covered, firstView: entries.filter(x => x.hit.includes(0)).map(x => x.name) };
  }, strict);
}

const listing = (n: number) => ({ id: `m-${n}`, owner_id: 'o', kind: 'marketplace', status: 'active', title: `Desk lamp ${n}`, description: 'CI', city: 'Berlin', price_cents: 1000, created_at: '2026-12-22T00:00:00Z', marketplace_details: { item_condition: 'good' }, housing_details: null, listing_media: [] });
for (const viewport of [{ width: 320, height: 700 }, { width: 390, height: 844 }, { width: 1100, height: 800 }, { width: 1280, height: 800 }, { width: 1600, height: 900 }, { width: 1920, height: 1080 }]) {
  test.describe(`${viewport.width} px`, () => {
    test.use({ viewport });
    for (const [name, path, rows] of [['home', '/', 0], ['empty housing', '/?stuora=housing', 0], ['marketplace with results', '/?stuora=marketplace', 30]] as const) {
      test(`launcher covers nothing on ${name}`, async ({ page }) => {
        await asStudent(page); await backend(page);
        if (rows) await page.route('**/rest/v1/listings?*', route => route.request().url().includes('kind=eq.marketplace') ? route.fulfill({ json: Array.from({ length: rows }, (_, n) => listing(n)) }) : route.fallback());
        await page.goto(path);
        await expect(page.getByTestId('floating-stuora-bot')).toBeVisible();
        await page.waitForTimeout(800);
        const result = await overlaps(page, viewport.width >= 768);
        if (result.firstView.length) test.info().annotations.push({ type: 'first view overlap (phone, scrolls free)', description: result.firstView.join('; ') });
        expect(result.covered, JSON.stringify(result.covered)).toEqual([]);
      });
    }
  });
}

for (const viewport of [{ width: 320, height: 700 }, { width: 1280, height: 800 }]) {
  test(`keyboard focus is never hidden behind the launcher at ${viewport.width} px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await asStudent(page); await backend(page);
    await page.route('**/rest/v1/listings?*', route => route.request().url().includes('kind=eq.marketplace') ? route.fulfill({ json: Array.from({ length: 12 }, (_, n) => listing(n)) }) : route.fallback());
    await page.goto('/?stuora=marketplace');
    await expect(page.getByTestId('floating-stuora-bot')).toBeVisible();
    const hidden: string[] = [];
    for (let n = 0; n < 60; n++) {
      await page.keyboard.press('Tab');
      const r = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement | null, bot = document.querySelector('[data-testid="floating-stuora-bot"]');
        if (!e || !bot || bot.contains(e)) return null;
        const a = e.getBoundingClientRect(), b = bot.getBoundingClientRect();
        const cx = (a.left + a.right) / 2, cy = (a.top + a.bottom) / 2;
        return cx > b.left && cx < b.right && cy > b.top && cy < b.bottom ? (e.getAttribute('aria-label') ?? e.textContent?.slice(0, 30) ?? '?') : null;
      });
      if (r) hidden.push(r);
    }
    expect(hidden).toEqual([]);
  });
}
