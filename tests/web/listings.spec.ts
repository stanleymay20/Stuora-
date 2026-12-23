import { expect, test, type Page } from '@playwright/test';
import { account, session, signin, asStudent, returnToApp } from './account-fixtures';
const userId = session().user.id;
const SAVED_NOTICE = process.env.EXPO_PUBLIC_STUORA_LISTING_PHOTOS === 'enabled'
  ? 'Listing saved. You can add up to 6 photos below.'
  : 'Listing saved. Photo uploads are temporarily paused while GISMATE completes secure processing.';
type Media = { id: string; listing_id: string; object_path: string; sort_order: number; created_at: string };
type Stored = { id: string; owner_id: string; kind: string; status: string; title: string; description: string; city: string; price_cents: number; housing_details: Record<string, unknown> | null; marketplace_details: Record<string, unknown> | null; listing_media: Media[] };
const pixelPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zuz0AAAAASUVORK5CYII=', 'base64');
// Deliberately insert a GPS text chunk: only scrubbed bytes may be uploaded.
function api() {
  const rows: Stored[] = [];
  let failure = '';
  let sequence = 10;
  let mediaSequence = 1;
  const uploadedPhotos: Buffer[] = [];
  const saved = new Set<string>();
  return {
    rows, uploadedPhotos, saved, fail: (endpoint: string) => { failure = endpoint; },
    install: async (page: Page) => {
      await page.route('https://stuora-test.invalid/**', async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.pathname.endsWith('/token')) return route.fulfill({ json: session() });
        if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204 });
        if (url.pathname.endsWith('/profiles')) return route.fulfill({ json: { id: userId, display_name: 'Alice Student', city: 'Berlin', bio: '', student_status: 'unverified', is_discoverable: true }, contentType: 'application/vnd.pgrst.object+json' });
        if (url.pathname.includes('/storage/v1/object/public/listing-media/')) return route.fulfill({ body: pixelPng, contentType: 'image/png' });
        if (url.pathname.startsWith('/storage/v1/object/listing-media/') && req.method() === 'POST') {
          const path = decodeURIComponent(url.pathname.slice('/storage/v1/object/listing-media/'.length));
          uploadedPhotos.push(req.postDataBuffer() ?? Buffer.alloc(0));
          return route.fulfill({ status: 200, json: { Key: `listing-media/${path}` } });
        }
        if (url.pathname === '/storage/v1/object/listing-media' && req.method() === 'DELETE') return route.fulfill({ status: 200, json: [] });
        const endpoint = url.pathname.split('/').at(-1)!;
        if (failure === endpoint) { failure = ''; return route.fulfill({ status: 403, json: { message: 'Controlled test error', code: '42501' } }); }
        if (endpoint === 'saved_listings') {
          const listingId = url.searchParams.get('listing_id')?.replace('eq.', '');
          if (req.method() === 'POST') {
            const body = req.postDataJSON();
            expect(body.user_id).toBe(userId);
            saved.add(body.listing_id);
            return route.fulfill({ status: 201, json: {} });
          }
          if (req.method() === 'DELETE') {
            expect(url.searchParams.get('user_id')).toBe('eq.' + userId);
            if (listingId) saved.delete(listingId);
            return route.fulfill({ status: 204 });
          }
          if (req.method() === 'GET' && url.searchParams.get('select')?.includes('listings!inner')) {
            const rowsSaved = rows.filter(r => saved.has(r.id) && r.status === 'active' &&
              url.searchParams.get('listings.kind') === 'eq.' + r.kind);
            return route.fulfill({ json: rowsSaved.map(r => ({ listing_id: r.id, listings: r })) });
          }
          const found = listingId && saved.has(listingId) ? { listing_id: listingId } : null;
          return route.fulfill({ json: found, contentType: 'application/vnd.pgrst.object+json' });
        }
        if (endpoint === 'save_student_listing') {
          const args = req.postDataJSON();
          expect(args).not.toHaveProperty('owner_id'); expect(args).not.toHaveProperty('status');
          expect(args.p_price_cents).toBeGreaterThanOrEqual(0);
          const id = args.p_id ?? `00000000-0000-0000-0000-${String(sequence++).padStart(12, '0')}`;
          const previous = rows.find(r => r.id === id);
          const item: Stored = { id, owner_id: userId, kind: args.p_kind, status: 'active', title: args.p_title, description: args.p_description, city: args.p_city, price_cents: args.p_price_cents, housing_details: args.p_kind === 'housing' ? { listing_id: id, housing_type: args.p_housing_type, rent_cents: args.p_price_cents, furnished: args.p_furnished, bills_included: args.p_bills_included } : null, marketplace_details: args.p_kind === 'marketplace' ? { listing_id: id, item_condition: args.p_condition, pickup_only: true, quantity: 1 } : null, listing_media: previous?.listing_media ?? [] };
          const index = rows.findIndex(r => r.id === id); if (index < 0) rows.push(item); else rows[index] = item;
          return route.fulfill({ json: id });
        }
        if (endpoint === 'listing_media') {
          if (req.method() === 'POST') {
            const input = req.postDataJSON();
            const media: Media = { id: `media-${mediaSequence++}`, listing_id: input.listing_id, object_path: input.object_path, sort_order: input.sort_order, created_at: new Date().toISOString() };
            const row = rows.find(item => item.id === input.listing_id); if (row) row.listing_media.push(media);
            return route.fulfill({ json: media, contentType: 'application/vnd.pgrst.object+json' });
          }
          if (req.method() === 'DELETE') {
            const mediaId = url.searchParams.get('id')?.replace('eq.', '');
            for (const row of rows) row.listing_media = row.listing_media.filter(media => media.id !== mediaId);
            return route.fulfill({ status: 204 });
          }
        }
        if (endpoint === 'listings') {
          if (req.method() === 'PATCH') {
            expect(url.searchParams.get('owner_id')).toBe(`eq.${userId}`);
            expect(req.postDataJSON()).toEqual({ status: 'closed' });
            expect(url.searchParams.get('status')).toBe('eq.active');
            const item = rows.find(r => `eq.${r.id}` === url.searchParams.get('id'))!; item.status = 'closed';
            return route.fulfill({ json: { id: item.id }, contentType: 'application/vnd.pgrst.object+json' });
          }
          const idFilter = url.searchParams.get('id');
          if (idFilter) {
            const item = rows.find(r => `eq.${r.id}` === idFilter);
            return item ? route.fulfill({ json: item, contentType: 'application/vnd.pgrst.object+json' }) : route.fulfill({ status: 406, json: { message: 'Not found' } });
          }
          const filtered = rows.filter(r => `eq.${r.kind}` === url.searchParams.get('kind') && (!url.searchParams.has('status') || `eq.${r.status}` === url.searchParams.get('status')) && (!url.searchParams.has('owner_id') || `eq.${r.owner_id}` === url.searchParams.get('owner_id')) && (!url.searchParams.has('title') || r.title.toLowerCase().includes(url.searchParams.get('title')!.slice(7, -1).toLowerCase())));
          return route.fulfill({ json: filtered.slice(Number(url.searchParams.get('offset') ?? 0), Number(url.searchParams.get('offset') ?? 0) + Number(url.searchParams.get('limit') ?? 1000)) });
        }
        return route.fulfill({ status: 404, json: { message: `Unexpected endpoint ${endpoint}` } });
      });
    },
  };
}
async function explore(page: Page, category: string) {
  if (await page.getByText('Explore', { exact: true }).count()) await page.getByText('Explore', { exact: true }).click();
  else await page.getByText(category, { exact: true }).first().click();
  // Explore shows one section at a time (University / Student Life / Careers & Marketplace).
  const browse = page.getByRole('button', { name: `Browse ${category}`, exact: true });
  if (!(await browse.count())) {
    const section = ['Marketplace', 'Jobs'].includes(category) ? 'Careers & Marketplace' : category === 'Groups' ? 'University' : 'Student Life';
    await page.getByRole('button', { name: `Open ${section} section` }).click();
  }
  await browse.click();
}
for (const category of ['Housing', 'Marketplace']) for (const closure of ['archive', 'fulfil']) {
  test(`${category}: publish, second-client read, reload, edit and ${closure}`, async ({ page, browser }) => {
    const data = api(); await data.install(page); await account(page); await signin(page);
    await expect(page.getByLabel('Display name')).toHaveValue('Alice Student');
    await page.getByRole('button', { name: 'Create listing', exact: true }).click();
    await page.getByRole('button', { name: `Post ${category}`, exact: true }).click();
    await page.getByLabel('Listing title').fill(`${category} from Alice`);
    await page.getByLabel('Listing description').fill('A real persistent student listing');
    await page.getByLabel('Listing city').fill('Aachen');
    await page.getByLabel(category === 'Housing' ? 'Monthly rent (EUR)' : 'Price (EUR)').fill(category === 'Housing' ? '650.25' : '0');
    await page.getByRole('button', { name: 'Publish listing', exact: true }).click();
    await expect(page.getByText(SAVED_NOTICE)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Add photo/ })).toHaveCount(process.env.EXPO_PUBLIC_STUORA_LISTING_PHOTOS === 'enabled' ? 1 : 0);
    expect(data.rows[0].price_cents).toBe(category === 'Housing' ? 65025 : 0);
    const secondContext = await browser.newContext(); const second = await secondContext.newPage();
    // The second client is another GISMA student: the catalogue is student-only.
    await asStudent(second, 'bob@gisma-student.com', '00000000-0000-0000-0000-000000000002');
    await data.install(second); await second.goto('/'); await explore(second, category);
    await second.getByRole('button', { name: `View ${category} from Alice` }).click();
    await expect(second.getByText('A real persistent student listing')).toBeVisible();
    await expect(second.getByRole('button', { name: 'Edit listing', exact: true })).toHaveCount(0);
    await page.reload(); await explore(page, category);
    await page.getByRole('button', { name: `View ${category} from Alice` }).click();
    if (test.info().project.name === 'mobile-web') {
      const savings = await page.getByRole('button', { name: 'Open Student Savings' }).boundingBox();
      const nav = await page.getByRole('button', { name: 'Create listing', exact: true }).boundingBox();
      expect(savings!.y + savings!.height).toBeLessThanOrEqual(nav!.y);
    }
    await page.screenshot({ path: test.info().outputPath('listing-detail.png') });
    await page.getByRole('button', { name: 'Edit listing', exact: true }).click();
    await page.getByLabel('Listing title').fill(`${category} edited`);
    await page.getByRole('button', { name: 'Save listing changes' }).click();
    await expect(page.getByText(SAVED_NOTICE)).toBeVisible();
    await expect(page.getByText(`${category} edited`, { exact: true })).toBeVisible();
    const action = closure === 'archive' ? 'Archive listing' : category === 'Housing' ? 'Mark room as taken' : 'Mark as sold';
    const confirm = closure === 'archive' ? 'Confirm archive' : category === 'Housing' ? 'Confirm room taken' : 'Confirm sold';
    await expect(second.getByRole('button', { name: action, exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: action, exact: true }).click();
    await page.getByRole('button', { name: 'Keep listing', exact: true }).click();
    expect(data.rows[0].status).toBe('active');
    await page.getByRole('button', { name: action, exact: true }).click();
    data.fail('listings');
    await page.getByRole('button', { name: confirm, exact: true }).click();
    await expect(page.getByText('Could not close the listing. Refresh to check its status, then retry.')).toBeVisible();
    expect(data.rows[0].status).toBe('active');
    await page.getByRole('button', { name: confirm, exact: true }).click();
    await expect(page.getByText(closure === 'archive' ? 'Listing archived. It is no longer publicly discoverable.' : `${category === 'Housing' ? 'Room marked as taken.' : 'Item marked as sold.'} The listing is closed and no longer publicly discoverable. New messages are disabled.`)).toBeVisible();
    await second.reload(); await explore(second, category);
    await expect(second.getByText(`No ${category.toLowerCase()} listings found.`)).toBeVisible();
    await page.getByRole('button', { name: 'My listings', exact: true }).click();
    await page.getByRole('button', { name: `View ${category} edited` }).click();
    await expect(page.getByText('Aachen · No longer available')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit listing', exact: true })).toHaveCount(0);
    await secondContext.close();
  });
}

