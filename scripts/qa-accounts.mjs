// Prepares clearly labelled, isolated QA accounts for staging acceptance testing.
//
// Secrets: passwords are generated here and written ONLY to the run manifest
// .local/qa-accounts-<run>.json. The SQL files carry bcrypt hashes, never
// passwords, but are treated as sensitive too. Every file is created
// exclusively (it never overwrites) with mode 0600, inside .local/ forced to
// mode 0700. .local/ is ignored by the repository's .gitignore.
//
// No account is a university-verified student and none is an administrator.
//
//   node scripts/qa-accounts.mjs create <run>   -> manifest + .local/qa-accounts-<run>.sql
//   node scripts/qa-accounts.mjs cleanup <run>  -> .local/qa-cleanup-<run>.sql (fallback)
//   node scripts/qa-accounts.mjs forget-windows <run> -> .local/qa-forget-windows-<run>.sql (after delete-account)
//   node scripts/qa-accounts.mjs residue <run>  -> .local/qa-residue-<run>.sql (read-only zero-residue check)
//
// Preferred cleanup is the delete-account Edge Function, signed in as each
// account. The fallback SQL deletes only the exact UUIDs in the manifest and
// aborts unless every remaining one still carries this run's QA metadata and
// none is a platform administrator. Accounts already deleted are skipped, and
// a changed email address does not matter because nothing is matched by email.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, closeSync, lstatSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RUN_PATTERN = /^[a-z0-9]{4,12}$/;

export function assertRun(run) {
  if (!RUN_PATTERN.test(run ?? '')) throw new Error('Run id must be 4-12 lowercase letters or digits.');
  return run;
}

// Roles approved on 2026-12-13: two independent members, an ordinary member, a
// moderator, an employer applicant and an employer to be approved by Stanley.
export function roles(run) {
  assertRun(run);
  return [
    { key: 'member_a', email: `qa-member-a-${run}@qa.gismate.invalid`, name: 'QA Member A (test account)' },
    { key: 'member_b', email: `qa-member-b-${run}@qa.gismate.invalid`, name: 'QA Member B (test account)' },
    { key: 'member_c', email: `qa-member-c-${run}@qa.gismate.invalid`, name: 'QA Ordinary Member (test account)' },
    { key: 'moderator', email: `qa-moderator-${run}@qa.gismate.invalid`, name: 'QA Moderator (test account)', moderator: true },
    { key: 'employer_applicant', email: `hr@qa-applicant-${run}.example`, name: 'QA Employer Applicant (test account)' },
    { key: 'employer_approved', email: `hr@qa-employer-${run}.example`, name: 'QA Employer (test account)' },
  ];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const q = s => `'${String(s).replace(/'/g, "''")}'`;

/** Forces .local (or the given directory) to exist with mode 0700 and refuses symlinks. */
export function secureDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = lstatSync(dir);
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error(`${dir} must be a real directory.`);
  chmodSync(dir, 0o700);
  return dir;
}

/** Creates a new file exclusively with mode 0600; never overwrites. */
export function writeSecretFile(path, content) {
  const fd = openSync(path, 'wx', 0o600);
  try { writeSync(fd, content); } finally { closeSync(fd); }
  chmodSync(path, 0o600);
}

/** The manifest is the only source of identities for cleanup. */
export function newManifest(run, now = new Date()) {
  const accounts = roles(run).map(r => ({ ...r, id: randomUUID(), password: randomBytes(24).toString('base64url') }));
  return { run, created: now.toISOString(), accounts };
}

export function validateManifest(m) {
  assertRun(m?.run);
  const expected = roles(m.run).map(r => r.key);
  if (!Array.isArray(m.accounts) || m.accounts.length !== expected.length) throw new Error('Manifest has an unexpected number of accounts.');
  const seen = new Set();
  const emailFor = Object.fromEntries(roles(m.run).map(r => [r.key, r.email]));
  for (const a of m.accounts) {
    if (!UUID.test(a.id ?? '') || seen.has(a.id)) throw new Error('Manifest contains an invalid or duplicate account id.');
    if (!expected.includes(a.key)) throw new Error(`Manifest contains an unknown role ${a.key}.`);
    // The manifest records the ORIGINAL address; the account may have changed it since.
    if (a.email !== emailFor[a.key]) throw new Error(`Manifest email for ${a.key} does not match run ${m.run}.`);
    seen.add(a.id);
  }
  if (new Set(m.accounts.map(a => a.key)).size !== expected.length) throw new Error('Manifest roles are incomplete or duplicated.');
  return m;
}

