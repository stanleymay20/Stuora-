import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { session } from './account-fixtures';

// U-06: "Needs your attention" above the profile form (unread notices, listings to republish, the
// discovery decision), hidden when nothing needs the member; moderation and administration in a
// separate view that only staff can open. Mocked backend: authorization itself is server-side and
// covered by tests/rpc-authorization.test.mjs; this is not staging or device evidence.
const A = session().user;
const B = session('bob@gisma-student.com', '00000000-0000-0000-0000-00000000000b').user;
const subOf = (auth = '') => { try { return JSON.parse(Buffer.from(auth.replace(/^Bearer /, '').split('.')[1], 'base64url').toString()).sub; } catch { return ''; } };

type World = { notices?: { id: string; message: string; read_at: string | null }[]; republish?: boolean; moderator?: string[]; lateRoleMs?: number };
async function world(page: Page, w: World) {
  const reads: string[] = [];
  await page.route('https://stuora-test.invalid/**', async route => {
    const req = route.request(), url = new URL(req.url()), end = url.pathname.split('/').at(-1)!;
    const who = subOf(req.headers()['authorization']);
    if (end === 'token') return route.fulfill({ json: req.postDataJSON()?.email === B.email ? session(B.email, B.id) : session() });
    if (end === 'logout') return route.fulfill({ status: 204 });
    if (end === 'user') return route.fulfill({ json: who === B.id ? B : A });
    if (end === 'profiles') return route.fulfill({ json: { id: who, display_name: 'Member', city: 'Berlin', bio: '', is_discoverable: false, discoverable_consented_at: null, student_status: 'unverified', account_kind: 'student' }, contentType: 'application/vnd.pgrst.object+json' });
    if (end === 'my_student_verification') return route.fulfill({ json: { verified_student: false, via_login_email: false, affiliations: [], pending_requests: [] } });
    if (end === 'am_i_moderator') { if (w.lateRoleMs && who === A.id) await new Promise(r => setTimeout(r, w.lateRoleMs)); return route.fulfill({ json: (w.moderator ?? []).includes(who) }).catch(() => {}); }
    if (end === 'am_i_platform_admin') return route.fulfill({ json: false });
    if (['moderation_queue', 'list_pending_student_activities'].includes(end)) { reads.push(`${end}:${who}`); return route.fulfill({ json: [] }); }
    if (end === 'moderation_notices' && req.method() === 'GET') return route.fulfill({ json: who === A.id ? (w.notices ?? []).map(n => ({ ...n, user_id: A.id, created_at: '2026-12-22T08:00:00Z' })) : [] });
    if (end === 'moderation_notices' && req.method() === 'PATCH') { const id = url.searchParams.get('id')?.replace('eq.', ''); const n = w.notices?.find(x => x.id === id); if (n) n.read_at = '2026-12-22T09:00:00Z'; return route.fulfill({ status: 204, body: '' }); }
    if (end === 'my_republishable_listings') return route.fulfill({ json: w.republish && who === A.id ? ['00000000-0000-0000-0000-00000000a001'] : [] });
    if (end === 'listings' && req.method() === 'GET') return route.fulfill({ json: w.republish && who === A.id ? [{ id: '00000000-0000-0000-0000-00000000a001', title: 'Room near campus', kind: 'housing', city: 'Berlin' }] : [] });
    return route.fulfill({ json: [] });
  });
  return { reads };
}
async function signIn(page: Page, email: string) {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
}
const attention = (page: Page) => page.getByTestId('needs-attention');
const heading = (page: Page) => page.getByRole('heading', { name: 'Needs your attention' });

