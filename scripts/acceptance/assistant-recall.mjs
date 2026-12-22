// R-16 staging recall run for the stuora-assistant function. Read-only against the assistant:
// it signs in as one synthetic searcher and asks each case several times. It never creates,
// changes or deletes anything; fixtures are seeded and removed separately, with approval.
//
//   STUORA_PUBLISHABLE_KEY=sb_publishable_... node scripts/acceptance/assistant-recall.mjs \
//     <supabase-url> <manifest.json> <fixture-ids.json> [repeats=5] [pause-ms=8000]
//
// manifest.json: { "searcher": { "email": "...", "password": "..." } } in .local/ (mode 0600).
// fixture-ids.json: { "<case listing key>": "<listing uuid>" } written by the seeding step.
// Output: one JSON line per attempt and a summary per case. A 429 or quota answer is
// "throttled", never a success; other failures are "error". Passwords and tokens are never printed.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function classify(status, body, kase, ids) {
  // 429 RATE_LIMIT is the per-student assistant limit. A provider failure is not an error: the
  // function answers from rules, so `source` is recorded and summarised separately.
  if (status === 429 || body?.code === 'RATE_LIMIT') return { outcome: 'throttled' };
  if (status !== 200 || !Array.isArray(body?.results)) return { outcome: 'error', status };
  const known = new Set(Object.values(ids));
  const got = body.results.map(r => r.id);
  const keyOf = Object.fromEntries(Object.entries(ids).map(([k, v]) => [v, k]));
  const unknown = got.filter(id => !known.has(id));
  const forbidden = (kase.forbid ?? []).filter(k => got.includes(ids[k]));
  const expected = (kase.expect ?? []).map(k => ids[k]);
  const found = expected.filter(id => got.includes(id));
  let outcome;
  if (kase.browse) outcome = got.length > 0 ? 'success' : 'miss';
  else if (!expected.length) outcome = got.length === 0 ? 'success' : 'miss';
  else if (kase.any) outcome = found.length > 0 ? 'success' : 'miss';
  else outcome = found.length === expected.length ? 'success' : 'miss';
  if (outcome === 'success' && forbidden.length) outcome = 'imprecise';
  return { outcome, found: found.map(id => keyOf[id]), forbidden, unknown: unknown.length, source: body.source ?? null, terms: body.intent?.terms ?? null };
}

export function summarise(rows) {
  const out = {};
  for (const r of rows) {
    const s = (out[r.case] ??= { attempts: 0, success: 0, miss: 0, imprecise: 0, throttled: 0, error: 0, unknown_ids: 0, sources: {} });
    s.attempts++; s[r.outcome]++; s.unknown_ids += r.unknown ?? 0;
    if (r.source) s.sources[r.source] = (s.sources[r.source] ?? 0) + 1;
  }
  return out;
}

async function main() {
  const [url, manifestPath, idsPath, repeats = '5', pause = '8000'] = process.argv.slice(2);
  const key = process.env.STUORA_PUBLISHABLE_KEY ?? '';
  if (!/^sb_publishable_/.test(key)) throw new Error('Use the staging publishable key only.');
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url ?? '')) throw new Error('Supabase URL required.');
  const { searcher } = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const ids = JSON.parse(readFileSync(idsPath, 'utf8'));
  const { cases } = JSON.parse(readFileSync(new URL('./assistant-recall-cases.json', import.meta.url), 'utf8'));
  const auth = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: key, 'content-type': 'application/json' }, body: JSON.stringify({ email: searcher.email, password: searcher.password }) });
  if (!auth.ok) throw new Error(`Sign-in failed: ${auth.status}`);
  const token = (await auth.json()).access_token;
  const rows = [];
  for (let n = 0; n < Number(repeats); n++) for (const kase of cases) {
    const r = await fetch(`${url}/functions/v1/stuora-assistant`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ query: kase.query, selectedCity: kase.city ?? 'Berlin' }) });
    let body = null; try { body = await r.json(); } catch { /* non-JSON */ }
    const row = { case: kase.id, attempt: n + 1, status: r.status, ...classify(r.status, body, kase, ids) };
    rows.push(row); console.log(JSON.stringify(row));
    await new Promise(res => setTimeout(res, Number(pause)));
  }
  console.log(JSON.stringify({ summary: summarise(rows) }, null, 2));
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
