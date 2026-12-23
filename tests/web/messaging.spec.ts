import { Buffer } from 'node:buffer';
import { expect, test, type Page } from '@playwright/test';
import { returnToApp } from './account-fixtures';

const alice = '00000000-0000-0000-0000-000000000001';
const bob = '00000000-0000-0000-0000-000000000002';
const listingId = '00000000-0000-0000-0000-000000000101';
const conversationId = '00000000-0000-0000-0000-000000000201';

function authSession() {
  const now = Math.floor(Date.now() / 1000);
  const user = { id: alice, email: 'alice@gisma-student.com', aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date().toISOString(), email_confirmed_at: new Date().toISOString() };
  const jwt = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: alice, exp: now + 3600, iat: now, role: 'authenticated' })).toString('base64url'), 'test-signature'].join('.');
  return { access_token: jwt, refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user };
}

async function messagingBackend(page: Page) {
  let started = false;
  let listReads = 0;
  const messages: Array<Record<string, string>> = [];
  const profile = { id: alice, display_name: 'Alice', city: 'Berlin', bio: 'Student', is_discoverable: true, student_status: 'unverified', account_kind: 'student', avatar_path: null, created_at: '2026-10-11T10:00:00Z', updated_at: '2026-10-11T10:00:00Z' };
  const listing = {
    id: listingId,
    owner_id: bob,
    kind: 'housing',
    status: 'active',
    title: 'Room near campus',
    description: 'Quiet furnished room.',
    city: 'Berlin',
    price_cents: 62000,
    currency: 'EUR',
    created_at: '2026-10-11T10:00:00Z',
    updated_at: '2026-10-11T10:00:00Z',
    housing_details: { listing_id: listingId, housing_type: 'room', rent_cents: 62000, deposit_cents: null, available_from: null, available_until: null, furnished: true, bills_included: true, room_size_sqm: null },
    marketplace_details: null,
  };
  await page.route('https://stuora-test.invalid/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/token')) return route.fulfill({ json: authSession() });
    if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204 });
    if (url.pathname.endsWith('/profiles') && request.method() === 'GET') return route.fulfill({ json: profile, contentType: 'application/vnd.pgrst.object+json' });
    if (url.pathname.endsWith('/student_benefits') && request.method() === 'GET') return route.fulfill({ json: [] });
    if (url.pathname.endsWith('/listings') && request.method() === 'GET') return route.fulfill({ json: [listing] });
    if (url.pathname.endsWith('/rpc/start_listing_conversation') && request.method() === 'POST') {
      expect(request.postDataJSON()).toEqual({ p_listing_id: listingId });
      started = true;
      return route.fulfill({ json: conversationId });
    }
    if (url.pathname.endsWith('/conversations') && request.method() === 'GET') {
      listReads++;
      return route.fulfill({ json: started ? [{ id: conversationId, title: 'Listing: Room near campus', created_at: '2026-10-11T10:00:00Z' }] : [] });
    }
    if (url.pathname.endsWith('/messages') && request.method() === 'GET') return route.fulfill({ json: messages });
    if (url.pathname.endsWith('/messages') && request.method() === 'POST') {
      const body = request.postDataJSON();
      expect(body.conversation_id).toBe(conversationId);
      expect(body.sender_id).toBe(alice);
      messages.push({ id: `00000000-0000-0000-0000-${String(messages.length + 301).padStart(12, '0')}`, conversation_id: conversationId, sender_id: alice, body: body.body, created_at: '2026-10-11T10:01:00Z' });
      return route.fulfill({ status: 201, json: [] });
    }
    return route.fulfill({ status: 404, json: { message: `Unexpected test endpoint: ${request.method()} ${url.pathname}` } });
  });
  // Another member starts a conversation with this student (server side), and request counts.
  return { incoming: () => { started = true; }, listReads: () => listReads };
}

