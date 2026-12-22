#!/usr/bin/env node
// Which schemas does the real staging API serve, and can a client list restricted accounts?
//   STAGING_PUBLISHABLE_KEY=… STAGING_USER_TOKEN=… STAGING_USER_ID=… STAGING_DB_EVIDENCE=evidence.json STAGING_PHASE=before \
//     node scripts/acceptance/exposed-schema-probe.mjs
// - STAGING_USER_TOKEN: access token of an approved synthetic member; STAGING_USER_ID: its id from the QA manifest.
// - STAGING_DB_EVIDENCE: output of exposed-schema-db.sql from the same phase, at most 24 hours old.
// - STAGING_PHASE: "before" or "after" the visibility migration 20261219060000.
// Order, and where it stops:
//   1. evidence: checked first, without any request. Anything missing, empty, null, stale, from another
//      project or from the wrong phase ends the run.
//   2. identity, then privileges: the first answer that is not exactly right ends the run.
//   3. closed schemas: if private is served, no function in it is called.
//   4. functions and GraphQL.
// It cannot change anything: functions are called with GET, which the API runs in a read-only
// transaction, with an id that belongs to nobody; GraphQL receives two fixed read queries.
// PASS needs every step. Prints status, error code and served schema names: never keys, tokens, emails or rows.
import { readFileSync } from 'node:fs';
import { STAGING_REF, assertAllowed } from './preflight.mjs';

const HOST = `${STAGING_REF}.supabase.co`, NIL = '00000000-0000-4000-8000-000000000000';
export const CLOSED_SCHEMAS = ['private', 'auth', 'storage', 'extensions', 'vault'];
const MAY_BE_SERVED = ['public', 'graphql_public'];
/** Every function in `private` that members may execute, with its real arguments. tests/account-enumeration.test.mjs keeps this equal to the migrations. */
export const PRIVATE_FUNCTIONS = {
  can_access_group: { p_group: NIL }, contact_allowed: { p_other: NIL }, current_user_audiences: {}, current_user_can_see: { p_audience: 'members' },
  current_user_is_gisma_student: {}, current_user_is_member: {}, current_user_is_verified_student: {}, employer_listing_hidden: { p_listing: NIL },
  is_conversation_creator: { target_conversation: NIL }, is_eligible_listing_owner: { p_owner: NIL }, is_suspended: { p_user: NIL },
  owner_remove_student_group_member: { p_group_id: NIL, p_user_id: NIL }, owner_restore_student_group_member: { p_group_id: NIL, p_user_id: NIL },
  start_listing_conversation_impl: { p_listing_id: NIL }, suspended_user_ids: {}, unconfirmed_listing_owner_ids: {},
  // R-18 (20261222160000). Until that migration is applied on stuora-staging, a live 'after' probe reports it missing.
  confirmed_member_ids: {},
};
/** Functions that exist only after the visibility migration. */
export const AFTER_ONLY = ['current_user_audiences', 'suspended_user_ids', 'unconfirmed_listing_owner_ids', 'confirmed_member_ids'];
/** pg_control_system() of stuora-staging, read on 20 December 2026. A new or restored project has another one: then check and change it here. */
export const STAGING_SYSTEM_IDENTIFIER = '7692131729119822239';
export const inventory = phase => Object.entries(PRIVATE_FUNCTIONS).filter(([name]) => phase === 'after' || !AFTER_ONLY.includes(name))
  .map(([name, args]) => `${name}(${Object.keys(args)})`).sort();
const PLACEHOLDER = 'pg_graphql extension is not enabled.';
const SYNTHETIC = /^qa-member-[abc]-[a-z0-9]{4,16}@qa\.gismate\.invalid$/;

function claims(token) { try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()); } catch { return {}; } }

