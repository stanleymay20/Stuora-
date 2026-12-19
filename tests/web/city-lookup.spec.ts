import { expect, test } from '@playwright/test';
import { asStudent, backend } from './account-fixtures';

// City checks run server-side for confirmed members only (JWT + student access),
// so the action must not be offered to anyone the server would refuse.
test.skip(process.env.EXPO_PUBLIC_STUORA_CITY_LOOKUP !== 'enabled', 'needs a city-lookup build');

test('guests are not offered a city check they cannot use, and can still save a city', async ({ page }) => {
  let calls = 0;
  await backend(page);
  await page.route('**/functions/v1/external-data', route => { calls++; return route.fulfill({ status: 401, body: '{"code":"AUTH"}' }); });
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose student city' }).first().click();
  await expect(page.getByRole('button', { name: 'Check city name' })).toHaveCount(0);
  await expect(page.getByText('Sign in to check a city name. You can still save any city.')).toBeVisible();
  await page.getByLabel('Student city name').fill('Potsdam');
  await page.getByRole('button', { name: 'Save student city' }).click();
  await expect(page.getByRole('button', { name: 'Choose student city' }).first()).toContainText('Potsdam');
  expect(calls).toBe(0);
});

test('confirmed members can check a city and see GeoNames attribution', async ({ page }) => {
  await asStudent(page, 'sam@example.com'); await backend(page);
  await page.route('**/functions/v1/external-data', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    candidates: [{ name: 'Potsdam', region: 'Brandenburg', country: 'Germany', countryCode: 'DE', geonameId: 2852458 }],
    attribution: { id: 'geonames', label: 'City data © GeoNames (CC BY 4.0)', url: 'https://www.geonames.org/' },
  }) }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose student city' }).first().click();
  await expect(page.getByText(/Sign in to check a city name/)).toHaveCount(0);
  await page.getByLabel('Student city name').fill('Potsdam');
  await page.getByRole('button', { name: 'Check city name' }).click();
  await expect(page.getByRole('button', { name: 'Use Potsdam, Brandenburg' })).toBeVisible();
  await expect(page.getByText('City data © GeoNames (CC BY 4.0)')).toBeVisible();
});
