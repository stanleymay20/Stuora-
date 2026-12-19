import { expect, test } from '@playwright/test';
import { account, backend, signin } from './account-fixtures';

test.skip(process.env.EXPO_PUBLIC_STUORA_EXTERNAL_FEEDS !== 'enabled', 'Build the isolated test bundle with external feeds enabled.');
const provider = { id: 'ticketmaster', label: 'Ticketmaster', url: 'https://www.ticketmaster.de/', status: 'ok' };

test('external events remain usable when GISMATE listings fail, report outages and allow retry', async ({ page }) => {
  await backend(page);
  let requests = 0;
  await page.route('**/rest/v1/listings?*', async route => {
    if (new URL(route.request().url()).searchParams.get('kind') !== 'eq.event') return route.fallback();
    return route.fulfill({ status: 403, json: { message: 'fixture database request denied' } });
  });
  await page.route('**/functions/v1/external-data', async route => {
    requests++;
    expect(route.request().postDataJSON()).toMatchObject({ action: 'feed', kind: 'events', city: 'Berlin' });
    const sources = [{ ...provider, status: requests === 1 ? 'error' : 'ok' }];
    return route.fulfill({ json: { items: [], sources } });
  });
  await account(page);
  await signin(page);
  await page.getByText('Home', { exact: true }).click();
  await page.getByRole('button', { name: 'Browse Events', exact: true }).first().click();
  await page.getByLabel('Filter listings by city').fill('Berlin');
  await expect(page.getByText('Could not load events from GISMATE.', { exact: false })).toBeVisible();
  await expect(page.getByText('External events couldn’t be checked.', { exact: false })).toBeVisible();
  await expect(page.getByText('No external events found for Berlin.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry external events' }).click();
  await expect(page.getByText('No external events found for Berlin.')).toBeVisible();
  expect(requests).toBe(2);
});

// Jobs API audit (25 Nov 2026). The external-data responses below are MOCKS; this proves the
// UI contract (states, attribution, link-out, refresh), not that a live provider returns jobs.
const adzuna = { id: 'adzuna', label: 'Jobs by Adzuna', url: 'https://www.adzuna.de', status: 'ok' };
const ba = { id: 'bundesagentur', label: 'Quelle: Bundesagentur für Arbeit', url: 'https://www.arbeitsagentur.de/jobsuche/', status: 'ok' };
const vacancy = {
  id: 'adzuna:4242', source: 'adzuna', title: 'Werkstudent Data Science (m/w/d)', subtitle: 'Muster GmbH',
  location: 'Berlin', startsAt: null, postedAt: '2026-11-20T08:00:00.000Z', url: 'https://www.adzuna.de/land/ad/4242',
};

async function openJobs(page: import('@playwright/test').Page) {
  await page.route('**/rest/v1/listings?*', route => route.fulfill({ json: [] }));
  await account(page);
  await signin(page);
  await page.getByText('Home', { exact: true }).click();
  await page.getByRole('button', { name: 'Browse Jobs', exact: true }).first().click();
  await page.getByLabel('Filter listings by city').fill('Berlin');
}

test('external jobs: disabled providers say so without a pointless retry', async ({ page }) => {
  await backend(page);
  await page.route('**/functions/v1/external-data', route =>
    route.fulfill({ status: 503, json: { code: 'FEATURE_DISABLED', error: 'No external sources are enabled for this category' } }));
  await openJobs(page);
  await expect(page.getByText('External jobs aren’t enabled yet.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry external jobs' })).toHaveCount(0);
});