test('GISMATE paused-photo release blocks direct Storage uploading for owners and visitors', async ({page,browser}) => {
  test.skip(process.env.EXPO_PUBLIC_STUORA_LISTING_PHOTOS === 'enabled', 'Build has trusted listing photos enabled');
  const data=api(); await data.install(page); await account(page); await signin(page);
  await page.getByRole('button',{name:'Create listing',exact:true}).click();
  await page.getByRole('button',{name:'Post Marketplace',exact:true}).click();
  await page.getByLabel('Listing title').fill('Media desk');
  await page.getByLabel('Listing city').fill('Aachen');
  await page.getByLabel('Price (EUR)').fill('25');
  await page.getByRole('button',{name:'Publish listing',exact:true}).click();
  await expect(page.getByText(SAVED_NOTICE)).toBeVisible();
  await expect(page.getByRole('button',{name:/^Add photo/})).toHaveCount(0);
  await expect(page.getByText('Photo uploads are temporarily paused while GISMATE completes secure processing.', { exact: true })).toBeVisible();
  expect(data.uploadedPhotos).toHaveLength(0);
  await page.reload(); await explore(page,'Marketplace');
  await page.getByRole('button',{name:'My listings',exact:true}).click();
  await page.getByRole('button',{name:'View Media desk'}).click();
  await expect(page.getByRole('button',{name:/^Add photo/})).toHaveCount(0);
  const visitor=await browser.newContext(),other=await visitor.newPage();
  await asStudent(other,'bob@gisma-student.com','00000000-0000-0000-0000-000000000002');
  await data.install(other); await other.goto('/'); await explore(other,'Marketplace');
  await other.getByRole('button',{name:'View Media desk'}).click();
  await expect(other.getByRole('button',{name:/^Add photo/})).toHaveCount(0);
  await expect(other.getByRole('button',{name:/^Remove photo/})).toHaveCount(0);
  expect(data.uploadedPhotos).toHaveLength(0);
  await visitor.close();
});

