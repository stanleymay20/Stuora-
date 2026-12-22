// R-16 live recall run for the stuora-assistant function on stuora-staging ONLY.
//
// NOT read-only in effect: it signs in one synthetic searcher (creates an auth session) and every
// assistant call consumes that student's quota (5/minute, 40/day, public.consume_ai_request) and the
// shared provider budget. It never creates, changes or deletes listings or accounts; fixtures are
// seeded and removed separately. Run only after the deployment and the synthetic test are approved.
//
//   STUORA_PUBLISHABLE_KEY=sb_publishable_... node scripts/acceptance/assistant-recall.mjs \
//     --run <run-id> --manifest .local/r16-<run>.json --ids .local/r16-<run>-ids.json \
//     [--repeats 3] [--pause-ms 15000]
//
// The host is fixed to stuora-staging; there is no URL argument. Every argument, the manifest and
// the fixture ids are validated before the first request: any problem means zero requests.
// manifest: { "run": "<run-id>", "searcher": { "email": "qa-member-c-<run>@qa.gismate.invalid",
//             "password": "...", "user_id": "<uuid>", "created_for_run": "<run-id>" } }
// ids:      { "<every fixture key from assistant-recall-cases.json>": "<listing uuid>", ... }
// Output: one JSON line per attempt, then the summary and the acceptance verdict. No password, key
// or token is ever printed.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { STAGING_REF, assertAllowed } from './preflight.mjs';

export const HOST = `${STAGING_REF}.supabase.co`;
export const LIMITS = { perMinute: 5, perDay: 40 };
export const PLAN = { maxRequests: 30, minPauseMs: 15_000, maxPauseMs: 120_000, maxRepeats: 3, timeoutMs: 20_000, dayHeadroom: 10 };
// Only a complete run can qualify: exactly this many attempts for every declared case (10 x 3 = 30).
// --repeats 1 or 2 is allowed for exploration, but its verdict is always INVALID.
export const QUALIFYING_REPEATS = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const RUN = /^[a-z0-9]{4,16}$/;

export const loadCases = () => JSON.parse(readFileSync(new URL('./assistant-recall-cases.json', import.meta.url), 'utf8'));

/** Arguments → validated options. Throws before any request. */
export function parseArgs(argv) {
  const allowed = new Set(['--run', '--manifest', '--ids', '--repeats', '--pause-ms']);
  const o = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i], v = argv[i + 1];
    if (!allowed.has(k) || v === undefined || v.startsWith('--') || v.length > 200) throw new Error(`refused: argument ${String(k).slice(0, 30)}`);
    o[k.slice(2)] = v;
  }
  if (!RUN.test(o.run ?? '')) throw new Error('refused: --run must be 4-16 lowercase letters or digits');
  if (!o.manifest || !o.ids) throw new Error('refused: --manifest and --ids are required');
  const int = (v, d, lo, hi, name) => {
    if (v === undefined) return d;
    if (!/^\d{1,6}$/.test(v) || +v < lo || +v > hi) throw new Error(`refused: ${name} must be an integer ${lo}-${hi}`);
    return +v;
  };
  return { run: o.run, manifest: o.manifest, ids: o.ids,
    repeats: int(o.repeats, PLAN.maxRepeats, 1, PLAN.maxRepeats, '--repeats'),
    pauseMs: int(o['pause-ms'], PLAN.minPauseMs, PLAN.minPauseMs, PLAN.maxPauseMs, '--pause-ms') };
}

/** The request budget for this run, checked against the per-student quota. */
export function budget(repeats, pauseMs, caseCount) {
  const total = repeats * caseCount;
  const perMinute = Math.ceil(60_000 / pauseMs);
  if (total > PLAN.maxRequests) throw new Error(`refused: ${total} requests exceeds the approved ${PLAN.maxRequests}`);
  if (perMinute >= LIMITS.perMinute) throw new Error(`refused: ${perMinute}/minute leaves no headroom under ${LIMITS.perMinute}/minute`);
  if (total > LIMITS.perDay - PLAN.dayHeadroom) throw new Error(`refused: ${total} requests leaves under ${PLAN.dayHeadroom} of ${LIMITS.perDay}/day`);
  return { total, perMinute, minutes: Math.ceil(total * pauseMs / 60_000) };
}

