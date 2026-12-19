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

test('first paint shows the branded loading shell before the app, which then replaces it', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one browser is enough for the boot contract');
  await backend(page);
  // Hold the bundle so the pre-JavaScript state can be observed deterministically.
  let release!: () => void;
  const held = new Promise<void>(r => { release = r; });
  await page.route('**/_expo/static/js/web/*.js', async route => { await held; await route.continue(); });
  await page.goto('/', { waitUntil: 'commit' }); // DOMContentLoaded waits for deferred scripts, which are held
  await expect(page.getByRole('status')).toHaveText(/Loading GISMATE/);
  const fcp = await page.evaluate(() => new Promise<number>(resolve => {
    const done = () => resolve(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1);
    if (performance.getEntriesByName('first-contentful-paint').length) done();
    else new PerformanceObserver(done).observe({ type: 'paint', buffered: true });
  }));
  expect(fcp).toBeGreaterThan(0);                      // painted while the bundle was still held
  release();
  await expect(page.getByText('Browse by category', { exact: true })).toBeVisible();
  await expect(page.locator('#gismate-boot')).toHaveCount(0);
});