test('anonymous posting gate, listing read failure, validation and save retry preserve input', async ({ page }) => {
  const data = api(); await data.install(page); await page.goto('/');
  await page.getByRole('button', { name: 'Create listing', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open account' })).toBeVisible();
  await expect(page.getByLabel('Listing title')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open account' }).click(); await signin(page);
  await expect(page.getByLabel('Display name')).toHaveValue('Alice Student');
  await page.getByRole('button', { name: 'Create listing', exact: true }).click();
  await page.getByRole('button', { name: 'Publish listing', exact: true }).click();
  await expect(page.getByText('Title must be between 3 and 140 characters.')).toBeVisible();
  await page.getByLabel('Listing title').fill('Desk from Alice');
  await page.getByLabel('Listing city').fill('Aachen');
  await page.getByLabel('Price (EUR)').fill('-1');
  await page.getByRole('button', { name: 'Publish listing', exact: true }).click();
  await expect(page.getByText(/Enter a price in euros from 0 to 9,999,999.99/)).toBeVisible(); expect(data.rows).toHaveLength(0);
  await page.getByLabel('Price (EUR)').fill('35.50'); data.fail('save_student_listing');
  await page.getByRole('button', { name: 'Publish listing', exact: true }).click();
  await expect(page.getByText(/Could not save. Your input is preserved./)).toBeVisible();
  await expect(page.getByLabel('Listing title')).toHaveValue('Desk from Alice');
  await page.getByRole('button', { name: 'Publish listing', exact: true }).click();
  await expect(page.getByText(SAVED_NOTICE)).toBeVisible();
  await explore(page, 'Marketplace');
  await expect(page.getByRole('button', { name: 'View Desk from Alice' })).toBeVisible();
  data.fail('listings'); await returnToApp(page);
  await expect(page.getByText(/Could not load listings/)).toBeVisible();
  await page.getByRole('button', { name: 'Retry listings' }).click();
  await expect(page.getByRole('button', { name: 'View Desk from Alice' })).toBeVisible();
  await page.getByPlaceholder('Search marketplace…').fill('No match');
  await expect(page.getByText('No marketplace listings found.')).toBeVisible();
  await page.getByPlaceholder('Search marketplace…').fill('Desk');
  await expect(page.getByRole('button', { name: 'View Desk from Alice' })).toBeVisible();
});

test('public pagination loads beyond the first page', async ({ page }) => {
  await asStudent(page);
  const data = api();
  for (let n = 0; n < 25; n++) data.rows.push({ id: `page-${n}`, owner_id: userId, kind: 'marketplace', status: 'active', title: `Desk ${n}`, description: '', city: 'Berlin', price_cents: 100, housing_details: null, marketplace_details: { item_condition: 'good' }, listing_media: [] });
  await data.install(page); await page.goto('/'); await explore(page, 'Marketplace');
  await expect(page.getByRole('button', { name: /^View Desk / })).toHaveCount(24);
  await page.getByRole('button', { name: 'Load more listings' }).click();
  await expect(page.getByRole('button', { name: /^View Desk / })).toHaveCount(25);
  await expect(page.getByRole('button', { name: 'Load more listings' })).toHaveCount(0);
});

test('unsupported categories cannot publish session-only data', async ({ page }) => {
  await api().install(page); await page.goto('/');
  await page.getByRole('button', { name: 'Create listing', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Post Trips', exact: true })).toHaveCount(0);
  await expect(page.getByText('Publish local demo listing', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Post Housing', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Post Marketplace', exact: true })).toBeVisible();
});

test('stalled listing read times out and retry recovers without stale results', async ({ page }) => {
  await asStudent(page);
  const data = api(); await data.install(page); await page.clock.install();
  await page.goto('/'); await explore(page, 'Marketplace');
  await expect(page.getByLabel('Loading listings')).toHaveCount(0);
  let held = false;
  let settled = false;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/rest/v1/listings?**', async route => {
    if (held) return route.fallback();
    held = true; await waiting;
    await route.fulfill({ json: [{ id: 'late', title: 'Late desk', price_cents: 100, city: 'Berlin', status: 'active', listing_media: [] }] }).catch(() => {});
    settled = true;
  });
  await returnToApp(page);
  await expect.poll(() => held).toBe(true);
  await expect(page.getByLabel('Loading listings')).toBeVisible();
  await page.clock.fastForward(15001);
  await expect(page.getByText('Could not load listings. Check your connection and retry.')).toBeVisible();
  await page.getByRole('button', { name: 'Retry listings' }).click();
  await expect(page.getByText('No marketplace listings found.')).toBeVisible();
  release();
  await expect.poll(() => settled).toBe(true);
  await page.clock.runFor(100);
  await expect(page.getByRole('button', { name: 'View Late desk' })).toHaveCount(0);
});

test('search changes cancel old listing requests and their timers', async ({ page }) => {
  await asStudent(page);
  const data = api(); await data.install(page); await page.clock.install();
  await page.goto('/'); await explore(page, 'Marketplace');
  await expect(page.getByLabel('Loading listings')).toHaveCount(0);
  let held = false;
  let settled = false;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/rest/v1/listings?**', async route => {
    const title = new URL(route.request().url()).searchParams.get('title');
    if (title !== 'ilike.%Old%') return route.fallback();
    held = true; await waiting;
    await route.fulfill({ json: [{ id: 'old', title: 'Old desk', price_cents: 100, city: 'Berlin', status: 'active', listing_media: [] }] }).catch(() => {});
    settled = true;
  });
  await page.getByPlaceholder('Search marketplace…').fill('Old');
  await expect.poll(() => held).toBe(true);
  await page.getByPlaceholder('Search marketplace…').fill('New');
  await expect(page.getByText('No marketplace listings found.')).toBeVisible();
  release(); await expect.poll(() => settled).toBe(true);
  await page.clock.fastForward(15001);
  await expect(page.getByText(/Could not load listings/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'View Old desk' })).toHaveCount(0);
});

