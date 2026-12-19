import { expect, test } from '@playwright/test';
import { backend, asStudent } from './account-fixtures';

// Only meaningful for a build with the AI assistant switch on (the QA preview).
test.skip(process.env.EXPO_PUBLIC_STUORA_AI_ASSISTANT !== 'enabled', 'needs an AI-assistant build');

const listing = { id: '00000000-0000-4000-8000-000000000101', title: 'Student room near campus', description: 'Berlin · €590.00', domain: 'housing' };

async function open(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open GISMATE Bot' }).click();
  await page.getByRole('textbox', { name: 'Ask GISMATE Bot' }).fill('Room in Berlin under 600 euros');
  await page.getByRole('button', { name: 'Ask GISMATE Bot' }).click();
}

test('signed-in members reach the server assistant; only the query and city are sent; the source is shown', async ({ page }) => {
  await asStudent(page); await backend(page);
  const bodies: unknown[] = [];
  await page.route('**/functions/v1/stuora-assistant', async route => {
    bodies.push(route.request().postDataJSON());
    expect(route.request().headers()['authorization']).toMatch(/^Bearer \S+/);
    await route.fulfill({ json: { source: 'groq', sourceLabel: 'Groq', intent: { domain: 'housing', city: 'Berlin', maxPriceCents: 60000, search: null },
      results: [listing], answer: 'Here are 1 real housing results in Berlin within €600.00 from Stuora.' } });
  });
  await open(page);
  await expect(page.getByRole('dialog').getByText('Student room near campus', { exact: true })).toBeVisible();
  await expect(page.getByText('Answered by: Groq')).toBeVisible();
  // The answer is rebuilt in the app language from the intent; the server's English sentence
  // (with the old brand) is never shown.
  await expect(page.getByRole('dialog').getByText(/^1 match for housing in Berlin within your maximum price\./)).toBeVisible();
  await expect(page.getByRole('dialog').getByText(/from Stuora/)).toHaveCount(0);
  expect(bodies).toHaveLength(1);
  expect(Object.keys(bodies[0] as object).sort()).toEqual(['query', 'selectedCity']);
  expect((bodies[0] as { query: string }).query).toBe('Room in Berlin under 600 euros');
});

test.describe('German', () => {
  test.use({ storageState: { cookies: [], origins: [] }, locale: 'de-DE' });
  test('the server assistant answer follows the app language; listing content is unchanged', async ({ page }) => {
    await asStudent(page); await backend(page);
    await page.route('**/functions/v1/stuora-assistant', route => route.fulfill({ json: { source: 'groq', sourceLabel: 'Groq',
      intent: { domain: 'housing', city: 'Berlin', maxPriceCents: 60000, search: null }, results: [listing],
      answer: 'Here are 1 real housing results in Berlin within €600.00 from Stuora.' } }));
    await page.goto('/');
    await page.getByRole('button', { name: /GISMATE Bot öffnen/ }).click();
    await page.getByRole('textbox', { name: 'GISMATE Bot fragen' }).fill('Zimmer in Berlin bis 600 Euro');
    await page.getByRole('button', { name: 'GISMATE Bot fragen' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(/^1 Treffer für Wohnungen in Berlin innerhalb deines Höchstpreises\./)).toBeVisible();
    await expect(dialog.getByText('Student room near campus', { exact: true })).toBeVisible();
    await expect(dialog.getByText(/Here are|from Stuora/)).toHaveCount(0);
  });
});

for (const [status, code] of [[503, 'FEATURE_DISABLED'], [503, 'UNAVAILABLE'], [403, 'STUDENT_REQUIRED']] as const) {
  test(`server refusal ${code} falls back to keyword search and says why`, async ({ page }) => {
    await asStudent(page); await backend(page);
    await page.route('**/functions/v1/stuora-assistant', route => route.fulfill({ status, json: { code, error: 'x' } }));
    await page.route('**/rest/v1/listings?*', route => route.fulfill({ json: [] }));
    await open(page);
    await expect(page.getByText(`Answered by: Keyword search (AI unavailable: ${code})`)).toBeVisible();
  });
}

test('signed-out visitors never call the assistant', async ({ page }) => {
  await backend(page);
  let calls = 0;
  await page.route('**/functions/v1/stuora-assistant', route => { calls++; return route.fulfill({ status: 500, body: '' }); });
  await open(page);
  await expect(page.getByText(/Answered by: Keyword search/)).toBeVisible();
  expect(calls).toBe(0);
});
