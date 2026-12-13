// Prepares clearly labelled, isolated QA accounts for staging acceptance testing.
// Passwords are generated here and written ONLY to .local/qa-accounts-<run>.json
// (git-ignored, mode 0600). The SQL contains bcrypt hashes, never passwords.
// No account is verified as a university student and none is an administrator.
//
//   node scripts/qa-accounts.mjs create <run>   -> .local/qa-accounts-<run>.sql
//   node scripts/qa-accounts.mjs cleanup <run>  -> .local/qa-cleanup-<run>.sql
//
// Requires bcryptjs (NODE_PATH or a local install); staging only, by approval.
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync, readFileSync, existsSync, chmodSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const [mode, run] = process.argv.slice(2);
if (!['create', 'cleanup'].includes(mode) || !/^[a-z0-9]{4,12}$/.test(run ?? ''))
  throw new Error('usage: qa-accounts.mjs create|cleanup <run: 4-12 lowercase letters/digits>');
mkdirSync('.local', { recursive: true });
const secrets = `.local/qa-accounts-${run}.json`;

// Roles approved on 2026-12-13: two independent members, an ordinary member, a
// moderator, an employer applicant and an employer to be approved by Stanley.
export const roles = run => [
  { key: 'member_a', email: `qa-member-a-${run}@qa.gismate.invalid`, name: 'QA Member A (test account)' },
  { key: 'member_b', email: `qa-member-b-${run}@qa.gismate.invalid`, name: 'QA Member B (test account)' },
  { key: 'member_c', email: `qa-member-c-${run}@qa.gismate.invalid`, name: 'QA Ordinary Member (test account)' },
  { key: 'moderator', email: `qa-moderator-${run}@qa.gismate.invalid`, name: 'QA Moderator (test account)', moderator: true },
  { key: 'employer_applicant', email: `hr@qa-applicant-${run}.example`, name: 'QA Employer Applicant (test account)' },
  { key: 'employer_approved', email: `hr@qa-employer-${run}.example`, name: 'QA Employer (test account)' },
];

const q = s => `'${String(s).replace(/'/g, "''")}'`;

if (mode === 'create') {
  if (existsSync(secrets)) throw new Error(`${secrets} exists; choose a new run id`);
  const bcrypt = createRequire(import.meta.url)('bcryptjs');
  const accounts = roles(run).map(r => ({ ...r, id: randomUUID(), password: randomBytes(24).toString('base64url') }));
  writeFileSync(secrets, JSON.stringify({ run, created: new Date().toISOString(), accounts }, null, 2), { mode: 0o600 });
  chmodSync(secrets, 0o600);
  const rows = accounts.map(a => ({ ...a, hash: bcrypt.hashSync(a.password, 10) }));
  const sql = `-- QA accounts for staging run ${run}. Labelled test accounts; not verified students; no administrator.
begin;
do $$ begin
  if exists (select 1 from auth.users where email like '%-${run}@qa.gismate.invalid' or email like 'hr@qa-%-${run}.example')
    then raise exception 'QA run ${run} already exists'; end if;
end $$;
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, reauthentication_token, phone_change, phone_change_token)
values
${rows.map(a => `  ('00000000-0000-0000-0000-000000000000', ${q(a.id)}, 'authenticated', 'authenticated', ${q(a.email)}, ${q(a.hash)}, now(),
   '{"provider":"email","providers":["email"]}', ${q(JSON.stringify({ qa_run: run, qa_role: a.key }))}, now(), now(), '', '', '', '', '', '', '', '')`).join(',\n')};
insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
values
${rows.map(a => `  (gen_random_uuid(), ${q(a.id)}, ${q(a.id)}, 'email', ${q(JSON.stringify({ sub: a.id, email: a.email, email_verified: true }))}, null, now(), now())`).join(',\n')};
${rows.map(a => `select set_config('request.jwt.claim.sub', ${q(a.id)}, true); set local role authenticated;
insert into public.profiles (id, display_name, city) values (${q(a.id)}, ${q(a.name)}, 'Berlin');
reset role;`).join('\n')}
${rows.filter(a => a.moderator).map(a => `insert into public.moderators (user_id) values (${q(a.id)});`).join('\n')}
select count(*) as qa_accounts_created from auth.users where email like '%-${run}@qa.gismate.invalid' or email like 'hr@qa-%-${run}.example';
commit;
`;
  writeFileSync(`.local/qa-accounts-${run}.sql`, sql);
  console.log(`Wrote .local/qa-accounts-${run}.sql (hashes only) and ${secrets} (passwords, 0600).`);
} else {
  const sql = `-- Cleanup for QA run ${run}: removes ONLY that run's QA accounts and the rows they own.
-- Preferred path is the delete-account Edge Function per account (also tests deletion);
-- this is the fallback. Security audit and moderation records are retained by their own FKs.
begin;
create temporary table _qa on commit drop as
  select id from auth.users where email like '%-${run}@qa.gismate.invalid' or email like 'hr@qa-%-${run}.example';
do $$ begin
  if (select count(*) from _qa) > ${roles(run).length} then raise exception 'Unexpected number of QA accounts; aborting'; end if;
end $$;
delete from public.moderators where user_id in (select id from _qa);
delete from auth.users where id in (select id from _qa);
select (select count(*) from _qa) as qa_accounts_removed,
       (select count(*) from auth.users where email like '%-${run}@qa.gismate.invalid' or email like 'hr@qa-%-${run}.example') as remaining;
commit;
`;
  writeFileSync(`.local/qa-cleanup-${run}.sql`, sql);
  console.log(`Wrote .local/qa-cleanup-${run}.sql`);
}