for (const category of ['Housing', 'Marketplace'] as const) {
  test(`${category}: city and maximum-price filters are sent to Supabase and clear correctly`, async ({ page }) => {
    await asStudent(page);
    const data = api(); await data.install(page);
    const requests: { kind: string | null; city: string | null; maximum: string | null }[] = [];
    await page.route('**/rest/v1/listings?*', async route => {
      const params = new URL(route.request().url()).searchParams;
      requests.push({ kind: params.get('kind'), city: params.get('city'), maximum: params.get('price_cents') });
      await route.fulfill({ json: [] });
    });
    await page.goto('/');
    await page.getByRole('button', { name: `Browse ${category}`, exact: true }).click();
    // Phones keep the filters behind one Filters button.
    if (test.info().project.name === 'mobile-web') await page.getByRole('button', { name: 'Show filters' }).click();
    await expect(page.getByRole('textbox', { name: 'Filter listings by city' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Maximum listing price (EUR)' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Filter listings by city' }).fill('Potsdam');
    await page.getByRole('textbox', { name: 'Maximum listing price (EUR)' }).fill('650.25');
    await expect.poll(() => requests.some(r => r.kind === `eq.${category.toLowerCase()}` &&
      r.city === 'ilike.%Potsdam%' && r.maximum === 'lte.65025')).toBe(true);
    await expect(page.getByText('No real listings match these filters. Clear the filters or adjust the city and maximum price.')).toBeVisible();
    if (category === 'Marketplace') {
      await page.getByRole('button', { name: 'Show free items' }).click();
      await expect.poll(() => requests.at(-1)?.maximum).toBe('lte.0');
      await expect(page.getByRole('textbox', { name: 'Filter listings by city' })).toHaveValue('Potsdam');
      await page.getByRole('button', { name: 'Remove free items filter' }).click();
      await expect.poll(() => requests.at(-1)?.maximum).toBeNull();
    }
    await page.getByRole('button', { name: 'Clear listing filters' }).click();
    await expect(page.getByRole('textbox', { name: 'Filter listings by city' })).toHaveValue('');
    await expect(page.getByRole('textbox', { name: 'Maximum listing price (EUR)' })).toHaveValue('');
    await expect.poll(() => requests.some(r => r.kind === `eq.${category.toLowerCase()}` && r.city === null && r.maximum === null)).toBe(true);
  });
}

test('messaging a real listing opens the exact returned conversation and never an older thread', async ({ page }) => {
  const data = api();
  await data.install(page);
  const targetId = '00000000-0000-0000-0000-000000000021';
  const olderId = '00000000-0000-0000-0000-000000000022';
  const listingId = '00000000-0000-0000-0000-000000000023';
  const ownerId = '00000000-0000-0000-0000-000000000024';
  let requestedListing = '';
  let requestedMessages = '';
  const listing = {
    id: listingId, owner_id: ownerId, kind: 'housing', status: 'active',
    title: 'A real room from another member', description: 'Message the owner about this room',
    city: 'Berlin', price_cents: 65000,
    housing_details: { listing_id: listingId, housing_type: 'room', rent_cents: 65000, furnished: false, bills_included: false },
    marketplace_details: null, listing_media: [],
  };
  await page.route('**/rest/v1/listings?*', async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.has('id')) return route.fulfill({ json: listing, contentType: 'application/vnd.pgrst.object+json' });
    return route.fulfill({ json: [listing] });
  });
  await page.route('**/rest/v1/rpc/start_listing_conversation', async route => {
    requestedListing = route.request().postDataJSON()?.p_listing_id;
    return route.fulfill({ json: targetId });
  });
  await page.route('**/rest/v1/conversations?*', async route => route.fulfill({ json: [
    { id: olderId, title: 'Older unrelated conversation', created_at: '2026-10-18T12:00:00Z' },
    { id: targetId, title: 'Listing: A real room from another member', created_at: '2026-10-17T12:00:00Z' },
  ] }));
  await page.route('**/rest/v1/messages?*', async route => {
    requestedMessages = new URL(route.request().url()).searchParams.get('conversation_id') ?? '';
    return route.fulfill({ json: [] });
  });
  await account(page); await signin(page);
  await explore(page, 'Housing');
  await page.getByRole('button', { name: 'View A real room from another member' }).click();
  await expect(page.getByRole('button', { name: 'Message owner' })).toBeVisible();
  await page.getByRole('button', { name: 'Message owner' }).click();
  await expect.poll(() => requestedMessages).toBe('eq.' + targetId);
  expect(requestedListing).toBe(listingId);
  await expect(page.getByText('No messages yet. Say hello.', { exact: true })).toBeVisible();
  // Phones open the handed-off conversation full screen; its list is one step back.
  if (test.info().project.name === 'mobile-web') {
    await expect(page.getByText('Listing: A real room from another member', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back to conversations' }).click();
  }
  await expect(page.getByRole('button', { name: 'Open conversation Listing: A real room from another member' })).toBeVisible();
  await expect(page.getByText('Older unrelated conversation', { exact: true })).toBeVisible();
});

test('message handoff fails closed if returned conversation is not accessible to the signed-in member', async ({ page }) => {
  const data = api();
  await data.install(page);
  const listingId = '00000000-0000-0000-0000-000000000033';
  const targetId = '00000000-0000-0000-0000-000000000031';
  await page.route('**/rest/v1/listings?*', async route => route.fulfill({ json: [{
    id: listingId, owner_id: '00000000-0000-0000-0000-000000000034',
    kind: 'marketplace', status: 'active', title: 'An actual member desk', description: '',
    city: 'Berlin', price_cents: 2500, housing_details: null,
    marketplace_details: { listing_id: listingId, item_condition: 'good', pickup_only: true, quantity: 1 },
    listing_media: [],
  }] }));
  await page.route('**/rest/v1/rpc/start_listing_conversation', async route => route.fulfill({ json: targetId }));
  await page.route('**/rest/v1/conversations?*', async route => route.fulfill({ json: [
    { id: '00000000-0000-0000-0000-000000000032', title: 'Someone else', created_at: '2026-10-18T12:00:00Z' },
  ] }));
  await account(page); await signin(page);
  await explore(page, 'Marketplace');
  await page.getByRole('button', { name: 'View An actual member desk' }).click();
  await page.getByRole('button', { name: 'Message owner' }).click();
  await expect(page.getByText('This listing conversation is not accessible. Refresh Messages or return to the listing.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send message' })).toHaveCount(0);
});

