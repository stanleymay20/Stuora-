import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { cloudflareHeaders, injectHtml, manifest, postExport, serviceWorker } from '../scripts/web-postexport.mjs';

const html = '<!DOCTYPE html><html><head><title>GISMATE</title></head><body><div id="root"></div><script src="/_expo/static/js/web/index-abc.js" defer></script></body></html>';
const pngSize = buf => [buf.readUInt32BE(16), buf.readUInt32BE(20)];

test('post-export writes an installable web app with correctly sized icons', () => {
  const dist = mkdtempSync(join(tmpdir(), 'gismate-pwa-'));
  writeFileSync(join(dist, 'index.html'), html);
  const { version, files } = postExport(dist);
  assert.match(version, /^[a-f0-9]{16}$/);
  for (const f of files) assert.ok(existsSync(join(dist, f)), f);
  const m = JSON.parse(readFileSync(join(dist, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, '/?source=pwa');
  assert.ok(m.icons.some(i => i.sizes === '192x192' && i.purpose === 'any'));
  assert.ok(m.icons.some(i => i.sizes === '512x512' && i.purpose === 'maskable'));
  for (const i of m.icons) assert.deepEqual(pngSize(readFileSync(join(dist, i.src.slice(1)))), i.sizes.split('x').map(Number));
  assert.deepEqual(pngSize(readFileSync(join(dist, 'icons/apple-touch-icon.png'))), [180, 180]);
  const page = readFileSync(join(dist, 'index.html'), 'utf8');
  assert.match(page, /<link rel="manifest" href="\/manifest.webmanifest" \/>/);
  assert.match(page, /<script src="\/register-sw.js" defer><\/script>/);
  // Idempotent: a second run does not duplicate tags.
  postExport(dist);
  assert.equal(readFileSync(join(dist, 'index.html'), 'utf8').match(/rel="manifest"/g).length, 1);
});

test('the service worker never handles cross-origin or non-GET requests and keeps no URLs with query strings', () => {
  const sw = serviceWorker('0123456789abcdef');
  assert.match(sw, /if \(request\.method !== 'GET'\) return;/);
  assert.match(sw, /if \(url\.origin !== self\.location\.origin\) return;/);
  assert.doesNotMatch(sw, /cache\.put\('\/'/, 'only installation writes the clean shell');
  assert.match(sw, /CACHEABLE\.test\(url\.pathname\) && !url\.search/);
  assert.doesNotMatch(sw, /supabase/i);
  assert.throws(() => serviceWorker('not-a-hash'));
});

test('navigations retain no callback metadata and fall back to the clean installed shell', async () => {
  const origin = 'https://app.test';
  const events = {}, stored = new Map(), pending = [];
  const cache = {
    async addAll(requests) {
      for (const r of requests) {
        assert.equal(r.redirect, 'error');
        assert.equal(r.credentials, 'omit');
        assert.equal(new URL(r.url).search, '');
        assert.notEqual(new URL(r.url).pathname, '/offline.html');
        stored.set(new URL(r.url).pathname, { url: r.url });
      }
    },
    async put(key, response) { stored.set(key, response); },
  };
  let online = true;
  runInNewContext(serviceWorker('0123456789abcdef'), {
    self: { location: { origin }, addEventListener: (k, h) => { events[k] = h; }, skipWaiting() {} },
    caches: { open: async () => cache, match: async path => stored.get(path) },
    URL, Request, Response,
    fetch: async req => {
      if (!online) throw new Error('offline');
      return { ok: true, type: 'basic', url: req.url, clone() { return this; } };
    },
  });
  const waitUntil = task => pending.push(task);
  events.install({ waitUntil });
  await Promise.all(pending);
  const navigate = async path => {
    let response;
    events.fetch({ request: { url: origin + path, method: 'GET', mode: 'navigate' },
      waitUntil, respondWith: task => { response = task; } });
    const result = await response;
    await Promise.all(pending);
    return result;
  };
  assert.equal((await navigate('/?code=qa-marker')).url, origin + '/?code=qa-marker');
  assert.equal(stored.get('/').url, origin + '/');
  assert.equal(stored.size, 3);
  online = false;
  assert.equal((await navigate('/?stuora=jobs')).url, origin + '/');
  stored.delete('/');
  const fallback = await navigate('/?stuora=jobs');
  assert.match(fallback.headers.get('Content-Type'), /text\/html/);
  assert.match(await fallback.text(), /You're offline/);
});

test('Cloudflare headers keep the Vercel security headers and never cache the worker', () => {
  const h = cloudflareHeaders();
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).headers[0].headers;
  for (const { key, value } of vercel) assert.ok(h.includes(`${key}: ${value}`), key);
  assert.match(h, /\/sw\.js\n  Cache-Control: no-cache/);
  assert.match(h, /\/_expo\/static\/\*\n  Cache-Control: public, max-age=31536000, immutable/);
});

test('HTML injection refuses an unexpected template', () => {
  assert.throws(() => injectHtml('<html><body></body></html>'));
  assert.equal(manifest().theme_color, '#17152F');
});

test('a static boot shell paints before the bundle: inside #root, no inline script, announced as status', () => {
  const out = injectHtml(html);
  assert.match(out, /<div id="root"><div id="gismate-boot" role="status" aria-live="polite"/);
  assert.match(out, /Loading GISMATE…/);
  const shell = out.slice(out.indexOf('<div id="root">'), out.indexOf('<script'));
  assert.doesNotMatch(shell, /<script/i, 'no inline script (CSP script-src self)');
  assert.doesNotMatch(shell, /on[a-z]+=/i, 'no inline event handlers');
  assert.equal(injectHtml(out), out, 'idempotent');
  assert.throws(() => injectHtml(html.replace('<div id="root"></div>', '<div id="app"></div>')), /#root/);
});
