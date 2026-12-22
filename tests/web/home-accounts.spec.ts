import { expect, test, type Page } from '@playwright/test';
import { session } from './account-fixtures';

// The app stays mounted when the signed-in account changes (Root.tsx). The start page holds its previews'
// city and the tile layout once the tiles are shown, so that a tap is never lost. That held state must
// belong to one account: another account (or a guest) starts afresh and never sees the previous city.
const A = { id: '00000000-0000-0000-0000-00000000000a', email: 'alice@gisma-student.com', city: 'Berlin', name: 'Alice' };
const B = { id: '00000000-0000-0000-0000-00000000000b', email: 'bob@gisma-student.com', city: 'Hamburg', name: 'Bob' };
const people = [A, B];
type Seen = { who: string; city: string };

function sub(auth: string | undefined) {
  try { return JSON.parse(Buffer.from((auth ?? '').replace(/^Bearer /, '').split('.')[1] ?? '', 'base64url').toString()).sub as string; } catch { return ''; }
}

async function twoAccounts(page: Page, opts: { lateFor?: string; lateMs?: number; saved?: Record<string, string> } = {}) {
  const seen: Seen[] = [];
  let deleted = 0;
  if (opts.saved) await page.addInitScript(saved => { for (const [k, v] of Object.entries(saved)) localStorage.setItem('stuora.selected-city.' + k, v); }, opts.saved);
  await page.route('https://stuora-test.invalid/**', async route => {
    const req = route.request(); const url = new URL(req.url()); const who = sub(req.headers()['authorization']);
    const person = people.find(p => p.id === who);
    if (url.pathname.endsWith('/token')) {
      const p = people.find(x => x.email === req.postDataJSON()?.email) ?? A;
      return route.fulfill({ json: session(p.email, p.id) });
    }
    if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204 });
    if (url.pathname.endsWith('/user')) return person ? route.fulfill({ json: session(person.email, person.id).user }) : route.fulfill({ status: 401, json: { msg: 'not signed in' } });
    if (url.pathname.endsWith('/functions/v1/delete-account')) { deleted++; return route.fulfill({ json: { ok: true } }); }
    if (url.pathname.endsWith('/rpc/my_student_verification')) return route.fulfill({ json: { verified_student: true, via_login_email: true, affiliations: [], pending_requests: [] } });
    if (url.pathname.includes('/rpc/')) return route.fulfill({ json: false });
    if (url.pathname.endsWith('/profiles') && req.method() === 'GET') {
      const id = url.searchParams.get('id')?.replace('eq.', '');
      const p = people.find(x => x.id === id);
      const row = p && { id: p.id, display_name: p.name, city: p.city, account_kind: 'student', student_status: 'verified', is_discoverable: false, avatar_path: null };
      return route.fulfill({ json: req.headers()['accept']?.includes('object') ? row : [row], contentType: req.headers()['accept']?.includes('object') ? 'application/vnd.pgrst.object+json' : 'application/json' });
    }
    if (url.pathname.endsWith('/listings') && req.method() === 'GET') {
      const city = [...url.searchParams.entries()].find(([k, v]) => k.endsWith('city') && v.startsWith('ilike'))?.[1].replace(/^ilike\.\*?%?|%$|\*$/g, '') ?? '';
      seen.push({ who: person?.name ?? 'guest', city: decodeURIComponent(city) });
      if (opts.lateFor && person?.name === opts.lateFor) await new Promise(f => setTimeout(f, opts.lateMs ?? 6000));
      return route.fulfill({ json: [] }).catch(() => { /* the page went on without it */ });
    }
    return route.fulfill({ json: [] });
  });
  await page.addInitScript(() => {
    const tops: { y: number; t: number }[] = []; (window as unknown as { tops: typeof tops }).tops = tops;
    const watch = () => { const tile = document.querySelector('[aria-label="Browse Marketplace"]'); if (tile) { let y = tile.getBoundingClientRect().top; for (let e = tile.parentElement; e; e = e.parentElement) y += e.scrollTop; y = Math.round(y); if (tops.at(-1)?.y !== y) tops.push({ y, t: performance.now() }); } requestAnimationFrame(watch); };
    document.addEventListener('DOMContentLoaded', watch);
  });
  return { seen, deleted: () => deleted };
}