test('external jobs: vacancies are attributed, link out, flag partial outages and refresh', async ({ page }) => {
  await backend(page);
  const bodies: unknown[] = [];
  await page.route('**/functions/v1/external-data', route => {
    bodies.push(route.request().postDataJSON());
    return route.fulfill({ json: { items: [vacancy], sources: [adzuna, { ...ba, status: 'error' }] } });
  });
  await openJobs(page);
  await page.getByRole('radio', { name: 'Deutsch', exact: true }).click();   // provider details asserted in German
  const link = page.getByRole('button', { name: /Werkstudent Data Science.*adzuna.*Details anzeigen/ });
  await expect(link).toBeVisible();
  await expect(page.getByText('Muster GmbH · Berlin')).toBeVisible();
  await expect(page.getByText('Quelle · Jobs by Adzuna · Details anzeigen ›')).toBeVisible();
  // Adzuna API terms: each advert labelled "Adzuna", >= 116 x 23 px, linked to the local site.
  const label = page.getByTestId('adzuna-advert-label');
  await expect(label).toHaveCount(1);
  await expect(label).toHaveText('Adzuna');
  const box = await label.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(116);
  expect(box!.height).toBeGreaterThanOrEqual(23);
  await expect(page.getByText('Quelle: Bundesagentur für Arbeit (unavailable)')).toBeVisible();
  // The app is in German here (switched above); ExternalFeed copy is translated.
  await expect(page.getByText('Einige externe Quellen sind nicht verfügbar.', { exact: false })).toBeVisible();
  expect(bodies.at(-1)).toMatchObject({ action: 'feed', kind: 'jobs', city: 'Berlin' });
  // The original vacancy opens at the provider (no real network: the provider page is stubbed).
  await page.context().route('https://www.adzuna.de/**', route => route.fulfill({ body: 'provider page' }));
  const opened = page.context().waitForEvent('request', r => r.url() === vacancy.url);
  await link.click();
  const details = page.getByTestId('provider-details');
  await expect(details).toContainText('Muster GmbH');
  await details.getByRole('link', { name: /Zur Stellenanzeige/ }).click();
  await page.getByRole('button', { name: /Zurück/ }).click();
  expect((await opened).url()).toBe(vacancy.url);
  const toAdzuna = page.context().waitForEvent('request', r => r.url().startsWith('https://www.adzuna.de'));
  await label.click();
  expect(new URL((await toAdzuna).url()).hostname).toBe('www.adzuna.de');
  const before = bodies.length;
  // The app is in German at this point; the community refresh button is translated.
  await page.getByRole('button', { name: 'Einträge aktualisieren' }).click();
  await expect.poll(() => bodies.length).toBeGreaterThan(before);
});