test('signed-in student can start and persist a listing conversation', async ({ page }) => {
  await messagingBackend(page);
  await page.goto('/');
  await page.getByText('You', { exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill('alice@gisma-student.com');
  await page.getByLabel('Password', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Your GISMATE Passport', { exact: true })).toBeVisible();

  await page.getByText('Home', { exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'View Room near campus' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'View Room near campus' }).first().click();
  await expect(page.getByRole('button', { name: 'Message owner' })).toBeVisible();
  await page.getByRole('button', { name: 'Message owner' }).click();

  await expect(page.getByText('Listing: Room near campus', { exact: true }).first()).toBeVisible();
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Hi, is this room still available?');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(page.getByText('Hi, is this room still available?', { exact: true })).toBeVisible();
  await messagesPersisted(page);
});

async function messagesPersisted(page: Page) {
  await page.reload();  // stronger than the old refresh button: a fresh page must show the stored message
  await openThread(page, 'Listing: Room near campus');
  await expect(page.getByText('Hi, is this room still available?', { exact: true })).toBeVisible();
}

test('Messages show newest entries first and load older history without losing newer replies', async ({ page }) => {
  await messagingBackend(page);
  const calls: Array<{ offset: number; limit: number; order: string | null }> = [];
  const archive = Array.from({ length: 61 }, (_, i) => ({
    id: `00000000-0000-0000-0000-${String(i + 401).padStart(12, '0')}`,
    conversation_id: conversationId,
    sender_id: bob,
    body: `Archive message ${i + 1}`,
    created_at: new Date(Date.UTC(2026, 9, 11, 10, 0, i)).toISOString(),
  })).reverse();
  await page.route('**/rest/v1/messages?*', async route => {
    const request = route.request();
    if (request.method() !== 'GET') return route.fallback();
    const url = new URL(request.url());
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const limit = Number(url.searchParams.get('limit') ?? 100);
    const order = url.searchParams.get('order');
    calls.push({ offset, limit, order });
    await route.fulfill({ json: archive.slice(offset, offset + limit) });
  });
  await page.goto('/');
  await page.getByText('You', { exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill('alice@gisma-student.com');
  await page.getByLabel('Password', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Your GISMATE Passport', { exact: true })).toBeVisible();
  await page.getByText('Home', { exact: true }).first().click();
  await page.getByRole('button', { name: 'View Room near campus' }).first().click();
  await page.getByRole('button', { name: 'Message owner' }).click();
  await expect(page.getByText('Archive message 61', { exact: true })).toBeVisible();
  await expect(page.getByText('Archive message 1', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Load older messages' })).toBeVisible();
  expect(calls.some(x => x.offset === 0 && x.limit === 51 && x.order?.includes('created_at.desc'))).toBe(true);
  await page.getByRole('button', { name: 'Load older messages' }).click();
  await expect(page.getByText('Archive message 1', { exact: true })).toBeVisible();
  await expect(page.getByText('Archive message 61', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load older messages' })).toHaveCount(0);
  expect(calls.some(x => x.offset === 0 && x.limit === 101)).toBe(true);
});

test('private inbox clears an unsent draft on thread switch and does not mislabel read errors as an empty chat', async ({ page }) => {
  await messagingBackend(page);
  const secondConversation = '00000000-0000-0000-0000-000000000222';
  await page.route('**/rest/v1/conversations?*', async route => route.fulfill({ json: [
    { id: conversationId, title: 'Listing: Room near campus', created_at: '2026-10-11T10:00:00Z' },
    { id: secondConversation, title: 'Listing: Marketplace desk', created_at: '2026-10-11T09:00:00Z' },
  ] }));
  let failMessages = false;
  await page.route('**/rest/v1/messages?*', async route => failMessages
    ? route.fulfill({ status: 403, json: { code: '42501', message: 'Read restricted' } })
    : route.fulfill({ json: [] }));
  await page.goto('/?stuora=profile');
  await page.getByLabel('Email', { exact: true }).fill('alice@gisma-student.com');
  await page.getByLabel('Password', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Your GISMATE Passport', { exact: true })).toBeVisible();
  await page.goto('/?stuora=messages');
  await openThread(page, 'Listing: Room near campus');
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Draft for one recipient only');
  await openThread(page, 'Listing: Marketplace desk');
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeDisabled();
  failMessages = true;
  await returnToApp(page);
  await expect(page.getByText('Could not load messages. Check your connection and retry.', { exact: true })).toBeVisible();
  await expect(page.getByText('No messages yet. Say hello.', { exact: true })).toHaveCount(0);
});

test('a delayed send completion never clears a newly selected conversation draft', async ({ page }) => {
  await messagingBackend(page);
  const other = '00000000-0000-0000-0000-000000000333';
  await page.route('**/rest/v1/conversations?*', async route => route.fulfill({ json: [
    { id: conversationId, title: 'Listing: Room near campus', created_at: '2026-10-11T10:00:00Z' },
    { id: other, title: 'Listing: Other student item', created_at: '2026-10-11T09:00:00Z' },
  ] }));
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  let started!: () => void;
  const requested = new Promise<void>(resolve => { started = resolve; });
  // Match REST collection with or without query params (PostgREST may append columns).
  await page.route('**/rest/v1/messages**', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [] });
    if (route.request().method() !== 'POST') return route.fallback();
    expect(route.request().postDataJSON()).toMatchObject({
      conversation_id: conversationId, sender_id: alice, body: 'Message sent to the first listing',
    });
    started();
    await blocked;
    await route.fulfill({ status: 201, json: [] });
  });
  await page.goto('/?stuora=profile');
  await page.getByLabel('Email', { exact: true }).fill('alice@gisma-student.com');
  await page.getByLabel('Password', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Your GISMATE Passport', { exact: true })).toBeVisible();
  await page.goto('/?stuora=messages');
  await openThread(page, 'Listing: Room near campus');
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Message sent to the first listing');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await requested;
  await openThread(page, 'Listing: Other student item');
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('');
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Private new draft to second student');
  release();
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveValue('Private new draft to second student');
  await expect(page.getByText('Could not send your message. Your text is preserved; check your connection and retry.')).toHaveCount(0);
});

// Phones show the conversation list and one conversation as separate screens.
async function openThread(page: Page, title: string) {
  const back = page.getByRole('button', { name: 'Back to conversations' });
  if (await back.count()) await back.click();
  await page.getByRole('button', { name: `Open conversation ${title}` }).click();
}

// Review of #153: a recipient who keeps an EMPTY inbox open in the foreground sees a new incoming
// conversation without leaving, reloading or backgrounding; checks are bounded and pause in the background.
test('an empty inbox left open discovers a new incoming conversation, with bounded checks', async ({ page }) => {
  await page.clock.install();
  const backend = await messagingBackend(page);
  await page.goto('/?stuora=profile');
  await page.getByLabel('Email', { exact: true }).fill('alice@gisma-student.com');
  await page.getByLabel('Password', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Your GISMATE Passport', { exact: true })).toBeVisible();
  await page.getByText('Messages', { exact: true }).first().click();
  // The empty state shows only after the first list read answered. Without this wait the 31 s clock jump below can
  // overtake that read, trip its 15 s timeout and show "Could not load conversations" instead (CI run 51194219914).
  await expect(page.getByText('No conversations yet', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Open conversation / })).toHaveCount(0);
  const before = backend.listReads();
  backend.incoming();
  await page.clock.fastForward(31_000);
  await expect(page.getByRole('button', { name: 'Open conversation Listing: Room near campus' })).toBeVisible();
  // No spinner flash for a silent check, and at most one list read per 30 s while open.
  expect(backend.listReads() - before).toBeLessThanOrEqual(2);
  const visibleReads = backend.listReads();
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.clock.fastForward(5 * 31_000);
  expect(backend.listReads(), 'no checks while the app is in the background').toBe(visibleReads);
});

test('a failed silent check keeps the inbox as it was, without an error banner', async ({ page }) => {
  await page.clock.install();
  const backend = await messagingBackend(page);
  await page.goto('/?stuora=profile');
  await page.getByLabel('Email', { exact: true }).fill('alice@gisma-student.com');
  await page.getByLabel('Password', { exact: true }).fill('correct-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Your GISMATE Passport', { exact: true })).toBeVisible();
  backend.incoming();
  await page.getByText('Messages', { exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'Open conversation Listing: Room near campus' })).toBeVisible();
  await page.route('**/rest/v1/conversations?**', route => route.fulfill({ status: 500, json: { message: 'down' } }));
  await page.clock.fastForward(31_000);
  await page.waitForTimeout(300);
  await expect(page.getByRole('button', { name: 'Open conversation Listing: Room near campus' })).toBeVisible();
  await expect(page.getByText(/Could not load conversations/)).toHaveCount(0);
  await expect(page.getByLabel('Loading conversations')).toHaveCount(0);
});
