#!/usr/bin/env node
// Which schemas does the real staging API serve, and can a client list restricted accounts? Read-only.
//   STAGING_PUBLISHABLE_KEY=… STAGING_USER_TOKEN=… STAGING_USER_ID=… STAGING_DB_EVIDENCE=evidence.json \
//     node scripts/acceptance/exposed-schema-probe.mjs
// - STAGING_USER_TOKEN: access token of an approved synthetic member; STAGING_USER_ID: its id from the QA manifest.
// - STAGING_DB_EVIDENCE: output of exposed-schema-db.sql, at most 24 hours old.
// PASS needs all of them. Anything missing, unanswered or unexplained ends as INCOMPLETE, never as a pass.
// Contacts staging only. Prints status, error code and served schema names: never keys, tokens, emails or rows.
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
};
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

export async function probe({ key, token, userId, evidence, now = new Date(), fetchImpl = fetch }) {
  assertAllowed(HOST);
  if (!key) throw new Error('STAGING_PUBLISHABLE_KEY is missing');
  if (/^sb_secret_/.test(key) || claims(key).role === 'service_role' || (token && claims(token).role === 'service_role')) throw new Error('refused: use the publishable key, never a secret or service key');
  const lines = [];
  for (const [who, t] of [['signed out', undefined], ...(token ? [['signed in', token]] : [])]) {
    const add = (check, r, ok) => lines.push({ who, check, result: r.status === 0 || r.status >= 500 || ok === null ? 'INCONCLUSIVE' : ok ? 'PASS' : 'FAIL', status: r.status, code: typeof r.body?.code === 'string' ? r.body.code : null });
    const get = (path, headers) => call(fetchImpl, path, { method: 'GET', headers }, key, t);
    const rpc = (fn, args, headers) => call(fetchImpl, `/rest/v1/rpc/${fn}`, { method: 'POST', body: JSON.stringify(args), headers }, key, t);

    if (t) {
      // Who is asking? Three independent answers must name the approved synthetic member.
      const c = claims(t), here = { status: 200, body: null };
      add('token: staging, signed-in role, not anonymous, approved id', here, c.iss === `https://${HOST}/auth/v1` && c.role === 'authenticated' && [c.aud].flat().includes('authenticated')
        && c.is_anonymous !== true && typeof userId === 'string' && c.sub === userId);
      const user = await get('/auth/v1/user');
      add('sign-in service confirms the same synthetic member', user, user.status === 200 && user.body?.id === userId && user.body?.role === 'authenticated' && SYNTHETIC.test(user.body?.email ?? ''));
      const own = await get(`/rest/v1/profiles?select=id&id=eq.${encodeURIComponent(String(userId))}`);
      add('database sees the same member', own, own.status === 200 && Array.isArray(own.body) && own.body.length === 1 && own.body[0].id === userId);
    }
    // Functions can be called with this key, by members only, and this member has no special role.
    for (const fn of ['am_i_moderator', 'am_i_platform_admin']) {
      const r = await rpc(fn, {});
      add(t ? `${fn} answers "no"` : `${fn} is refused`, r, t ? r.status === 200 && r.body === false : r.body?.code === '42501');
    }

    for (const schema of CLOSED_SCHEMAS) {
      const r = await get('/rest/v1/probe?select=*&limit=1', { 'Accept-Profile': schema });
      add(`schema ${schema} is not served`, r, r.status === 406 && r.body?.code === 'PGRST106');
      if (schema === 'private') {
        const served = [r.body?.message, r.body?.hint].filter(x => typeof x === 'string').join(' ').match(/(?:following|exposed)[^:]*:\s*([a-z_, ]+)/i)?.[1]?.split(',').map(s => s.trim()).filter(Boolean) ?? null;
        add('the API names only public schemas as served', r, served === null ? null : served.includes('public') && served.every(s => MAY_BE_SERVED.includes(s)));
        lines.at(-1).served = served?.join(', ') ?? null;
      }
    }
    for (const [fn, args] of Object.entries(PRIVATE_FUNCTIONS)) {
      const inside = await rpc(fn, args, { 'Content-Profile': 'private' });
      add(`private.${fn}(${Object.keys(args)}) cannot be called`, inside, inside.status === 406 && inside.body?.code === 'PGRST106');
      const wrapper = await rpc(fn, args);
      add(`no public function ${fn}(${Object.keys(args)})`, wrapper, wrapper.status === 404 && wrapper.body?.code === 'PGRST202');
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

  const db = (check, ok) => lines.push({ who: 'database', check, result: ok === null ? 'INCONCLUSIVE' : ok ? 'PASS' : 'FAIL', status: null, code: null });
  const age = evidence ? now - new Date(evidence.captured_at) : NaN;
  if (!(age >= -300_000 && age <= 86_400_000)) db('evidence from exposed-schema-db.sql, at most 24 hours old', null);
  else {
    db('pg_graphql is not installed', Array.isArray(evidence.extensions) && !evidence.extensions.includes('pg_graphql'));
    db('GraphQL functions are only the placeholder', Array.isArray(evidence.graphql_functions) && evidence.graphql_functions.every(f => f.placeholder === true));
    db('signed-out clients: no use of private, no public function', evidence.anon_private_usage === false && Number(evidence.anon_public_functions) === 0);
    db('no view in public', Number(evidence.public_views) === 0);
    // A member-callable private function that this probe did not try, or tried with other arguments, is a gap.
    const known = (evidence.private_callable ?? [{ name: '?' }]).every(f => PRIVATE_FUNCTIONS[f.name] && Object.keys(PRIVATE_FUNCTIONS[f.name]).join() === (f.args ?? []).join());
    db('every private function was tried with its real arguments', known);
  }
  const result = lines.some(l => l.result === 'FAIL') ? 'FAIL' : lines.some(l => l.result === 'INCONCLUSIVE') || !token ? 'INCOMPLETE' : 'PASS';
  return { result, lines };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const e = process.env, raw = e.STAGING_DB_EVIDENCE ? JSON.parse(readFileSync(e.STAGING_DB_EVIDENCE, 'utf8')) : undefined;
  const { result, lines } = await probe({ key: e.STAGING_PUBLISHABLE_KEY, token: e.STAGING_USER_TOKEN, userId: e.STAGING_USER_ID, evidence: raw?.evidence ?? raw });
  for (const l of lines) console.log(`${l.result}  ${l.who}: ${l.check}${l.status === null ? '' : `  (HTTP ${l.status}${l.code ? ', ' + l.code : ''}${l.served ? ', served: ' + l.served : ''})`}`);
  console.log(`exposed-schema probe: ${result}`);
  process.exit(result === 'PASS' ? 0 : result === 'FAIL' ? 1 : 3);
}
