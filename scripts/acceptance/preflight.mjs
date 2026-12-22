#!/usr/bin/env node
// Phase 3 preflight: run BEFORE any QA account is provisioned. Read-only and credential-safe.
//   node scripts/acceptance/preflight.mjs [run-id]
// - Contacts only the allowlisted STAGING hosts, with unauthenticated GET requests: no API key,
//   no Authorization header, no cookies, no body. Any HTTP status counts as "reachable".
// - Never reads the contents of .local files (only checks they are git-ignored and mode 0600).
// - Refuses production and unrelated project references outright.
// - Prints only host, HTTP status and pass/fail lines. Exit 0 = ready to ask Stanley for approval.
import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';

export const STAGING_REF = 'uptjcspizukpjcoayhtn';
export const FORBIDDEN_REFS = ['mljmifovcthvtuquvyzf' /* production, paused */, 'wkovydojjpjncyjxkail' /* Scroll University */];
export const HOSTS = [`${STAGING_REF}.supabase.co`, 'qa-employer-e04.gismate-staging.pages.dev'];

export function assertAllowed(host) {
  if (FORBIDDEN_REFS.some(ref => host.includes(ref))) throw new Error(`refused: ${host} is not staging`);
  if (!HOSTS.includes(host)) throw new Error(`refused: ${host} is not on the preflight allowlist`);
}

/** One unauthenticated GET. Returns { host, status } where status 0 = unreachable. */
export async function probe(host, fetchImpl = fetch, timeoutMs = 15000) {
  assertAllowed(host);
  try {
    const res = await fetchImpl(`https://${host}/`, {
      method: 'GET', redirect: 'manual', credentials: 'omit', headers: {}, signal: AbortSignal.timeout(timeoutMs),
    });
    return { host, status: res.status };
  } catch { return { host, status: 0 }; }
}

/** Local hygiene for a run: paths are checked, file contents are never read. */
export function localChecks(run, { exists = existsSync, mode = p => (statSync(p).mode & 0o777).toString(8), ignored } = {}) {
  const isIgnored = ignored ?? (p => { try { execFileSync('git', ['check-ignore', '-q', p]); return true; } catch { return false; } });
  const out = [{ check: '.local/ is git-ignored', ok: isIgnored('.local/probe') }];
  if (run) {
    if (!/^[a-z0-9]{4,16}$/.test(run)) throw new Error('run id must be 4-16 lowercase letters or digits');
    for (const f of [`.local/qa-accounts-${run}.json`, `.local/${run}-ledger.json`]) {
      // Before provisioning these must NOT exist; afterwards they must be private.
      out.push(exists(f) ? { check: `${f} is mode 0600`, ok: mode(f) === '600' } : { check: `${f} not yet created`, ok: true });
    }
  }
  return out;
}

export async function preflight(run, deps = {}) {
  const network = await Promise.all(HOSTS.map(h => probe(h, deps.fetch)));
  const local = localChecks(run, deps);
  const lines = [
    ...network.map(r => ({ check: `reach ${r.host}`, ok: r.status !== 0, detail: r.status ? `HTTP ${r.status}` : 'unreachable' })),
    ...local,
  ];
  return { ok: lines.every(l => l.ok), lines };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { ok, lines } = await preflight(process.argv[2]);
  for (const l of lines) console.log(`${l.ok ? 'PASS' : 'FAIL'}  ${l.check}${l.detail ? '  (' + l.detail + ')' : ''}`);
  console.log(ok ? 'preflight: ready. Provisioning still needs Stanley\'s explicit approval.' : 'preflight: NOT ready; nothing was provisioned.');
  process.exit(ok ? 0 : 3);
}