export function buildCreateSql(manifest, hash) {
  const m = validateManifest(manifest);
  const rows = m.accounts.map(a => ({ ...a, hash: hash(a.password) }));
  const meta = a => JSON.stringify({ qa_run: m.run, qa_role: a.key });
  return `-- QA accounts for staging run ${m.run}. Labelled test accounts; not verified students; no administrator.
begin;
do $$ begin
  if exists (select 1 from auth.users where id in (${rows.map(a => q(a.id)).join(', ')}))
     or exists (select 1 from auth.users where raw_user_meta_data->>'qa_run' = ${q(m.run)})
    then raise exception 'QA run ${m.run} already exists'; end if;
end $$;
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, reauthentication_token, phone_change, phone_change_token)
values
${rows.map(a => `  ('00000000-0000-0000-0000-000000000000', ${q(a.id)}, 'authenticated', 'authenticated', ${q(a.email)}, ${q(a.hash)}, now(),
   '{"provider":"email","providers":["email"]}', ${q(meta(a))}, now(), now(), '', '', '', '', '', '', '', '')`).join(',\n')};
insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
values
${rows.map(a => `  (gen_random_uuid(), ${q(a.id)}, ${q(a.id)}, 'email', ${q(JSON.stringify({ sub: a.id, email: a.email, email_verified: true }))}, null, now(), now())`).join(',\n')};
${rows.map(a => `select set_config('request.jwt.claim.sub', ${q(a.id)}, true); set local role authenticated;
insert into public.profiles (id, display_name, city) values (${q(a.id)}, ${q(a.name)}, 'Berlin');
reset role;`).join('\n')}
${rows.filter(a => a.moderator).map(a => `insert into public.moderators (user_id) values (${q(a.id)});`).join('\n')}
do $$ begin
  if exists (select 1 from private.platform_admins where user_id in (${rows.map(a => q(a.id)).join(', ')}))
    then raise exception 'A QA account is an administrator; aborting'; end if;
  if exists (select 1 from auth.users u where u.id in (${rows.map(a => q(a.id)).join(', ')}) and private.is_verified_student(u.id))
    then raise exception 'A QA account is a verified student; aborting'; end if;
end $$;
select count(*) as qa_accounts_created from auth.users where id in (${rows.map(a => q(a.id)).join(', ')});
commit;
`;
}

// Per-account rate-limit scopes, keyed by the account UUID. Migration
// 20261213150000 removes exactly these when an account is deleted; until it is
// applied, a QA run removes them for its own manifest UUIDs only (tested to stay
// identical to the migration). Platform-wide windows (key 'all') are never touched.
export const ACCOUNT_RATE_SCOPES = Object.freeze({
  service_request_windows: Object.freeze(['ai_student_minute', 'ai_student_day', 'ext_student_minute', 'ext_student_day',
    'delete_attempt_hour', 'export_student_day']),
  listing_photo_attempt_windows: Object.freeze(['student_minute', 'student_hour']),
});
const rateWindowDeletes = idsSql => Object.entries(ACCOUNT_RATE_SCOPES).map(([table, scopes]) =>
  `delete from private.${table} where scope in (${scopes.map(q).join(', ')}) and scope_key in (${idsSql}) returning 1`);

