import { expect, test } from '@playwright/test';
import { asStudent, backend, session } from './account-fixtures';

// Review of #159, F159-01: the catalogue keeps its list during a background reload of the SAME query. That must
// never carry one account's list to the next. App.tsx mounts the catalogue keyed by category and user id; this
// pins it: direct switch A -> B with identical filters, B's answer still pending, then failing, then arriving.
const B = session('bob@gisma-student.com', '00000000-0000-0000-0000-00000000000b');
const subOf = (auth = '') => { try { return JSON.parse(Buffer.from(auth.replace(/^Bearer /, '').split('.')[1], 'base64url').toString()).sub; } catch { return ''; } };
const event = (id: string, title: string) => ({ id, owner_id: 'o-' + id, title, city: 'Berlin', description: 'Synthetic', price_cents: 0,
  created_at: '2026-12-22T00:00:00Z', review_status: 'approved', audience: 'members',
  event_details: { venue_name: 'Campus', starts_at: '2027-02-01T18:00:00Z', ends_at: null, capacity: 20 } });

for (const outcome of ['fails', 'arrives'] as const) {
  test(`direct switch A -> B on the same events list: A's entries are gone at once, also when B's request ${outcome}`, async ({ page }) => {
    await asStudent(page); await backend(page);
    let release = () => {}, readsByB = 0;
    await page.route('**/rest/v1/listings?*', async route => {
      if (route.request().method() !== 'GET' || !route.request().url().includes('kind=eq.event')) return route.fallback();
      if (subOf(route.request().headers()['authorization']) !== B.user.id) return route.fulfill({ json: [event('a-1', 'Only A may see this')] });
      readsByB++;
      await new Promise<void>(r => { release = r; });
      return outcome === 'fails' ? route.fulfill({ status: 500, json: { code: 'XX000', message: 'x' } }) : route.fulfill({ json: [event('b-1', 'Event for B')] });
    });
    await page.goto('/?stuora=events');
    await expect(page.getByText('Only A may see this').first()).toBeVisible();
    await page.evaluate(s => {
      localStorage.setItem('sb-stuora-test-auth-token', JSON.stringify(s));
      new BroadcastChannel('sb-stuora-test-auth-token').postMessage({ event: 'SIGNED_IN', session: s });
    }, B);
    await expect.poll(() => readsByB, 'B asks for its own list').toBeGreaterThan(0);
    await expect(page.getByText('Only A may see this'), 'while B is still waiting').toHaveCount(0);
    release();
    if (outcome === 'arrives') await expect(page.getByText('Event for B').first()).toBeVisible();
    else await page.waitForTimeout(800);
    await expect(page.getByText('Only A may see this'), 'after the answer').toHaveCount(0);
  });
}