for (const category of ['Housing', 'Marketplace']) {
  test(category + ': save and remove real-account bookmarks through RLS-scoped API contract', async ({ page }) => {
    const data = api();
    const id = category === 'Housing' ? '00000000-0000-0000-0000-000000000075' : '00000000-0000-0000-0000-000000000076';
    data.rows.push({
      id, owner_id: '00000000-0000-0000-0000-000000000002',
      kind: category.toLowerCase(), status: 'active',
      title: category + ' save-test', description: 'Listing exists only inside the mocked browser fixture',
      city: 'Aachen', price_cents: 18000, housing_details: null, marketplace_details: null, listing_media: [],
    });
    await data.install(page); await account(page); await signin(page); await explore(page, category);
    await page.getByRole('button', { name: 'View ' + category + ' save-test' }).click();
    await expect(page.getByRole('button', { name: 'Save listing', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Save listing', exact: true }).click();
    await expect(page.getByText('Listing saved to your account.')).toBeVisible();
    expect(data.saved.has(id)).toBe(true);
    await page.reload(); await explore(page, category);
    await page.getByRole('button', { name: 'Saved listings', exact: true }).click();
    await expect(page.getByRole('button', { name: 'View ' + category + ' save-test' })).toBeVisible();
    await page.getByRole('button', { name: 'View ' + category + ' save-test' }).click();
    await expect(page.getByRole('button', { name: 'Remove from saved', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Remove from saved', exact: true }).click();
    await expect.poll(() => data.saved.has(id)).toBe(false);
    await expect(page.getByText(/No saved active listings/)).toBeVisible();
  });
}

test('trusted listing photos: owner picks a photo, the client re-encodes it and uploads only to the Edge Function', async ({ page }) => {
  test.skip(process.env.EXPO_PUBLIC_STUORA_LISTING_PHOTOS !== 'enabled', 'Needs a build with EXPO_PUBLIC_STUORA_LISTING_PHOTOS=enabled');
  const data = api(); await data.install(page);
  const intake: { listingId: string | null; contentType: string; bytes: Buffer; auth: string }[] = [];
  await page.route('https://stuora-test.invalid/functions/v1/listing-photo-intake**', async route => {
    const req = route.request(), url = new URL(req.url());
    intake.push({ listingId: url.searchParams.get('listingId'), contentType: req.headers()['content-type'] ?? '', bytes: req.postDataBuffer() ?? Buffer.alloc(0), auth: req.headers()['authorization'] ?? '' });
    const listingId = url.searchParams.get('listingId')!;
    const photo = { id: '00000000-0000-4000-8000-00000000aa01', listing_id: listingId, object_path: `${userId}/${listingId}/processed.webp`, sort_order: 0, created_at: new Date().toISOString() };
    return route.fulfill({ status: 201, json: { photo } });
  });
  await account(page); await signin(page);
  await page.getByRole('button', { name: 'Create listing', exact: true }).click();
  await page.getByRole('button', { name: 'Post Marketplace', exact: true }).click();
  await page.getByLabel('Listing title').fill('Photo desk');
  await page.getByLabel('Listing city').fill('Aachen');
  await page.getByLabel('Price (EUR)').fill('25');
  await page.getByRole('button', { name: 'Publish listing', exact: true }).click();
  await expect(page.getByText('Listing saved. You can add up to 6 photos below.')).toBeVisible();
  // A 3000 x 2000 PNG: the client must shrink it to <= 1600 px and re-encode as JPEG.
  const big = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 3000; c.height = 2000;
    const g = c.getContext('2d')!; g.fillStyle = '#7348FF'; g.fillRect(0, 0, 3000, 2000); g.fillStyle = '#19BAEF'; g.fillRect(500, 500, 1000, 800);
    return c.toDataURL('image/png').split(',')[1];
  });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add photo', exact: true }).click();
  await (await chooser).setFiles({ name: 'camera-original.png', mimeType: 'image/png', buffer: Buffer.from(big, 'base64') });
  await expect(page.getByText(/Photo added\. GISMATE removed its location and camera details/)).toBeVisible();
  expect(intake).toHaveLength(1);
  expect(intake[0].auth).toMatch(/^Bearer /);
  expect(intake[0].contentType).toMatch(/^multipart\/form-data; boundary=/);
  const body = intake[0].bytes;
  const start = body.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
  expect(start, 'a JPEG was uploaded, not the original PNG').toBeGreaterThan(0);
  expect(body.includes(Buffer.from('IHDR')), 'the original PNG never leaves the device').toBe(false);
  // Read the JPEG SOF0/SOF2 frame size.
  let p = start + 2, width = 0, height = 0;
  while (p < body.length - 9) {
    if (body[p] !== 0xff) { p++; continue; }
    const marker = body[p + 1];
    if (marker === 0xc0 || marker === 0xc2) { height = body.readUInt16BE(p + 5); width = body.readUInt16BE(p + 7); break; }
    p += 2 + body.readUInt16BE(p + 2);
  }
  expect([width, height]).toEqual([1600, 1067]);
  expect(data.uploadedPhotos, 'nothing goes directly to Storage').toHaveLength(0);
});

test('a verified student can create a student-only listing in one call; members never see the choice', async ({ page }) => {
  const data = api(); await data.install(page); await account(page); await signin(page);
  const audienceCalls: Record<string, unknown>[] = [];
  await page.route('**/rest/v1/rpc/save_student_listing_for_audience', route => {
    audienceCalls.push(route.request().postDataJSON());
    return route.fulfill({ status: 403, json: { code: '42501', message: 'stop here' } });
  });
  await page.getByRole('button', { name: 'Create listing', exact: true }).click();
  await page.getByRole('button', { name: 'Post Marketplace', exact: true }).click();
  const choice = page.getByTestId('audience-choice');
  await expect(choice).toBeVisible();
  await expect(choice.getByRole('radio', { name: 'All members' })).toBeChecked();
  await choice.getByRole('radio', { name: 'Verified students only' }).click();
  await page.getByLabel('Listing title').fill('Student-only desk');
  await page.getByLabel('Listing description').fill('For verified students');
  await page.getByLabel('Listing city').fill('Berlin');
  await page.getByLabel('Price (EUR)').fill('0');
  await page.getByRole('button', { name: 'Publish listing', exact: true }).click();
  await expect.poll(() => audienceCalls.length).toBe(1);
  expect(audienceCalls[0]).toMatchObject({ p_audience: 'verified_students', p_kind: 'marketplace', p_title: 'Student-only desk', p_price_cents: 0 });
  expect(audienceCalls[0]).not.toHaveProperty('p_id');
});

test('a member who is not a verified student is not offered the student-only audience', async ({ page }) => {
  const data = api(); await data.install(page); await account(page); await signin(page);
  await page.route('**/rest/v1/rpc/my_student_verification', route =>
    route.fulfill({ json: { verified_student: false, via_login_email: false, affiliations: [], pending_requests: [] } }));
  await page.getByRole('button', { name: 'Create listing', exact: true }).click();
  await page.getByRole('button', { name: 'Post Marketplace', exact: true }).click();
  await expect(page.getByLabel('Listing title')).toBeVisible();
  await expect(page.getByTestId('audience-choice')).toHaveCount(0);
});

// U-07: no manual refresh. Returning to the app reloads; a second return within 30 s does not.
test('listings reload on return to the app, at most once per 30 s, with no refresh button', async ({ page }) => {
  await asStudent(page);
  const data = api(); await data.install(page); await page.clock.install();
  await page.goto('/'); await explore(page, 'Marketplace');
  await expect(page.getByLabel('Loading listings')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Refresh listings' })).toHaveCount(0);
  let reads = 0;
  await page.route('**/rest/v1/listings?**', route => { if (route.request().method() === 'GET') reads++; return route.fallback(); });
  await returnToApp(page);
  await expect.poll(() => reads).toBe(1);
  await returnToApp(page);
  await page.waitForTimeout(500);
  expect(reads, 'second return inside 30 s').toBe(1);
  await page.clock.fastForward(31_000);
  await returnToApp(page);
  await expect.poll(() => reads).toBe(2);
});