export function buildCleanupSql(manifest, expectedRun = manifest?.run) {
  const m = validateManifest(manifest);
  if (m.run !== assertRun(expectedRun)) throw new Error(`QA manifest run mismatch: manifest ${m.run}, requested ${expectedRun}.`);
  const values = m.accounts.map(a => `(${q(a.id)}::uuid, ${q(a.key)})`).join(', ');
  return `-- Fallback cleanup for QA run ${m.run}: exact manifest UUIDs only, never email patterns.
-- Preferred: the delete-account Edge Function signed in as each account.
begin;
create temporary table _qa_manifest (id uuid primary key, role text not null) on commit drop;
insert into _qa_manifest values ${values};
do $$
declare v_bad text;
begin
  -- Lock the accounts first so nothing can change between validation and deletion.
  perform 1 from auth.users u join _qa_manifest m on m.id = u.id for update of u;
  -- Every account still present must carry this run's QA metadata for its exact role.
  select string_agg(u.id::text || ' (' || coalesce(u.raw_user_meta_data->>'qa_run','-') || '/' || coalesce(u.raw_user_meta_data->>'qa_role','-') || ')', ', ')
    into v_bad
    from auth.users u join _qa_manifest m on m.id = u.id
   where u.raw_user_meta_data->>'qa_run' is distinct from ${q(m.run)}
      or u.raw_user_meta_data->>'qa_role' is distinct from m.role;
  if v_bad is not null then raise exception 'QA identity mismatch, nothing deleted: %', v_bad; end if;
  if exists (select 1 from private.platform_admins p join _qa_manifest m on m.id = p.user_id)
    then raise exception 'A manifest account is a platform administrator, nothing deleted'; end if;
end $$;
delete from public.moderators where user_id in (select id from _qa_manifest);
-- Record what was deleted, then count what remains in a SEPARATE statement: a
-- DELETE ... RETURNING CTE and a count in the same statement share one snapshot.
create temporary table _qa_removed on commit drop as
  with gone as (delete from auth.users where id in (select id from _qa_manifest) returning id)
  select id from gone;
-- Rate-limit windows of the removed accounts (allowlisted per-account scopes only;
-- a no-op once migration 20261213150000's deletion trigger has already removed them).
create temporary table _qa_windows on commit drop as
  with w1 as (${rateWindowDeletes("select id::text from _qa_removed")[0]}),
       w2 as (${rateWindowDeletes("select id::text from _qa_removed")[1]})
  select (select count(*) from w1) + (select count(*) from w2) as n;
select (select count(*) from _qa_removed)::int as qa_accounts_removed,
       ((select count(*) from _qa_manifest) - (select count(*) from _qa_removed))::int as already_absent,
       (select count(*) from auth.users where id in (select id from _qa_manifest))::int as remaining,
       (select n from _qa_windows)::int as rate_windows_removed;
commit;
`;
}

// After the preferred path (delete-account per account) and before migration
// 20261213150000 is live: remove the run's own rate-limit windows. Refuses unless
// every manifest account is already gone, so a live account's limits are never reset.
export function buildForgetWindowsSql(manifest, expectedRun = manifest?.run) {
  const m = validateManifest(manifest);
  if (m.run !== assertRun(expectedRun)) throw new Error(`QA manifest run mismatch: manifest ${m.run}, requested ${expectedRun}.`);
  const ids = m.accounts.map(a => `(${q(a.id)}::uuid)`).join(', ');
  return `-- Rate-limit window cleanup for QA run ${m.run}: exact manifest UUIDs, allowlisted per-account scopes only.
begin;
create temporary table _qa_manifest (id uuid primary key) on commit drop;
insert into _qa_manifest values ${ids};
do $$
begin
  if exists (select 1 from auth.users u join _qa_manifest m on m.id = u.id)
    then raise exception 'A manifest account still exists; delete the accounts first. Nothing removed.'; end if;
end $$;
create temporary table _qa_windows on commit drop as
  with w1 as (${rateWindowDeletes("select id::text from _qa_manifest")[0]}),
       w2 as (${rateWindowDeletes("select id::text from _qa_manifest")[1]})
  select (select count(*) from w1) + (select count(*) from w2) as n;
select (select n from _qa_windows)::int as rate_windows_removed;
commit;
`;
}