const you = (page: Page) => page.getByText('You', { exact: true }).first();
async function signIn(page: Page, who: typeof A) {
  await you(page).click();
  await page.getByLabel('Email', { exact: true }).fill(who.email);
  await page.getByLabel('Password', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
}
async function signOut(page: Page) {
  await you(page).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
}
const homeTab = (page: Page) => page.getByText('Home', { exact: true }).first();
// The member's start page settles: both previews have asked for this account's city and the tiles show.
async function homeOf(page: Page, seen: Seen[], who: typeof A, city: string) {
  await homeTab(page).click();
  await expect.poll(() => seen.filter(s => s.who === who.name && s.city === city).length, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole('button', { name: 'Browse Marketplace', exact: true })).toBeVisible();
}
// After the tiles have appeared for this account they stay where they are and remain usable.
async function tilesStay(page: Page) {
  const tile = page.getByRole('button', { name: 'Browse Marketplace', exact: true });
  await expect(tile).toBeVisible();
  const from = await page.evaluate(() => performance.now());
  await page.waitForTimeout(2500);
  const ys = await page.evaluate(t => (window as unknown as { tops: { y: number; t: number }[] }).tops.filter((p, i, all) => p.t >= t || all[i + 1]?.t >= t || i === all.length - 1).map(p => p.y), from);
  expect(Math.max(...ys) - Math.min(...ys), `positions: ${ys}`).toBeLessThanOrEqual(8);
  await tile.click();
  await expect(page).toHaveURL(/stuora=marketplace/);
}
const not = (seen: Seen[], who: string, city: string) => expect(seen.filter(s => s.who === who && s.city === city), `${who} must never load ${city}`).toEqual([]);

test('guest, then member: the member gets a fresh start page with their own city', async ({ page }) => {
  const { seen } = await twoAccounts(page, { saved: { guest: 'Dresden' } });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Browse Marketplace', exact: true })).toBeVisible();
  await signIn(page, A);
  await homeOf(page, seen, A, 'Berlin');
  not(seen, 'Alice', 'Dresden'); not(seen, 'Alice', '');
  await tilesStay(page);
});

test('member A, then member B with different saved cities: B never sees A\'s city', async ({ page }) => {
  const { seen } = await twoAccounts(page, { saved: { [A.id]: 'München', [B.id]: 'Köln' } });
  await page.goto('/');
  await signIn(page, A);
  await homeOf(page, seen, A, 'München');
  await signOut(page);
  await signIn(page, B);
  await homeOf(page, seen, B, 'Köln');
  not(seen, 'Bob', 'München'); not(seen, 'Bob', 'Berlin'); not(seen, 'Bob', 'Hamburg');
  await tilesStay(page);
});

test('member A, then member B without a saved city: B gets their profile city', async ({ page }) => {
  const { seen } = await twoAccounts(page);
  await page.goto('/');
  await signIn(page, A);
  await homeOf(page, seen, A, 'Berlin');
  await signOut(page);
  await signIn(page, B);
  await homeOf(page, seen, B, 'Hamburg');
  not(seen, 'Bob', 'Berlin');
  await tilesStay(page);
});

test('account deletion, then another account signs in: nothing of the deleted account is used', async ({ page }) => {
  const { seen, deleted } = await twoAccounts(page, { saved: { [A.id]: 'München' } });
  await page.goto('/');
  await signIn(page, A);
  await homeOf(page, seen, A, 'München');
  await you(page).click();
  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByLabel('Password to confirm deletion').fill('correct horse battery');
  await page.getByLabel('Confirmation phrase').fill('DELETE MY ACCOUNT');
  await page.getByRole('button', { name: 'Permanently delete' }).click();
  await expect.poll(deleted).toBe(1);
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible({ timeout: 10_000 });
  await signIn(page, B);
  await homeOf(page, seen, B, 'Hamburg');
  not(seen, 'Bob', 'München'); not(seen, 'Bob', 'Berlin');
  await tilesStay(page);
});

test('previews of A that answer late, after the switch to B, change nothing on B\'s start page', async ({ page }) => {
  test.setTimeout(60_000);
  const { seen } = await twoAccounts(page, { lateFor: 'Alice', lateMs: 7000 });
  await page.goto('/');
  await signIn(page, A);
  await homeTab(page).click();
  await expect.poll(() => seen.filter(s => s.who === 'Alice').length).toBeGreaterThanOrEqual(1);
  await signOut(page);
  await signIn(page, B);
  await homeOf(page, seen, B, 'Hamburg');
  // A's answers arrive while B's start page is shown.
  await page.waitForTimeout(7500);
  await expect(page.getByText('These listings are taking longer to load. Open them with "See all".')).toHaveCount(0);
  not(seen, 'Bob', 'Berlin');
  await tilesStay(page);
});