async function call(fetchImpl, path, init, key, token) {
  try {
    const res = await fetchImpl(`https://${HOST}${path}`, { redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(15000), ...init,
      headers: { apikey: key, ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json', ...init.headers } });
    const text = await res.text(); let body = null; try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body };
  } catch { return { status: 0, body: null }; }
}

/** Everything the database must have said. Each entry is true, false (wrong) or null (not usable). */
export function checkEvidence(e, phase, now) {
  const out = [], add = (check, ok) => out.push({ who: 'database', check, result: ok === null ? 'INCONCLUSIVE' : ok ? 'PASS' : 'FAIL', status: null, code: null });
  if (phase !== 'before' && phase !== 'after') { add('STAGING_PHASE says "before" or "after"', null); return out; }
  const captured = typeof e?.captured_at === 'string' && /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d/.test(e.captured_at) ? Date.parse(e.captured_at) : NaN, age = now - captured;
  add('evidence is at most 24 hours old', Number.isFinite(captured) && age >= -300_000 && age <= 86_400_000 ? true : null);
  add('evidence comes from stuora-staging', typeof e?.system_identifier === 'string' && e.system_identifier ? e.system_identifier === STAGING_SYSTEM_IDENTIFIER : null);
  add(`visibility migration is ${phase === 'after' ? 'active' : 'not active yet'}`, typeof e?.fast_rules_active === 'boolean' ? e.fast_rules_active === (phase === 'after') : null);
  const names = x => Array.isArray(x) && x.length > 0 && x.every(v => typeof v === 'string' && v);
  add('pg_graphql is not installed', names(e?.extensions) && e.extensions.includes('plpgsql') ? !e.extensions.includes('pg_graphql') : null);
  const g = e?.graphql_functions;
  add('the only GraphQL function is the placeholder', Array.isArray(g) && g.length > 0 && g.every(f => typeof f?.signature === 'string' && typeof f.placeholder === 'boolean')
    ? g.length === 1 && g[0].signature === 'graphql_public.graphql' && g[0].placeholder : null);
  add('signed-out clients may not use private', typeof e?.anon_private_usage === 'boolean' ? !e.anon_private_usage : null);
  for (const [key, label] of [['anon_public_functions', 'signed-out clients may execute no public function'], ['public_views', 'no view in public']])
    add(label, Number.isInteger(e?.[key]) && e[key] >= 0 ? e[key] === 0 : null);
  const p = e?.private_callable, usable = Array.isArray(p) && p.length > 0 && p.every(f => typeof f?.name === 'string' && f.name && Array.isArray(f.args) && f.args.every(x => typeof x === 'string' && x));
  const want = inventory(phase);
  add(`private holds exactly the ${want.length} known member functions, with their arguments`, usable ? JSON.stringify(p.map(f => `${f.name}(${f.args})`).sort()) === JSON.stringify(want) : null);
  return out;
}

export async function probe({ key, token, userId, evidence, phase, now = new Date(), fetchImpl = fetch }) {
  assertAllowed(HOST);
  if (!key) throw new Error('STAGING_PUBLISHABLE_KEY is missing');
  if (/^sb_secret_/.test(key) || claims(key).role === 'service_role' || (token && claims(token).role === 'service_role')) throw new Error('refused: use the publishable key, never a secret or service key');
  const lines = checkEvidence(evidence, phase, now);
  const end = stopped => ({ result: lines.some(l => l.result === 'FAIL') ? 'FAIL' : lines.some(l => l.result !== 'PASS') || stopped ? 'INCOMPLETE' : 'PASS', stopped: stopped ?? null, lines });
  const bad = () => lines.at(-1).result !== 'PASS';
  if (lines.some(l => l.result !== 'PASS')) return end('evidence: no request was sent');
  const judge = who => (check, r, ok) => { lines.push({ who, check, result: r.status === 0 || r.status >= 500 || ok === null ? 'INCONCLUSIVE' : ok ? 'PASS' : 'FAIL', status: r.status, code: typeof r.body?.code === 'string' ? r.body.code : null }); };
  const client = t => ({
    get: (path, headers) => call(fetchImpl, path, { method: 'GET', headers }, key, t),
    // GET: the API runs the function in a read-only transaction, so that nothing can be written even if it exists.
    rpc: (fn, args, schema) => call(fetchImpl, `/rest/v1/rpc/${fn}?${new URLSearchParams(args)}`, { method: 'GET', headers: schema ? { 'Accept-Profile': schema } : {} }, key, t),
  });

  // Who is asking? Nothing else is sent until this is certain.
  if (!token) return end('no synthetic member: no request was sent');
  {
    const add = judge('signed in'), { get, rpc } = client(token), c = claims(token);
    add('token: staging, signed-in role, not anonymous, approved id', { status: 200, body: null }, c.iss === `https://${HOST}/auth/v1` && c.role === 'authenticated' && [c.aud].flat().includes('authenticated')
      && c.is_anonymous !== true && typeof userId === 'string' && /^[0-9a-f-]{36}$/.test(userId) && c.sub === userId);
    if (bad()) return end('identity');
    const user = await get('/auth/v1/user');
    add('sign-in service confirms the same synthetic member', user, user.status === 200 && user.body?.id === userId && user.body?.role === 'authenticated' && SYNTHETIC.test(user.body?.email ?? ''));
    if (bad()) return end('identity');
    const own = await get(`/rest/v1/profiles?select=id&id=eq.${userId}`);
    add('database sees the same member', own, own.status === 200 && Array.isArray(own.body) && own.body.length === 1 && own.body[0].id === userId);
    if (bad()) return end('identity');
    for (const fn of ['am_i_moderator', 'am_i_platform_admin']) {
      const r = await rpc(fn, {});
      add(`${fn} answers "no"`, r, r.status === 200 && r.body === false);
      if (bad()) return end('privilege');
    }
  }
  for (const [who, t] of [['signed out', undefined], ['signed in', token]]) {
    const add = judge(who), { get, rpc } = client(t);
    if (!t) for (const fn of ['am_i_moderator', 'am_i_platform_admin']) {
      const r = await rpc(fn, {});
      add(`${fn} is refused`, r, r.body?.code === '42501');
      if (bad()) return end('privilege');
    }
    for (const schema of CLOSED_SCHEMAS) {
      const r = await get('/rest/v1/probe?select=*&limit=1', { 'Accept-Profile': schema });
      add(`schema ${schema} is not served`, r, r.status === 406 && r.body?.code === 'PGRST106');
      if (bad()) return end(`schema ${schema}: no function was called`);
      if (schema === 'private') {
        const served = [r.body?.message, r.body?.hint].filter(x => typeof x === 'string').join(' ').match(/(?:following|exposed)[^:]*:\s*([a-z_, ]+)/i)?.[1]?.split(',').map(s => s.trim()).filter(Boolean) ?? null;
        add('the API names only public schemas as served', r, served === null ? null : served.includes('public') && served.every(s => MAY_BE_SERVED.includes(s)));
        lines.at(-1).served = served?.join(', ') ?? null;
        if (bad()) return end('served schemas');
      }
    }
    for (const [fn, args] of Object.entries(PRIVATE_FUNCTIONS)) {
      const inside = await rpc(fn, args, 'private');
      add(`private.${fn}(${Object.keys(args)}) cannot be called`, inside, inside.status === 406 && inside.body?.code === 'PGRST106');
      const wrapper = await rpc(fn, args);
      add(`no public function ${fn}(${Object.keys(args)})`, wrapper, wrapper.status === 404 && wrapper.body?.code === 'PGRST202');
      if (lines.slice(-2).some(l => l.result !== 'PASS')) return end(`function ${fn}`);
    }
    // GraphQL: data of any kind fails. Only Supabase's own "not enabled" answer counts as a refusal;
    // any other error, or introspection being off, says nothing about whether data can be queried.
    for (const query of ['{ __typename }', '{ listingsCollection(first: 1) { edges { node { id } } } }']) {
      const g = await call(fetchImpl, '/graphql/v1', { method: 'POST', body: JSON.stringify({ query }) }, key, t);
      const errors = Array.isArray(g.body?.errors) ? g.body.errors : [];
      const answered = g.body?.data !== undefined && g.body?.data !== null;
      add(`GraphQL ${query.slice(2, 20).trim()}`, g, answered ? false : errors.length === 1 && errors[0]?.message === PLACEHOLDER ? true : null);
    }
  }
  return end();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const e = process.env, raw = e.STAGING_DB_EVIDENCE ? JSON.parse(readFileSync(e.STAGING_DB_EVIDENCE, 'utf8')) : undefined;
  const { result, stopped, lines } = await probe({ key: e.STAGING_PUBLISHABLE_KEY, token: e.STAGING_USER_TOKEN, userId: e.STAGING_USER_ID, phase: e.STAGING_PHASE, evidence: raw?.evidence ?? raw });
  for (const l of lines) console.log(`${l.result}  ${l.who}: ${l.check}${l.status === null ? '' : `  (HTTP ${l.status}${l.code ? ', ' + l.code : ''}${l.served ? ', served: ' + l.served : ''})`}`);
  if (stopped) console.log(`stopped at ${stopped}`);
  console.log(`exposed-schema probe (${e.STAGING_PHASE ?? 'no phase'}): ${result}`);
  process.exit(result === 'PASS' ? 0 : result === 'FAIL' ? 1 : 3);
}