// Zero-residue check after cleanup. Read-only: one SELECT, no writes, no secrets
// (it carries the manifest UUIDs only). Supported columns
// (uuid, uuid[], text, varchar, json, jsonb, text[], varchar[]) in the public, private,
// auth and storage schemas are scanned for the exact UUIDs. A table the session
// cannot read raises an error. Active RLS makes the result inconclusive.
// Text columns are also searched for each manifest address's email fingerprint
// (sha256 of the trimmed, lower-cased address, as private.email_fingerprint
// computes it), because a suspension keeps that fingerprint after deletion.
// An address the account changed to during the run is not in the manifest:
// check it privately without logging the address.
// Any non-zero cell must be classified in the run record as either documented
// retention (for example the Auth audit log) or residue, and residue fails the run.
export const RESIDUE_SCHEMAS = ['public', 'private', 'auth', 'storage'];
export function buildResidueSql(manifest, expectedRun = manifest?.run) {
  const m = validateManifest(manifest);
  if (m.run !== assertRun(expectedRun)) throw new Error(`QA manifest run mismatch: manifest ${m.run}, requested ${expectedRun}.`);
  const ids = `'{${m.accounts.map(a => a.id.toLowerCase()).join(',')}}'`;
  const prints = m.accounts.map(a => createHash('sha256').update(a.email.trim().toLowerCase(), 'utf8').digest('hex'));
  const needles = `'{${[...m.accounts.map(a => a.id.toLowerCase()), ...prints].join(',')}}'`;
  const schemas = RESIDUE_SCHEMAS.map(s => `'${s}'`).join(', ');
  return `-- Zero-residue check for QA run ${m.run} (read-only; exact manifest UUIDs only).
with ids as (select ${ids}::uuid[] as a, ${needles}::text[] as needles),
cols as (
  select n.nspname as s, c.relname as t, a.attname as col, row_security_active(c.oid) as filtered, format_type(a.atttypid, null) as ty
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r', 'p') and not c.relispartition
    and n.nspname in (${schemas})
    and a.attnum > 0 and not a.attisdropped
    and format_type(a.atttypid, null) in ('uuid', 'uuid[]', 'text', 'character varying', 'json', 'jsonb', 'text[]', 'character varying[]')
),
hits as (
  select s, t, col, ty, case when not filtered then ((xpath('/row/n/text()', query_to_xml(
    case ty
      when 'uuid' then format('select count(*) as n from %I.%I where %I = any(%L::uuid[])', s, t, col, (select a from ids))
      when 'uuid[]' then format('select count(*) as n from %I.%I where %I && %L::uuid[]', s, t, col, (select a from ids))
      else format('select count(*) as n from %I.%I x where exists (select 1 from unnest(%L::text[]) u where strpos(lower(x.%I::text), u) > 0)',
                  s, t, (select needles from ids), col)
    end, false, true, '')))[1])::text::bigint end as n
  from cols
)
select (select count(*) from cols)::int as columns_checked,
       count(*) filter (where n is null)::int as unchecked_columns,
       case when count(n) = count(*) and count(*) > 0 then coalesce(sum(n),0)::int end as cells_with_references,
       coalesce(jsonb_agg(jsonb_build_object('schema', s, 'table', t, 'column', col, 'type', ty, 'rows', n)
                          order by s, t, col) filter (where n > 0), '[]'::jsonb) as references
from hits;
`;
}

async function main([mode, run]) {
  if (!['create', 'cleanup', 'forget-windows', 'residue'].includes(mode)) throw new Error('usage: qa-accounts.mjs create|cleanup|forget-windows|residue <run>');
  assertRun(run);
  const dir = secureDir('.local');
  const manifestPath = `${dir}/qa-accounts-${run}.json`;
  if (mode === 'create') {
    const { default: bcrypt } = await import('bcryptjs'); // pinned devDependency
    const manifest = newManifest(run);
    writeSecretFile(manifestPath, JSON.stringify(manifest, null, 2));
    // bcryptjs 3 emits $2b$ hashes; Supabase Auth (Go x/crypto/bcrypt) accepts them. The first QA
    // sign-in on staging confirms this; if it fails, run the cleanup before anything else.
    writeSecretFile(`${dir}/qa-accounts-${run}.sql`, buildCreateSql(manifest, p => bcrypt.hashSync(p, 10)));
    console.log(`Wrote ${manifestPath} (passwords, 0600) and ${dir}/qa-accounts-${run}.sql (hashes only, 0600).`);
  } else if (mode === 'cleanup') {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    writeSecretFile(`${dir}/qa-cleanup-${run}.sql`, buildCleanupSql(manifest, run));
    console.log(`Wrote ${dir}/qa-cleanup-${run}.sql (0600).`);
  } else if (mode === 'forget-windows') {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    writeSecretFile(`${dir}/qa-forget-windows-${run}.sql`, buildForgetWindowsSql(manifest, run));
    console.log(`Wrote ${dir}/qa-forget-windows-${run}.sql (0600).`);
  } else {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    writeSecretFile(`${dir}/qa-residue-${run}.sql`, buildResidueSql(manifest, run));
    console.log(`Wrote ${dir}/qa-residue-${run}.sql (0600, read-only check).`);
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url)
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
