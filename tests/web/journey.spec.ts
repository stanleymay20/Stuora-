import { expect, test } from '@playwright/test';
import { asStudent, backend } from './account-fixtures';

// VBB journeys in the arrival guide. external-data responses are MOCKS here: this proves the UI
// contract (request, states, Berlin times, test-system label, attribution). The live VBB request
// is proven separately against staging.
test.skip(process.env.EXPO_PUBLIC_STUORA_EXTERNAL_FEEDS !== 'enabled', 'Build the isolated test bundle with external feeds enabled.');

const attribution = { id: 'vbb', label: 'Timetable data: VBB Verkehrsverbund Berlin-Brandenburg GmbH', url: 'https://www.vbb.de' };
const stop = (name: string, planned: string, realtime: string | null = null, platform: string | null = null) => ({ name, planned, realtime, platform });
const ok = {
  status: 'ok', environment: 'test', timeZone: 'Europe/Berlin', attribution,
  from: { id: 'A=1@x', name: 'S+U Alexanderplatz (Berlin)', kind: 'stop' },
  to: { id: 'A=2@y', name: '12043 Berlin-Neukölln, Donaustraße 42', kind: 'address' },
  trips: [{
    departure: '2026-12-11T22:07:00+01:00', arrival: '2026-12-11T22:36:00+01:00', durationMinutes: 31, changes: 0,
    legs: [
      { mode: 'ride', line: 'U8', category: 'U', direction: 'S+U Hermannstr.',
        from: stop('S+U Alexanderplatz (Berlin)', '2026-12-11T22:05:00+01:00', '2026-12-11T22:07:00+01:00', '2'),
        to: stop('U Rathaus Neukölln (Berlin)', '2026-12-11T22:24:00+01:00') },
      { mode: 'walk', line: null, category: null, direction: null,
        from: stop('U Rathaus Neukölln (Berlin)', '2026-12-11T22:24:00+01:00'),
        to: stop('12043 Berlin-Neukölln, Donaustraße 42', '2026-12-11T22:36:00+01:00') },
    ],
  }],
};

type Page = import('@playwright/test').Page;
async function openPlanner(page: Page, mock: (page: Page) => Promise<void>) {
  await backend(page); await asStudent(page);
  await mock(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'My first 30 days', exact: true }).click();
  await page.getByRole('button', { name: 'Berlin campus' }).click();
  await expect(page.getByTestId('journey-planner')).toBeVisible();
}

test.use({ timezoneId: 'America/New_York' }); // times must still read as Berlin time

test('a member plans a VBB journey to their campus and sees Berlin times, the test-system label and VBB credit', async ({ page }) => {
  const bodies: unknown[] = [];
  await openPlanner(page, p => p.route('**/functions/v1/external-data', async route => {
    bodies.push(route.request().postDataJSON());
    return route.fulfill({ json: ok });
  }));
  await page.getByLabel('Starting point').fill('Alexanderplatz');
  await page.getByRole('button', { name: 'Find connections' }).click();
  await expect(page.getByTestId('journey-trip')).toHaveCount(1);
  expect(bodies).toEqual([{ action: 'journey', from: 'Alexanderplatz', to: 'Donaustraße 42, 12043 Berlin' }]);
  await expect(page.getByText('22:07 → 22:36 · 31 min · no changes')).toBeVisible();
  await expect(page.getByText('U8 towards S+U Hermannstr.')).toBeVisible();
  await expect(page.getByText(/22:07 S\+U Alexanderplatz \(Berlin\) · platform 2 · 2 min late/)).toBeVisible();
  await expect(page.getByTestId('journey-test-system')).toContainText('VBB test system');
  await expect(page.getByTestId('journey-attribution')).toHaveText(attribution.label);
});

test('no connection and an unknown starting point are explained, not shown as errors', async ({ page }) => {
  let n = 0;
  await openPlanner(page, p => p.route('**/functions/v1/external-data', route => route.fulfill({
    json: n++ === 0 ? { ...ok, status: 'no_connection', trips: [] } : { ...ok, status: 'unknown_place', from: null, trips: [] },
  })));
  await page.getByLabel('Starting point').fill('Bahnhof Nirgendwo');
  await page.getByRole('button', { name: 'Find connections' }).click();
  await expect(page.getByTestId('journey-empty')).toContainText('no connection');
  await expect(page.getByTestId('journey-trip')).toHaveCount(0);
  await page.getByRole('button', { name: 'Find connections' }).click();
  await expect(page.getByTestId('journey-empty')).toContainText('could not find that starting point');
});

test('switched off or unavailable VBB keeps the planner link and says what happened', async ({ page }) => {
  let n = 0;
  await openPlanner(page, p => p.route('**/functions/v1/external-data', route => n++ === 0
    ? route.fulfill({ status: 503, json: { code: 'FEATURE_DISABLED', error: 'Journey planning is not enabled' } })
    : route.fulfill({ status: 503, json: { code: 'TRANSIT_UNAVAILABLE', error: 'VBB journey planning is unavailable right now. Use the VBB planner link instead.' } })));
  await page.getByLabel('Starting point').fill('Alexanderplatz');
  await page.getByRole('button', { name: 'Find connections' }).click();
  await expect(page.getByTestId('journey-problem')).toContainText('not switched on yet');
  await page.getByRole('button', { name: 'Find connections' }).click();
  await expect(page.getByTestId('journey-problem')).toContainText('VBB journey planning is unavailable right now');
  await expect(page.getByRole('button', { name: 'Open VBB journey planner' })).toBeVisible();
});

test('signed-out visitors never see the planner', async ({ page }) => {
  await backend(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'My first 30 days', exact: true }).click();
  await page.getByRole('button', { name: 'Berlin campus' }).click();
  await expect(page.getByTestId('journey-planner')).toHaveCount(0);
});
