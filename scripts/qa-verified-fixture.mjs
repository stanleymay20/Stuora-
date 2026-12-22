// R-12 live test: a time-limited, synthetic verified-student fixture for ONE existing QA account.
//
// Not run anywhere without the owner's explicit authorization for that run. It changes no code and
// no verification rule: it writes the same rows an administrator plus a confirmed university
// address would produce, for a domain under the reserved .invalid top-level domain, so no real
// mailbox, university or student is involved. The affiliation expires by itself after `hours`
// (1-4) and the removal SQL deletes every row the fixture created.
//
//   node scripts/qa-verified-fixture.mjs create <run> [role] [hours] -> .local/qa-verified-<run>.sql
//   node scripts/qa-verified-fixture.mjs remove <run>                -> .local/qa-verified-remove-<run>.sql
//   node scripts/qa-verified-fixture.mjs residue <run>               -> .local/qa-verified-residue-<run>.sql (read-only)
//
// Both read the run manifest .local/qa-accounts-<run>.json (only the UUIDs, never the passwords).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertRun, secureDir, validateManifest, writeSecretFile } from './qa-accounts.mjs';

const q = s => `'${String(s).replace(/'/g, "''")}'`;
// Only ordinary members may become the verified fixture; never the moderator or an employer.
export const FIXTURE_ROLES = ['member_a', 'member_b', 'member_c'];
// Same independently checked system identity as the staging backup entry point.
// There is deliberately no command-line or environment override.
export const STAGING_SYSTEM_IDENTIFIER = '7692131729119822239';
const assertStaging = () => `  if (select system_identifier::text from pg_catalog.pg_control_system()) is distinct from '${STAGING_SYSTEM_IDENTIFIER}' then
    raise exception 'Fixture refused: this is not stuora-staging';
  end if;`;
function fixtureId(run, kind) {
  // Stable, distinct UUIDs scoped to the run and resource. Cleanup never deletes
  // a pre-existing institution with a coincidentally identical display name.
  const hash = createHash('sha256').update('gismate-r12-fixture:' + kind + ':' + run).digest('hex').slice(0, 32);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20)}`;
}

export function fixtureNames(run) {
  assertRun(run);
  return {
    institution: `QA synthetic university ${run} (test only)`,
    institutionId: fixtureId(run, 'institution'),
    affiliationId: fixtureId(run, 'affiliation'),
    domain: `qa-verified-${run}.invalid`,
    email: `qa-verified-${run}@qa-verified-${run}.invalid`,
  };
}

export function buildVerifiedFixtureSql(manifest, role = 'member_b', hours = 3) {
  const m = validateManifest(manifest);
  if (!FIXTURE_ROLES.includes(role)) throw new Error(`Role must be one of ${FIXTURE_ROLES.join(', ')}.`);
  if (!Number.isInteger(hours) || hours < 1 || hours > 4) throw new Error('Hours must be a whole number from 1 to 4.');
  const account = m.accounts.find(a => a.key === role);
  if (!account) throw new Error(`The manifest has no ${role} account.`);
  const { institution, institutionId, affiliationId, domain, email } = fixtureNames(m.run);
  return `-- R-12 synthetic verified-student fixture, run ${m.run}: ${role} for ${hours} hour(s). Owner-authorized runs only.
begin;
set local lock_timeout = '3s';
do $$
declare v_user uuid := ${q(account.id)}; v_inst uuid := ${q(institutionId)}; v_count int;
begin
${assertStaging()}
  -- Exact original QA identity, not merely mutable user metadata.
  perform 1 from auth.users u where u.id = v_user and u.email = ${q(account.email)}
    and u.email_confirmed_at is not null
    and u.raw_user_meta_data->>'qa_run' = ${q(m.run)} and u.raw_user_meta_data->>'qa_role' = ${q(role)}
    for update;
  if not found or not exists (
    select 1 from auth.identities i where i.user_id = v_user and i.provider = 'email'
      and i.provider_id = v_user::text and i.identity_data->>'email' = ${q(account.email)}) then
    raise exception 'Fixture refused: % is not this run''s QA %', v_user, ${q(role)};
  end if;
  if exists (select 1 from private.platform_admins where user_id = v_user) or exists (select 1 from public.moderators where user_id = v_user) then
    raise exception 'Fixture refused: the account has staff rights';
  end if;
  if exists (select 1 from private.employer_requests where applicant = v_user) or private.is_suspended(v_user) then
    raise exception 'Fixture refused: the account is suspended or has an employer request';
  end if;
  if private.is_verified_student(v_user) then raise exception 'Fixture refused: the account is already a verified student'; end if;
  if exists (select 1 from public.institution_email_domains where domain = ${q(domain)})
     or exists (select 1 from public.institutions where name = ${q(institution)} or id = v_inst)
     or exists (select 1 from public.student_affiliations where id = ${q(affiliationId)} or domain = ${q(domain)}) then
    raise exception 'Fixture refused: a fixture for this run already exists';
  end if;
  insert into public.institutions (id, name, country_code) values (v_inst, ${q(institution)}, null);
  insert into public.institution_email_domains (domain, institution_id, policy, include_subdomains, active)
    values (${q(domain)}, v_inst, 'students', false, true);
  insert into public.student_affiliations (id, user_id, institution_id, email, domain, grants_student, expires_at)
    values (${q(affiliationId)}, v_user, v_inst, ${q(email)}, ${q(domain)}, true, now() + interval '${hours} hours');
  if not private.is_verified_student(v_user) then raise exception 'Fixture failed: the account is not verified'; end if;
  select count(*) into v_count from public.student_affiliations a where a.domain = ${q(domain)} or a.institution_id = v_inst;
  if v_count <> 1 then raise exception 'Fixture failed: % affiliations on the synthetic domain', v_count; end if;