test('unread notices and listings to republish appear first, above the profile form', async ({ page }) => {
  await world(page, { republish: true, notices: [
    { id: 'n1', message: 'Your GISMATE account suspension was lifted. Appeal accepted Listings closed during the suspension stay closed. You can republish each one from your account page.', read_at: null },
    { id: 'n0', message: 'Thank you for your report. Moderators reviewed it and took action.', read_at: '2026-12-20T08:00:00Z' },
  ] });
  await page.goto('/?stuora=profile'); await signIn(page, A.email);
  await expect(heading(page)).toBeVisible();
  await expect(attention(page).getByText(/suspension was lifted/)).toBeVisible();
  await expect(attention(page).getByText('Room near campus')).toBeVisible();
  // Read notices are folded away, not lost.
  await expect(attention(page).getByText(/took action/)).toHaveCount(0);
  await attention(page).getByRole('button', { name: 'Earlier notices (1)' }).click();
  await expect(attention(page).getByText(/took action/)).toBeVisible();
  const [box, form] = await Promise.all([attention(page).boundingBox(), page.getByLabel('Display name').boundingBox()]);
  expect(box!.y + box!.height).toBeLessThanOrEqual(form!.y);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map(v => v.id)).toEqual([]);
});

test('with nothing to act on, the section takes no space and has no heading', async ({ page }) => {
  await world(page, { notices: [{ id: 'n0', message: 'Thank you for your report. Moderators reviewed it and took action.', read_at: '2026-12-20T08:00:00Z' }] });
  await page.goto('/?stuora=profile'); await signIn(page, A.email);
  await expect(page.getByLabel('Display name')).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
});

test('marking the last unread notice read removes the heading', async ({ page }) => {
  await world(page, { notices: [{ id: 'n1', message: 'Thank you for your report. Moderators reviewed it and took action.', read_at: null }] });
  await page.goto('/?stuora=profile'); await signIn(page, A.email);
  await expect(heading(page)).toBeVisible();
  await attention(page).getByRole('button', { name: 'Mark as read' }).click();
  await expect(heading(page)).toHaveCount(0);
});

test('members never see the staff entry or load staff queues', async ({ page }) => {
  const { reads } = await world(page, {});
  await page.goto('/?stuora=profile'); await signIn(page, A.email);
  await expect(page.getByLabel('Display name')).toBeVisible();
  await expect(page.getByTestId('staff-entry')).toHaveCount(0);
  await expect(page.getByTestId('moderation-queue')).toHaveCount(0);
  expect(reads).toEqual([]);
});

