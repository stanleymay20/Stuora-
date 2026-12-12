import { expect, test } from '@playwright/test';
import { backend } from './account-fixtures';

// The exported app is installable and its service worker keeps the app shell
// usable offline without ever touching backend (cross-origin) traffic.
// Hosted builds register the worker on HTTPS; the local test server is HTTP,
// so this test registers it explicitly (127.0.0.1 is a secure context).
test('web app manifest and icons are served for installation', async ({ page, request }) => {
  await backend(page);
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBe('/manifest.webmanifest');
  const manifest = await (await request.get(href!)).json();
  expect(manifest).toMatchObject({ name: 'GISMATE', display: 'standalone', start_url: '/?source=pwa' });
  for (const icon of manifest.icons) {
    const res = await request.get(icon.src);
    expect(res.status(), icon.src).toBe(200);
    expect(res.headers()['content-type']).toContain('image/png');
  }
  expect((await request.get('/icons/apple-touch-icon.png')).status()).toBe(200);
});

test('service worker serves the app shell offline and leaves backend requests alone', async ({ page, context }) => {
  test.skip(test.info().project.name !== 'desktop', 'one browser is enough for the worker contract');
  await backend(page);
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.getByText('Browse by category', { exact: true })).toBeVisible();
  // Backend calls still reach the test routes (the worker does not intercept them).
  const viaWorker = await page.evaluate(async () => {
    const r = await fetch('https://stuora-test.invalid/rest/v1/listings?select=id');
    return r.status;
  });
  expect(viaWorker).toBe(200);
  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    const urls: string[] = [];
    for (const n of names) for (const r of await (await caches.open(n)).keys()) urls.push(new URL(r.url).pathname + new URL(r.url).search);
    return urls;
  });
  expect(cached.some(u => u.includes('stuora-test.invalid') || u.includes('rest/v1'))).toBe(false);
  expect(cached.every(u => !u.includes('?'))).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Browse by category', { exact: true })).toBeVisible();
  await page.goto('/?stuora=privacy');
  await expect(page.locator('#root')).not.toBeEmpty();
  await context.setOffline(false);
});