end $$;
commit;
`;
}

export function buildVerifiedFixtureRemovalSql(manifest) {
  const m = validateManifest(manifest);
  const { institution, institutionId, affiliationId, domain, email } = fixtureNames(m.run);
  const memberIds = m.accounts.filter(a => FIXTURE_ROLES.includes(a.key)).map(a => q(a.id)).join(', ');
  return `-- Removes every row of the R-12 fixture of run ${m.run}; safe to run twice and after the accounts are deleted.
begin;
set local lock_timeout = '3s';
do $$
declare v_inst uuid := ${q(institutionId)}; v_left int;
begin
${assertStaging()}
  -- Take the institution lock first so FK inserts cannot race these checks.
  perform 1 from public.institutions where id = v_inst for update;
  if exists (select 1 from public.institutions where (id = v_inst or name = ${q(institution)})
          and not (id = v_inst and name = ${q(institution)}))
    or exists (select 1 from public.institution_email_domains where (domain = ${q(domain)} or institution_id = v_inst)
          and not (domain = ${q(domain)} and institution_id = v_inst))
    or exists (select 1 from public.student_affiliations where (id = ${q(affiliationId)} or domain = ${q(domain)} or institution_id = v_inst)
          and not (id = ${q(affiliationId)} and institution_id = v_inst and domain = ${q(domain)}
                   and lower(email) = ${q(email)} and user_id in (${memberIds})))
    or exists (select 1 from private.institution_email_challenges where institution_id = v_inst) then
    raise exception 'Fixture removal refused: conflicting or non-fixture rows; nothing deleted';
  end if;
  -- Exact deterministic keys, not a broad name or domain deletion. Affiliation may
  -- already be gone after account deletion. Any unexpected dependent row aborts.
  delete from public.student_affiliations where id = ${q(affiliationId)} and institution_id = v_inst;
  delete from public.institution_email_domains where domain = ${q(domain)} and institution_id = v_inst;
  delete from public.institutions where id = v_inst and name = ${q(institution)};
  select (select count(*) from public.student_affiliations where domain = ${q(domain)})
       + (select count(*) from public.institution_email_domains where domain = ${q(domain)})
       + (select count(*) from public.institutions where name = ${q(institution)}) into v_left;
  if v_left <> 0 then raise exception 'Fixture removal incomplete: % rows left', v_left; end if;
end $$;
commit;
`;
}

/** Read-only: rows the fixture of this run left behind (all three must be 0 after removal). */
export function buildVerifiedFixtureResidueSql(manifest) {
  const m = validateManifest(manifest);
  const { institution, institutionId, affiliationId, domain, email } = fixtureNames(m.run);
  return `select (select count(*) from public.student_affiliations where id = ${q(affiliationId)} or institution_id = ${q(institutionId)} or domain = ${q(domain)} or lower(email) = ${q(email)})::int as affiliations,
       (select count(*) from public.institution_email_domains where domain = ${q(domain)} or institution_id = ${q(institutionId)})::int as domains,
       (select count(*) from public.institutions where name = ${q(institution)} or id = ${q(institutionId)})::int as institutions;
`;
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? '')).href) {
  const [command, run, role, hours] = process.argv.slice(2);
  assertRun(run);
  const dir = secureDir(resolve('.local'));
  const manifest = JSON.parse(readFileSync(resolve(dir, `qa-accounts-${run}.json`), 'utf8'));
  if (validateManifest(manifest).run !== run) throw new Error('QA fixture manifest run does not match the requested run.');
  if (command === 'create') {
    const file = resolve(dir, `qa-verified-${run}.sql`);
    writeSecretFile(file, buildVerifiedFixtureSql(manifest, role ?? 'member_b', hours ? Number(hours) : 3));
    console.log(`Wrote ${file}. Apply only with the owner's explicit authorization for run ${run}.`);
  } else if (command === 'remove') {
    const file = resolve(dir, `qa-verified-remove-${run}.sql`);
    writeSecretFile(file, buildVerifiedFixtureRemovalSql(manifest));
    console.log(`Wrote ${file}.`);
  } else if (command === 'residue') {
    const file = resolve(dir, `qa-verified-residue-${run}.sql`);
    writeSecretFile(file, buildVerifiedFixtureResidueSql(manifest));
    console.log(`Wrote ${file}.`);
  } else {
    console.error('Usage: create <run> [role] [hours] | remove <run> | residue <run>');
    process.exit(2);
  }
}