/** The searcher must be this run's own fresh synthetic account (so its daily quota starts at 0). */
export function validateManifest(m, run) {
  const s = m?.searcher;
  if (m?.run !== run) throw new Error('refused: manifest is for another run');
  if (typeof s?.email !== 'string' || s.email !== `qa-member-c-${run}@qa.gismate.invalid`) throw new Error('refused: searcher is not this run\'s synthetic account');
  if (s.created_for_run !== run) throw new Error('refused: searcher was not created for this run');
  if (typeof s.user_id !== 'string' || !UUID.test(s.user_id)) throw new Error('refused: searcher user_id is not a UUID');
  if (typeof s.password !== 'string' || s.password.length < 16 || s.password.length > 200) throw new Error('refused: searcher password missing or malformed');
  return s;
}

/** Fixture ids: exactly the fixture keys, each a distinct UUID. */
export function validateIds(ids, listings) {
  if (!ids || typeof ids !== 'object' || Array.isArray(ids)) throw new Error('refused: fixture ids must be an object');
  const want = listings.map(l => l.key).sort(), have = Object.keys(ids).sort();
  if (JSON.stringify(want) !== JSON.stringify(have)) throw new Error('refused: fixture ids do not match the fixture keys exactly');
  const values = Object.values(ids);
  if (!values.every(v => typeof v === 'string' && UUID.test(v))) throw new Error('refused: every fixture id must be a UUID');
  if (new Set(values).size !== values.length) throw new Error('refused: fixture ids are not unique');
  return ids;
}

/** One answer → outcome. Integrity problems (unknown or malformed ids) outrank everything except throttling. */
export function classify(status, body, kase, ids) {
  if (status === 429 || body?.code === 'RATE_LIMIT') return { outcome: 'throttled' };
  if (status !== 200 || !body || !Array.isArray(body.results)) return { outcome: 'error', status };
  // Own-entry lookup only (a Map): names such as "__proto__" or "constructor" are never fixture ids.
  const byId = new Map(Object.entries(ids).map(([k, v]) => [v, k]));
  const got = body.results.map(r => (r && typeof r === 'object' ? r.id : undefined));
  const malformed = got.filter(id => typeof id !== 'string' || !UUID.test(id)).length;
  const unknown = got.filter(id => typeof id === 'string' && UUID.test(id) && !byId.has(id)).length;
  const keys = got.filter(id => byId.has(id)).map(id => byId.get(id));
  const forbidden = (kase.forbid ?? []).filter(k => keys.includes(k));
  const expected = kase.expect ?? [];
  const found = expected.filter(k => keys.includes(k));
  let outcome;
  if (malformed || unknown) outcome = 'integrity_failure';
  else if (kase.browse) outcome = got.length > 0 ? 'success' : 'miss';
  else if (!expected.length) outcome = got.length === 0 ? 'success' : 'miss';
  else outcome = (kase.any ? found.length > 0 : found.length === expected.length) ? 'success' : 'miss';
  if (outcome === 'success' && forbidden.length) outcome = 'imprecise';
  return { outcome, found, forbidden, unknown, malformed, source: body.source ?? null };
}

export function summarise(rows) {
  const out = {};
  for (const r of rows) {
    const s = (out[r.case] ??= { attempts: 0, success: 0, miss: 0, imprecise: 0, integrity_failure: 0, throttled: 0, error: 0, forbidden_shown: 0, sources: {} });
    s.attempts++; s[r.outcome]++;
    if (r.forbidden?.length) s.forbidden_shown++;
    if (r.source) s.sources[r.source] = (s.sources[r.source] ?? 0) + 1;
  }
  return out;
}

/**
 * Acceptance (written before the run, see R16_ASSISTANT_STAGING_PLAN.md), in this order:
 *  1. R-16 FAIL if any attempt returned an unknown or malformed listing id, whatever else happened;
 *  2. INVALID (no verdict) unless every declared case has exactly QUALIFYING_REPEATS attempts, no
 *     undeclared case appears and the total is cases x QUALIFYING_REPEATS (30); or if any attempt was
 *     throttled or errored. Reduced or exploratory runs are therefore never a PASS;
 *  3. R-16 FAIL if a gating case had any non-success attempt or showed a forbidden distractor;
 *  4. otherwise PASS. Exploratory and known-limit cases are reported, never counted.
 */
