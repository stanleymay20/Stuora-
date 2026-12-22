// Read-only staging liveness monitor. No accounts, writes, member data, or provider calls.
// Supabase's publishable key is deliberately the only accepted credential.
// No response bodies or credential values are printed, including on errors.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

export const STAGING_URL = 'https://uptjcspizukpjcoayhtn.supabase.co';
export const STAGING_WEB_URL = 'https://qa-employer-e04.gismate-staging.pages.dev';
const MAX_HTML_BYTES = 128 * 1024;
const REQUEST_TIMEOUT_MS = 10000;
const configurationFailure = reason => ({ ok: false, configuration: reason, checks: [] });

// Match the source-controlled static BOOT_SHELL, not a title set later by JS.
export function isGismateShell(html) {
  return typeof html === 'string' && /\sid=["']gismate-boot["']/.test(html) && /Loading GISMATE(?:…|&hellip;)/.test(html);
}

async function readSmallHtml(response) {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, html = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return html + decoder.decode();
      bytes += value.byteLength;
      if (bytes > MAX_HTML_BYTES) { await reader.cancel(); return null; }
      html += decoder.decode(value, { stream: true });
    }
  } finally { reader.releaseLock(); }
}

export async function checkStagingHealth(env, { fetchImpl = globalThis.fetch, now = () => performance.now() } = {}) {
  const key = env.GISMATE_STAGING_PUBLISHABLE_KEY;
  if (env.GISMATE_STAGING_URL !== STAGING_URL)
    return configurationFailure('exact staging project URL required');
  if (typeof key !== 'string' || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))
    return configurationFailure('staging publishable key required; privileged and legacy JWT keys refused');

  const probes = [
    { name: 'auth', method: 'GET', url: STAGING_URL + '/auth/v1/health', backend: true, accept: [200] },
    // HEAD returns no listing data. No Prefer: count header; no filters or account identifiers.
    // RLS stays in force with the publishable key (anon). This is liveness, not an RLS test.
    { name: 'data-api', method: 'HEAD', url: STAGING_URL + '/rest/v1/listings?select=id&limit=1', backend: true, accept: [200, 206] },
    { name: 'web-shell', method: 'GET', url: STAGING_WEB_URL + '/', backend: false, accept: [200] },
  ];
  const checks = [];
  for (const probe of probes) {
    const started = now();
    let status = null, reason = 'network or timeout', ok = false;
    try {
      const res = await fetchImpl(probe.url, {
        method: probe.method,
        headers: probe.backend ? { apikey: key } : { accept: 'text/html' },
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: 'no-store',
      });
      status = res.status;
      if (!probe.accept.includes(status)) reason = 'unexpected HTTP response';
      else if (probe.name === 'web-shell') {
        if (!/^text\/html(?:;|$)/i.test(res.headers.get('content-type') ?? ''))
          reason = 'unexpected web content type';
        else {
          const html = await readSmallHtml(res);
          ok = isGismateShell(html);
          reason = ok ? 'verified static GISMATE shell' : 'missing or oversized GISMATE boot shell';
        }
      } else {
        ok = true;
        reason = 'expected HTTP response';
      }
      // Dispose of any unconsumed body without returning it.
      if (res.body && !res.body.locked) await res.body.cancel().catch(() => {});
    } catch { reason = 'network or timeout'; ok = false; }
    checks.push({ name: probe.name, ok, status, elapsedMs: Math.max(0, Math.round(now() - started)), reason });
  }
  return { ok: checks.every(c => c.ok), checks };
}

export async function main(args = process.argv.slice(2), env = process.env, out = console) {
  if (args.length === 1 && args[0] === '--simulate-failure') {
    out.error('GISMATE staging health: controlled notification drill (no network requests).');
    return 1;
  }
  if (args.length) { out.error('GISMATE staging health: unsupported argument; no requests made.'); return 2; }
  const result = await checkStagingHealth(env);
  if (result.configuration) out.error('GISMATE staging health: NOT CONFIGURED - ' + result.configuration);
  for (const c of result.checks)
    (c.ok ? out.log : out.error).call(out, `${c.name}: ${c.ok ? 'PASS' : 'FAIL'} (HTTP ${c.status ?? 'none'}, ${c.elapsedMs} ms): ${c.reason}`);
  out.log(result.ok ? 'GISMATE staging liveness passed (not functional acceptance).' : 'GISMATE staging liveness NOT PROVEN.');
  return result.ok ? 0 : 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url)
  process.exitCode = await main();
