// 20261219060000 rewrote the read rules for speed. This proves they still answer exactly what
// the original per-row rules answer, for every kind of reader and row, against the REAL migrations.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const MIG = '20261219060000_fast_visibility_rules';
const R18 = '20261222160000_catalogue_owner_set';
const dir = new URL('../supabase/migrations/', import.meta.url);
const shim = readFileSync(new URL('../scripts/backup/supabase-shim.sql', import.meta.url), 'utf8');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PEOPLE = { verified: 1, member: 2, unconfirmed: 3, blankEmail: 4, anonymous: 5, suspended: 6, noProfile: 7, other: 8,
  moderator: 9, admin: 10, blocked: 11, blocker: 12, employer: 13, missingAuth: 14, noEmail: 15, suspendedStudent: 16 };
// The rules as they stood before, evaluated outside row security with the reader's identity.
const OLD = {
  'public.listings': `(owner_id = auth.uid() or not private.employer_listing_hidden(id)) and (owner_id = auth.uid()
     or (private.current_user_can_see(audience) and status = 'active' and review_status in ('not_required','approved') and private.is_eligible_listing_owner(owner_id)))`,
  'public.student_groups': `owner_id = auth.uid() or private.current_user_can_see(audience)`,
  'public.profiles': `(id = auth.uid() or private.current_user_can_see(discovery_audience))
     and (id = auth.uid() or (is_discoverable and discoverable_consented_at is not null and not private.is_suspended(id)))`,
};

async function world(anonymousColumn) {
  const db = new PGlite();
  await db.exec(shim);
  if (anonymousColumn) await db.exec('alter table auth.users add column is_anonymous boolean default false');
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'));
  await db.exec('set session_replication_role = replica');
  for (const [name, n] of Object.entries(PEOPLE)) {
    const email = name === 'blankEmail' ? ' ' : name === 'noEmail' ? null : name === 'verified' ? 'a@gisma-student.com' : `${name}@example.test`;
    await db.query('insert into auth.users(id,email,email_confirmed_at) values ($1,$2,$3)', [id(n), email, name === 'unconfirmed' ? null : new Date()]);
    if (name !== 'noProfile') await db.query(`insert into public.profiles(id,display_name,city,is_discoverable,discoverable_consented_at,discovery_audience)
      values ($1,$2,'Berlin',$3,$4,$5)`, [id(n), name, name !== 'other', name === 'member' ? null : new Date(), n % 2 ? 'members' : 'verified_students']);
  }
  // Impossible through the foreign keys, possible after a broken restore: the row is gone, the rest stays.
  await db.exec(`delete from auth.users where id = '${id(PEOPLE.missingAuth)}';
    insert into public.moderators(user_id) values ('${id(PEOPLE.moderator)}');
    insert into private.platform_admins(user_id,role) values ('${id(PEOPLE.admin)}','owner');
    insert into public.user_blocks(blocker_id,blocked_id) values ('${id(PEOPLE.blocker)}','${id(PEOPLE.blocked)}');
    insert into public.account_suspensions(user_id,reason) values ('${id(PEOPLE.suspendedStudent)}','Suspended for this test.')`);
  await db.query("update auth.users set email='b@gisma-student.com' where id=$1", [id(PEOPLE.suspendedStudent)]);
  if (anonymousColumn) await db.exec(`update auth.users set is_anonymous = true where id = '${id(PEOPLE.anonymous)}'`);
  await db.exec(`insert into public.account_suspensions(user_id,reason) values ('${id(PEOPLE.suspended)}','Suspended for this test.')`);
  await db.exec(`
    insert into public.listings(owner_id,kind,status,title,city,price_cents,review_status,audience)
    select p.id, k, s, 'Row', 'Berlin', 100, r, a from (select id from public.profiles union select '${id(PEOPLE.noProfile)}'::uuid) p, unnest(enum_range(null::public.listing_kind)) k,
      unnest(enum_range(null::public.listing_status)) s, unnest(enum_range(null::public.content_audience)) a,
      unnest(array['not_required','pending','approved','rejected']) r
     where (k in ('job','trip','event')) = (r <> 'not_required');
    insert into public.student_groups(owner_id,name,city,topic,audience) select p.id,'Group','Berlin','Study',a from public.profiles p, unnest(enum_range(null::public.content_audience)) a;
    insert into private.employer_requests(applicant,request_id,company,domain,state) values ('${id(8)}','${id(99)}','QA','qa.example','approved');
    insert into private.employer_jobs select l.id,'${id(99)}' from public.listings l where l.kind='job' and l.owner_id in ('${id(8)}','${id(2)}','${id(PEOPLE.employer)}');
    set session_replication_role = origin;`);
  return db;
}

