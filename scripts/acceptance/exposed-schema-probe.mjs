#!/usr/bin/env node
// Which schemas does the real staging API serve, and can a client list restricted accounts? Read-only.
//   STAGING_PUBLISHABLE_KEY=… [STAGING_USER_TOKEN=…] node scripts/acceptance/exposed-schema-probe.mjs
// STAGING_USER_TOKEN is the access token of an approved synthetic account; without it only the
// signed-out half is proven and the run ends as incomplete. Contacts staging only. Prints status,
// error code and the schema names the API itself reports: never keys, tokens or rows.
import { STAGING_REF, assertAllowed } from './preflight.mjs';

const HOST = `${STAGING_REF}.supabase.co`;
export const CLOSED_SCHEMAS = ['private', 'auth', 'storage', 'extensions', 'vault'];
/** Names that answer "who is suspended or unconfirmed"; none may be callable from outside. */
export const HIDDEN_FUNCTIONS = ['suspended_user_ids', 'unconfirmed_listing_owner_ids', 'current_user_audiences', 'is_suspended', 'is_eligible_listing_owner'];

async function call(fetchImpl, path, init, key, token) {
  try {
    const res = await fetchImpl(`https://${HOST}${path}`, { redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(15000), ...init,
      headers: { apikey: key, ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json', ...init.headers } });
    const text = await res.text(); let body = null; try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body };
  } catch { return { status: 0, body: null }; }
}

/** PASS needs the API's own refusal. No answer, or a different error, is never counted as a pass. */
export async function probe({ key, token, fetchImpl = fetch }) {
  assertAllowed(HOST);
  if (!key) throw new Error('STAGING_PUBLISHABLE_KEY is missing');
  if (/^sb_secret_/.test(key) || isServiceKey(key) || (token && isServiceKey(token))) throw new Error('refused: use the publishable key, never a secret or service key');
  const lines = [];
  for (const [who, t] of [['signed out', undefined], ...(token ? [['signed in', token]] : [])]) {
    const add = (check, r, ok) => lines.push({ who, check, result: r.status === 0 || r.status >= 500 ? 'INCONCLUSIVE' : ok ? 'PASS' : 'FAIL', status: r.status, code: typeof r.body?.code === 'string' ? r.body.code : null });
    // Control: proves that key and token are accepted, so that a refusal below means something.
    const control = await call(fetchImpl, '/rest/v1/listings?select=id&limit=1', { method: 'GET' }, key, t);
    add('control: the served schema answers', control, t ? control.status === 200 : control.status === 200 || control.body?.code === '42501');
    for (const schema of CLOSED_SCHEMAS) {
      const r = await call(fetchImpl, '/rest/v1/probe?select=*&limit=1', { method: 'GET', headers: { 'Accept-Profile': schema } }, key, t);
      add(`schema ${schema} is not served`, r, r.status === 406 && r.body?.code === 'PGRST106');
      if (schema === 'private') lines.at(-1).served = [r.body?.message, r.body?.hint].filter(x => typeof x === 'string').join(' ').match(/(?:following|exposed)[^:]*:\s*([a-z_, ]+)/i)?.[1]?.trim() ?? null;
    }
    for (const fn of HIDDEN_FUNCTIONS) {
      const inside = await call(fetchImpl, `/rest/v1/rpc/${fn}`, { method: 'POST', body: '{}', headers: { 'Content-Profile': 'private' } }, key, t);
      add(`private.${fn} cannot be called`, inside, inside.status === 406 && inside.body?.code === 'PGRST106');
      const wrapper = await call(fetchImpl, `/rest/v1/rpc/${fn}`, { method: 'POST', body: '{}' }, key, t);
      add(`no public function ${fn}`, wrapper, wrapper.status === 404 && wrapper.body?.code === 'PGRST202');
    }
    const g = await call(fetchImpl, '/graphql/v1', { method: 'POST', body: JSON.stringify({ query: '{ __schema { queryType { name } } }' }) }, key, t);
    add('GraphQL serves no schema', g, g.status >= 400 || (g.status === 200 && !g.body?.data?.__schema));
  }
  const result = lines.some(l => l.result === 'FAIL') ? 'FAIL' : lines.some(l => l.result === 'INCONCLUSIVE') || !token ? 'INCOMPLETE' : 'PASS';
  return { result, lines };
}

function isServiceKey(v) {
  try { return JSON.parse(Buffer.from(v.split('.')[1], 'base64url').toString()).role === 'service_role'; } catch { return false; }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { result, lines } = await probe({ key: process.env.STAGING_PUBLISHABLE_KEY, token: process.env.STAGING_USER_TOKEN });
  for (const l of lines) console.log(`${l.result}  ${l.who}: ${l.check}  (HTTP ${l.status}${l.code ? ', ' + l.code : ''}${l.served ? ', served: ' + l.served : ''})`);
  console.log(`exposed-schema probe: ${result}`);
  process.exit(result === 'PASS' ? 0 : result === 'FAIL' ? 1 : 3);
}