test('staff tools are a separate view; the profile form is not in it; back returns', async ({ page }) => {
  const { reads } = await world(page, { moderator: [A.id] });
  await page.goto('/?stuora=profile'); await signIn(page, A.email);
  await expect(page.getByTestId('moderation-queue')).toHaveCount(0);
  expect(reads).toEqual([]);
  await page.getByTestId('staff-entry').click();
  await expect(page.getByTestId('staff-area')).toBeVisible();
  await expect(page.getByTestId('moderation-queue')).toBeVisible();
  await expect(page.getByLabel('Display name')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back to your account' }).click();
  await expect(page.getByLabel('Display name')).toBeVisible();
  await expect(page.getByTestId('moderation-queue')).toHaveCount(0);
});

test('signing out of a staff view and in as a member shows no staff view, even if a role answer arrives late', async ({ page }) => {
  await world(page, { moderator: [A.id] });
  await page.goto('/?stuora=profile'); await signIn(page, A.email);
  await page.getByTestId('staff-entry').click();
  await expect(page.getByTestId('staff-area')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await signIn(page, B.email);
  await expect(page.getByLabel('Display name')).toBeVisible();
  await expect(page.getByTestId('staff-area')).toHaveCount(0);
  await expect(page.getByTestId('staff-entry')).toHaveCount(0);
});

test('German: heading, staff entry and back are translated', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gismate:language', 'de'));
  await world(page, { moderator: [A.id], notices: [{ id: 'n1', message: 'Thank you for your report. Moderators reviewed it and took action.', read_at: null }] });
  await page.goto('/?stuora=profile');
  await page.getByLabel('E-Mail', { exact: true }).fill(A.email);
  await page.getByLabel('Passwort', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Braucht deine Aufmerksamkeit' })).toBeVisible();
  await page.getByRole('button', { name: /Moderation und Verwaltung/ }).click();
  await expect(page.getByRole('button', { name: 'Zurück zu deinem Konto' })).toBeVisible();
});

test('a late moderator answer for the previous account never gives the next account a staff entry', async ({ page }) => {
  await world(page, { moderator: [A.id], lateRoleMs: 2_500 });
  await page.goto('/?stuora=profile'); await signIn(page, A.email);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();  // before A's answer arrives
  await signIn(page, B.email);
  await page.waitForTimeout(3_500);                                          // A's late "true" has arrived by now
  await expect(page.getByTestId('staff-entry')).toHaveCount(0);
});

// Review of #154: a DIRECT account switch. The stored session is replaced by B's (as another tab or a
// session restore does) and the tab becomes visible again: the auth client re-reads storage and
// announces B with no sign-out or null session in between. No DOM commit of this tab may show B's
// identity together with A's notices, A's staff entry or A's staff view; nothing staff-related is
// requested with B's token.
for (const staffOpen of [true, false]) test(`direct switch A -> B without sign-out (${staffOpen ? 'staff view open' : 'account view'}): no transient A data under B`, async ({ page }) => {
  const SECRET = 'A-ONLY NOTICE: account suspended for review';
  const asked: string[] = [];
  await world(page, { moderator: [A.id], notices: [{ id: 'nA', message: SECRET, read_at: null }] });
  for (const rpc of ['moderation_queue', 'list_pending_student_activities', 'am_i_moderator'])
    await page.route(`**/rest/v1/rpc/${rpc}`, route => { asked.push(`${rpc}:${subOf(route.request().headers()['authorization'])}`); return route.fallback(); });
  await page.goto('/?stuora=profile'); await signIn(page, A.email);
  await expect(page.getByText(SECRET)).toBeVisible();
  if (staffOpen) { await page.getByTestId('staff-entry').click(); await expect(page.getByTestId('staff-area')).toBeVisible(); }
  else await expect(page.getByTestId('staff-entry')).toBeVisible();
  await page.evaluate(([bEmail, secret]) => {
    const w = window as unknown as { leaks: string[] }; w.leaks = [];
    const check = () => {
      const text = document.body.innerText;
      if (!text.includes(bEmail)) return;
      if (text.includes(secret)) w.leaks.push('A notice shown with B');
      for (const id of ['staff-area', 'staff-entry', 'moderation-queue', 'activity-review-queue', 'admin-panel'])
        if (document.querySelector(`[data-testid="${id}"]`)) w.leaks.push(`${id} shown with B`);
    };
    new MutationObserver(check).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  }, [B.email, SECRET]);
  const from = asked.length;
  // Replace the stored session with B's, then hidden -> visible: the client switches to B directly.
  await page.evaluate(value => localStorage.setItem('sb-stuora-test-auth-token', value), JSON.stringify(session(B.email, B.id)));
  for (const visible of [false, true]) await page.evaluate(v => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v ? 'visible' : 'hidden' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));  // reaches window, where auth-js listens
  }, visible);
  await expect(page.getByText(B.email).first()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1_000);
  expect(await page.evaluate(() => (window as unknown as { leaks: string[] }).leaks)).toEqual([]);
  await expect(page.getByText(SECRET)).toHaveCount(0);
  for (const id of ['staff-area', 'staff-entry', 'moderation-queue']) await expect(page.getByTestId(id)).toHaveCount(0);
  const asB = asked.slice(from).filter(x => x.endsWith(`:${B.id}`));
  expect(asB.filter(x => !x.startsWith('am_i_moderator')), 'no staff queue requested with B').toEqual([]);
});

test('roles are checked again when the staff view is opened: a removed role does not open it', async ({ page }) => {
  await world(page, { moderator: [A.id] });
  await page.goto('/?stuora=profile'); await signIn(page, A.email);
  await expect(page.getByTestId('staff-entry')).toBeVisible();
  await page.route('**/rest/v1/rpc/am_i_moderator', route => route.fulfill({ json: false }));   // role removed meanwhile
  await page.getByTestId('staff-entry').click();
  await page.waitForTimeout(500);
  await expect(page.getByTestId('staff-area')).toHaveCount(0);
  await expect(page.getByTestId('staff-entry')).toHaveCount(0);
});