test('external jobs: a forged or unsafe provider reply is shown as an error, never as jobs', async ({ page }) => {
  await backend(page);
  await page.route('**/functions/v1/external-data', route => route.fulfill({ json: {
    items: [{ ...vacancy, url: 'https://evil.example/apply' }], sources: [adzuna],
  } }));
  await openJobs(page);
  await expect(page.getByText('External sources returned an unexpected response.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: /Werkstudent Data Science/ })).toHaveCount(0);
});

test('event search and city filters are visible and real external results remain distinct from community empty state', async ({ page }) => {
  await backend(page);
  await page.route('**/rest/v1/listings?*', route => route.fulfill({ json: [] }));
  const requests: any[] = [];
  await page.route('**/functions/v1/external-data', route => {
    const body = route.request().postDataJSON(); requests.push(body);
    return route.fulfill({ json: { sources: [provider], items: [{
      id: 'ticketmaster:fixture-ux', source: 'ticketmaster', title: 'Student concert fixture',
      subtitle: 'Venue', location: 'Halle', startsAt: '2027-01-03T19:00:00Z', postedAt: null,
      url: 'https://www.ticketmaster.de/event/fixture'
    }] } });
  });
  await account(page); await signin(page);
  await page.getByText('Home', { exact: true }).click();
  await page.getByRole('button', { name: 'Browse Events', exact: true }).first().click();
  await page.getByLabel('Filter listings by city').fill('Halle');
  await page.getByLabel('Search events listings', { exact: true }).fill('concert');
  await expect.poll(() => requests.some(r => r.kind === 'events' && r.city === 'Halle' && r.query === 'concert')).toBe(true);
  await page.getByRole('radio', { name: 'Deutsch', exact: true }).click();   // provider details asserted in German
  const card = page.getByRole('button', { name: /Student concert fixture/ });
  await expect(card).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  const top = (await card.boundingBox())!.y;
  const details = page.getByTestId('provider-details');
  await page.context().route('https://www.ticketmaster.de/**', route => route.fulfill({ body: 'provider page' }));
  const pages = page.context().pages().length;
  await card.click();
  await expect(details).toContainText('Venue');
  await expect(details).toContainText('20:00');
  await expect(details.getByRole('link', { name: /Tickets bei Ticketmaster/ })).toBeVisible();
  expect(page.context().pages()).toHaveLength(pages);
  const tickets = page.waitForEvent('popup');
  await details.getByRole('link', { name: /Tickets bei Ticketmaster/ }).click();
  const official = await tickets;
  await expect(official).toHaveURL('https://www.ticketmaster.de/event/fixture');
  await official.close();
  await details.getByRole('button', { name: 'Merken', exact: true }).click();
  await expect(details.getByText('Aus Merkliste entfernen')).toBeVisible();
  await page.getByRole('button', { name: /Zurück/ }).click();
  await expect(details).toHaveCount(0);
  // The language was switched to German above, so the search field now has its German name
  // (distinct from the "Veranstaltungen durchsuchen" browse button).
  await expect(page.getByLabel('In Veranstaltungen suchen', { exact: true })).toHaveValue('concert');
  await expect(card).toContainText('Gemerkt');
  await page.getByText('Gemerkt in dieser Suche (1)').click();
  await card.click();
  await page.getByRole('dialog').getByRole('radio', { name: 'English', exact: true }).click();
  await expect(details.getByText('Remove from saved')).toBeVisible();
  await page.route('**/functions/v1/external-data', route => {
    const body = route.request().postDataJSON();
    if (body.action === 'status') return route.fulfill({ json: { transit: { environment: 'test' } } });
    if (body.action !== 'journey') return route.fallback();
    expect(body).toEqual({ action: 'journey', from: 'Berlin Hbf', to: 'Potsdam Hbf' });
    return route.fulfill({ json: { status: 'no_connection', environment: 'test', trips: [], from: { name: 'Berlin Hbf' }, to: { name: 'Potsdam Hbf' },
      attribution: { label: 'VBB', url: 'https://www.vbb.de' } } });
  });
  await details.getByText('Plan journey').click();
  await expect(details.getByLabel('Destination')).toHaveValue('Venue, Halle');
  await details.getByLabel('Destination').fill('Potsdam Hbf');
  await details.getByLabel('Starting point').fill('Berlin Hbf');
  await details.getByText('Find connections').click();
  await expect(details.getByTestId('journey-empty')).toContainText('no connection');
  await expect(details.getByTestId('journey-test-system')).toBeVisible();
  await details.getByText('Remove from saved').click();
  await expect(details.getByText('Save', { exact: true })).toBeVisible();
  // The language switch is app-wide and text above the card reflows with it, so switch
  // back to German (the language the reference position was taken in) before closing.
  await page.getByRole('dialog').getByRole('radio', { name: 'Deutsch', exact: true }).click();
  await page.getByRole('button', { name: /‹ Zurück/ }).click();
  await page.getByText('Alle anzeigen (0)').click();
  await expect.poll(async () => Math.abs((await card.boundingBox())!.y - top)).toBeLessThan(5);
  // Community copy is translated, and the app is in German here.
  await expect(page.getByText('Keine Veranstaltungen von Studierenden gefunden.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Stadtfilter entfernen', exact: true }).click();
  await expect(page.getByText('Wähle oben im Filter eine Stadt, um externe Veranstaltungen zu sehen.')).toBeVisible();
});