export function verdict(summary, cases) {
  const entries = Object.entries(summary);
  if (entries.some(([, s]) => s.integrity_failure > 0)) return { result: 'FAIL', reason: 'unknown or malformed listing id returned' };
  const declared = new Set(cases.map(c => c.id));
  const expectedTotal = cases.length * QUALIFYING_REPEATS;
  const total = entries.reduce((n, [, s]) => n + s.attempts, 0);
  const incomplete = entries.some(([id]) => !declared.has(id))
    || cases.some(c => summary[c.id]?.attempts !== QUALIFYING_REPEATS)
    || total !== expectedTotal;
  if (incomplete) return { result: 'INVALID', reason: `incomplete run: ${total} of exactly ${expectedTotal} attempts (${QUALIFYING_REPEATS} per case); no verdict` };
  if (entries.some(([, s]) => s.throttled || s.error)) return { result: 'INVALID', reason: 'throttled or errored attempt: no verdict' };
  const failing = cases.filter(c => c.gating).filter(c => {
    const s = summary[c.id];
    return s.success !== s.attempts || s.forbidden_shown > 0;
  }).map(c => c.id);
  return failing.length ? { result: 'FAIL', reason: `gating cases not met: ${failing.join(', ')}` } : { result: 'PASS', reason: 'every gating case succeeded on all 3 attempts' };
}

/** Parse a local JSON file without ever echoing its contents (it may hold a password). */
export function parseLocal(text, what) {
  try { return JSON.parse(text); } catch { throw new Error(`refused: ${what} is not valid JSON (contents not shown)`); }
}

export async function run(argv, env, deps = {}) {
  const fetchImpl = deps.fetch ?? fetch, read = deps.read ?? (p => readFileSync(p, 'utf8'));
  const log = deps.log ?? (line => console.log(line)), sleep = deps.sleep ?? (ms => new Promise(r => setTimeout(r, ms)));
  // Everything below up to the first fetch is validation; a throw here means zero requests.
  if (Object.keys(env).some(k => /^(SUPABASE_URL|STUORA_URL|STUORA_HOST)$/.test(k))) throw new Error('refused: the host is fixed; remove URL overrides');
  const key = env.STUORA_PUBLISHABLE_KEY ?? '';
  if (!/^sb_publishable_[A-Za-z0-9_-]{10,200}$/.test(key)) throw new Error('refused: staging publishable key required');
  assertAllowed(HOST);
  const opts = parseArgs(argv);
  const { listings, cases } = deps.cases ?? loadCases();
  let manifestText, idsText;
  try { manifestText = read(opts.manifest); idsText = read(opts.ids); } catch { throw new Error('refused: manifest or fixture ids file cannot be read'); }
  const searcher = validateManifest(parseLocal(manifestText, 'manifest'), opts.run);
  const ids = validateIds(parseLocal(idsText, 'fixture ids'), listings);
  const plan = budget(opts.repeats, opts.pauseMs, cases.length);
  log(JSON.stringify({ host: HOST, run: opts.run, plan }));

  const call = async (path, init) => {
    const r = await fetchImpl(`https://${HOST}${path}`, { ...init, redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(PLAN.timeoutMs) });
    let body = null; try { body = await r.json(); } catch { /* not JSON */ }
    return { status: r.status, body };
  };
  const auth = await call('/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: key, 'content-type': 'application/json' }, body: JSON.stringify({ email: searcher.email, password: searcher.password }) });
  if (auth.status !== 200 || typeof auth.body?.access_token !== 'string') throw new Error(`stopped: sign-in failed (${auth.status})`);
  const token = auth.body.access_token;
  let claims = {}; try { claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()); } catch { /* checked below */ }
  if (claims.sub !== searcher.user_id || claims.email !== searcher.email) throw new Error('stopped: signed-in identity is not the manifest searcher');

  const rows = [];
  outer: for (let n = 0; n < opts.repeats; n++) for (const kase of cases) {
    let res;
    try {
      res = await call('/functions/v1/stuora-assistant', { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ query: kase.query, selectedCity: kase.city ?? 'Berlin' }) });
    } catch { res = { status: 0, body: null }; }
    const row = { case: kase.id, attempt: n + 1, status: res.status, ...classify(res.status, res.body, kase, ids) };
    rows.push(row); log(JSON.stringify(row));
    // Stop rather than keep hitting a throttle: one throttled answer ends the run (no verdict).
    if (row.outcome === 'throttled') { log(JSON.stringify({ stopped: 'throttled; no further requests' })); break outer; }
    await sleep(opts.pauseMs);
  }
  const summary = summarise(rows);
  const result = { summary, verdict: verdict(summary, cases) };
  log(JSON.stringify(result, null, 2));
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try { await run(process.argv.slice(2), process.env); }
  catch (e) { console.error(e.message); process.exit(2); }
}