async function compare(db, label) {
  let some = 0, hidden = 0;
  for (const [reader, n] of Object.entries(PEOPLE)) {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [id(n)]);
    for (const [table, rule] of Object.entries(OLD)) {
      const expected = (await db.query(`select id from ${table} where ${rule} order by id`)).rows.map(r => r.id);
      await db.exec('set role authenticated');
      const actual = (await db.query(`select id from ${table} order by id`)).rows.map(r => r.id);
      await db.exec('reset role');
      assert.deepEqual(actual, expected, `${label}: ${reader} reading ${table}`);
      some += actual.length; hidden += (await db.query(`select count(*)::int n from ${table}`)).rows[0].n - actual.length;
    }
  }
  assert.ok(some > 100 && hidden > 100, `${label}: the comparison covers visible (${some}) and hidden (${hidden}) rows`);
}

for (const anonymousColumn of [true, false]) test(`visibility is unchanged (auth.users ${anonymousColumn ? 'with' : 'without'} is_anonymous)`, async t => {
  const db = await world(anonymousColumn); t.after(() => db.close());
  // Positive control: the readers really differ, so equal results mean something.
  const audiences = async n => { await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [id(n)]); return (await db.query('select private.current_user_audiences()::text a')).rows[0].a; };
  assert.deepEqual([await audiences(PEOPLE.verified), await audiences(PEOPLE.member), await audiences(PEOPLE.unconfirmed)], ['{members,verified_students}', '{members}', '{}']);
  // Owners the original rule rejects must include the broken accounts, or the test proves nothing.
  const rejected = (await db.query(`select distinct owner_id from public.listings where status='active' and not private.is_eligible_listing_owner(owner_id)`)).rows.map(r => r.owner_id);
  for (const name of ['unconfirmed', 'blankEmail', 'noEmail', 'noProfile', 'missingAuth', ...(anonymousColumn ? ['anonymous'] : [])]) assert.ok(rejected.includes(id(PEOPLE[name])), name);
  assert.deepEqual((await db.query(`select private.unconfirmed_listing_owner_ids() o order by 1`)).rows.map(r => r.o), rejected.sort());
  // R-18 (20261222160000): the allow-list is exactly the profiles the original per-row rule accepts.
  const accepted = (await db.query(`select id from public.profiles where private.is_eligible_listing_owner(id) order by 1`)).rows.map(r => r.id);
  assert.deepEqual((await db.query(`select private.confirmed_member_ids() o order by 1`)).rows.map(r => r.o), accepted);
  assert.ok((await db.query(`select qual from pg_policies where policyname = 'listings_read_member_catalogue_or_owned'`)).rows[0].qual.includes('confirmed_member_ids'), 'R-18 rule active');
  // kind_key is exactly kind as text, for every kind the enum has.
  const kinds = (await db.query(`select (select count(*)::int from unnest(enum_range(null::public.listing_kind))) n,
    count(distinct kind)::int seen, count(*) filter (where kind_key is distinct from kind::text)::int wrong from public.listings`)).rows[0];
  assert.deepEqual([kinds.seen, kinds.wrong], [kinds.n, 0], 'kind_key covers every listing kind');
  await compare(db, 'employer window closed');
  await db.exec(`insert into private.employer_window(ends_at) values (now() + interval '1 hour')`);
  await compare(db, 'employer window open');
  await db.exec('delete from private.employer_window');
  // R-18 rollback and reinstall, then the 20261219060000 cycle below.
  await db.exec(readFileSync(new URL(`../supabase/rollback/${R18}.down.sql`, import.meta.url), 'utf8'));
  await compare(db, 'after R-18 rollback');
  await db.exec(readFileSync(new URL(`${R18}.sql`, dir), 'utf8'));
  await compare(db, 'after R-18 reinstall');
  await db.exec(readFileSync(new URL(`../supabase/rollback/${R18}.down.sql`, import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL(`../supabase/rollback/${MIG}.down.sql`, import.meta.url), 'utf8'));
  await compare(db, 'after rollback');
  await db.exec(readFileSync(new URL(`${MIG}.sql`, dir), 'utf8'));
  await compare(db, 'after reinstall');
});

test('signed-out visitors cannot call the new functions', async t => {
  const db = await world(true); t.after(() => db.close());
  for (const fn of ['current_user_audiences', 'suspended_user_ids', 'unconfirmed_listing_owner_ids', 'confirmed_member_ids']) {
    await db.exec('set role anon');
    await assert.rejects(db.query(`select private.${fn}()`), e => e.code === '42501');
    await db.exec('reset role');
  }
});
