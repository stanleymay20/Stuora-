// Second, independent check of 20261219060000: not "same as before" but "never visible", for each
// kind of account, plus the new functions' privileges and hostile input. Real migrations, PGlite.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

const dir = new URL('../supabase/migrations/', import.meta.url);
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P = { member: 1, student: 2, employer: 3, moderator: 4, admin: 5, suspended: 6, blocked: 7, unconfirmed: 8, owner: 9, ghost: 10 };
let db;
const as = async (who, sql, args = []) => {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [who === null ? '' : id(P[who])]);
  await db.exec(`set role ${who === null ? 'anon' : 'authenticated'}`);
  try { return (await db.query(sql, args)).rows; } finally { await db.exec('reset role'); }
};

before(async () => {
  db = new PGlite();
  await db.exec(readFileSync(new URL('../scripts/backup/supabase-shim.sql', import.meta.url), 'utf8'));
  await db.exec('alter table auth.users add column is_anonymous boolean default false');
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'));
  await db.exec('set session_replication_role = replica');
  for (const [name, n] of Object.entries(P)) {
    await db.query('insert into auth.users(id,email,email_confirmed_at) values ($1,$2,$3)', [id(n), name === 'student' ? 's@gisma-student.com' : `${name}@example.test`, name === 'unconfirmed' ? null : new Date()]);
    if (name !== 'ghost') await db.query(`insert into public.profiles(id,display_name,city,is_discoverable,discoverable_consented_at,discovery_audience) values ($1,$2,'Berlin',true,now(),'members')`, [id(n), name]);
  }
  await db.exec(`
    insert into public.moderators(user_id) values ('${id(P.moderator)}');
    insert into private.platform_admins(user_id,role) values ('${id(P.admin)}','owner');
    insert into public.account_suspensions(user_id,reason) values ('${id(P.suspended)}','Suspended for this test.');
    insert into public.user_blocks(blocker_id,blocked_id) values ('${id(P.owner)}','${id(P.blocked)}');
    insert into public.listings(owner_id,kind,status,title,city,price_cents,review_status,audience)
    select o, k, s, format('%s/%s/%s/%s',k,s,r,a), 'Berlin', 100, r, a
      from unnest(array['${id(P.owner)}','${id(P.employer)}','${id(P.unconfirmed)}']::uuid[]) o, unnest(enum_range(null::public.listing_kind)) k,
        unnest(enum_range(null::public.listing_status)) s, unnest(enum_range(null::public.content_audience)) a, unnest(array['not_required','pending','approved','rejected']) r
     where (k in ('job','trip','event')) = (r <> 'not_required');
    insert into private.employer_requests(applicant,request_id,company,domain,state) values ('${id(P.employer)}','${id(99)}','QA','qa.example','approved');
    insert into private.employer_jobs select l.id,'${id(99)}' from public.listings l where l.kind='job' and l.owner_id='${id(P.employer)}';
    set session_replication_role = origin;`);
});
after(() => db.close());

const LIST = 'select id,owner_id,kind::text,status::text,review_status,audience::text,title from public.listings';

test('nobody but the owner ever sees a draft, reserved, closed, pending or rejected listing', async () => {
  for (const who of Object.keys(P)) {
    const rows = (await as(who, LIST)).filter(r => r.owner_id !== id(P[who]));
    assert.ok(rows.every(r => r.status === 'active' && ['not_required', 'approved'].includes(r.review_status)), who);
    assert.ok(rows.every(r => r.owner_id !== id(P.unconfirmed)), `${who} sees a listing of an unconfirmed account`);
    if (who !== 'student') assert.ok(rows.every(r => r.audience === 'members'), `${who} sees student-only listings`);
  }
  const count = async who => (await as(who, LIST)).filter(r => r.owner_id === id(P.owner)).length;
  const kinds = (await db.query('select cardinality(enum_range(null::public.listing_kind)) n')).rows[0].n;
  assert.equal(await count('student'), 2 * kinds, 'a verified student sees both audiences');
  assert.equal(await count('member'), kinds);
  // Moderators and administrators have no wider view of the table; they work through review functions.
  assert.equal(await count('moderator'), kinds); assert.equal(await count('admin'), kinds);
  // Blocks govern messaging, not listings: unchanged by the migration, recorded here so a change is noticed.
  assert.equal(await count('blocked'), kinds);
  assert.equal(await count('unconfirmed'), 0); assert.equal(await count('ghost'), 0);
});

test('the owner still sees all of their own rows, and only theirs', async () => {
  const mine = (await as('owner', LIST)).filter(r => r.owner_id === id(P.owner));
  assert.equal(mine.length, (await db.query(`select count(*)::int n from public.listings where owner_id=$1`, [id(P.owner)])).rows[0].n);
  assert.ok(mine.some(r => r.status === 'draft') && mine.some(r => r.review_status === 'rejected'));
});

test('employer vacancies are visible only while the employer window is open', async () => {
  const jobs = async who => (await as(who, `${LIST} where kind='job' and owner_id='${id(P.employer)}'`)).length;
  assert.equal(await jobs('member'), 0); assert.equal(await jobs('student'), 0);
  assert.ok(await jobs('employer') > 0, 'the employer sees their own');
  await db.exec(`insert into private.employer_window(ends_at) values (now() + interval '1 hour')`);
  assert.equal(await jobs('member'), 1); assert.equal(await jobs('student'), 2);
  await db.exec(`update private.employer_window set ends_at = now() - interval '1 second'`).catch(() => db.exec('delete from private.employer_window'));
  assert.equal(await jobs('member'), 0, 'an expired window closes by itself');
  await db.exec('delete from private.employer_window');
});

test('signed-out visitors see no listing, group or profile', async () => {
  for (const t of ['listings', 'student_groups', 'profiles']) {
    const rows = await as(null, `select id from public.${t}`).catch(e => { assert.equal(e.code, '42501', t); return []; });
    assert.equal(rows.length, 0, t);
  }
});

test('suspending, unsuspending and losing email confirmation take effect on the next query', async () => {
  const sees = async name => (await as('member', `select 1 from public.profiles where display_name='${name}'`)).length;
  assert.equal(await sees('suspended'), 0); assert.equal(await sees('owner'), 1);
  await db.exec(`insert into public.account_suspensions(user_id,reason) values ('${id(P.owner)}','Suspended for this test.')`);
  assert.equal(await sees('owner'), 0);
  await db.exec(`delete from public.account_suspensions where user_id='${id(P.owner)}'`);
  assert.equal(await sees('owner'), 1);
  const listings = async () => (await as('member', `${LIST} where owner_id='${id(P.owner)}'`)).length;
  const all = await listings(); assert.ok(all > 0);
  await db.exec(`update auth.users set email_confirmed_at=null where id='${id(P.owner)}'`);
  assert.equal(await listings(), 0);
  await db.exec(`update auth.users set email_confirmed_at=now() where id='${id(P.owner)}'`);
  assert.equal(await listings(), all);
});

test('clients cannot change what decides visibility', async () => {
  for (const sql of [`update public.listings set kind='marketplace' where true`, `update public.listings set audience='members' where true`,
    `update public.listings set review_status='approved' where true`, `update public.listings set owner_id='${id(P.member)}' where true`,
    `select * from private.employer_jobs`, `select * from private.employer_window`, `select * from auth.users`])
    for (const who of ['member', 'employer', 'owner']) await assert.rejects(as(who, sql), e => e.code === '42501', `${who}: ${sql}`);
});

test('a suspended account sees its own suspension and nobody else\'s', async () => {
  assert.equal((await as('member', 'select * from public.account_suspensions')).length, 0);
  assert.deepEqual((await as('suspended', 'select user_id from public.account_suspensions')).map(r => r.user_id), [id(P.suspended)]);
});

test('only a job can be an employer vacancy, whoever writes', async () => {
  const pick = async where => (await db.query(`select id from public.listings where ${where} limit 1`)).rows[0].id;
  const vacancy = await pick(`id in (select listing_id from private.employer_jobs)`), sofa = await pick(`kind='marketplace'`), plain = await pick(`kind='job' and owner_id='${id(P.owner)}'`);
  for (const kind of ['marketplace', 'housing', 'trip', 'event']) await assert.rejects(db.query(`update public.listings set kind='${kind}' where id=$1`, [vacancy]), e => ['23503', '23514'].includes(e.code), kind);
  await assert.rejects(db.query('insert into private.employer_jobs(listing_id,request_id) values ($1,$2)', [sofa, id(99)]), e => e.code === '23503');
  await assert.rejects(db.query(`insert into private.employer_jobs values ($1,$2,'marketplace')`, [sofa, id(99)]), e => ['23503', '23514'].includes(e.code));
  await assert.rejects(db.query(`update private.employer_jobs set listing_kind='marketplace' where listing_id=$1`, [vacancy]), e => ['23503', '23514'].includes(e.code));
  await db.query('insert into private.employer_jobs values ($1,$2)', [plain, id(99)]); // how the submit function writes
  await db.query('delete from private.employer_jobs where listing_id=$1', [plain]);
});

test('filters, paging and hostile input cannot reach hidden rows', async () => {
  const visible = new Set((await as('member', LIST)).map(r => r.id));
  const order = ' order by created_at desc, id';
  const paged = []; for (let page = 0; ; page++) { const rows = await as('member', `${LIST}${order} limit 3 offset ${page * 3}`); if (!rows.length) break; paged.push(...rows.map(r => r.id)); }
  assert.equal(paged.length, new Set(paged).size, 'no row twice'); assert.deepEqual(new Set(paged), visible, 'paging finds exactly the visible rows');
  for (const term of ['%', '%draft%', '%pending%', '_', '\\', `%' or true --`, `'; drop table public.listings; --`, '%' + 'a'.repeat(5000) + '%', '%\u202Edraft%'])
    for (const r of await as('member', `${LIST} where title ilike $1`, [term]).catch(e => { assert.equal(e.code, '22025', term); return []; })) assert.ok(visible.has(r.id), term);
  // A predicate that throws on a hidden row's value would reveal it if it ran before the policy.
  await db.exec(`create function public.tattle(t text) returns boolean language plpgsql immutable cost 0.0001 as $$ begin if t like '%draft%' or t like '%pending%' then raise exception 'LEAK %', t; end if; return true; end $$; grant execute on function public.tattle(text) to authenticated`);
  await as('member', `select id from public.listings where public.tattle(title)`);
  await db.exec('drop function public.tattle(text)');
  for (const claim of ['not-a-uuid', `${id(P.owner)}' or '1'='1`]) {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [claim]);
    await db.exec('set role authenticated');
    try { await assert.rejects(db.query(LIST), e => e.code === '22P02'); } finally { await db.exec('reset role'); }
  }
});

test('the new functions: pinned search_path, owner-run, least privilege, and immune to look-alike objects', async () => {
  const fns = (await db.query(`select p.proname, p.prosecdef, p.provolatile, p.proconfig::text cfg, p.pronargs, has_function_privilege('anon',p.oid,'execute') anon, has_function_privilege('authenticated',p.oid,'execute') auth, has_function_privilege('service_role',p.oid,'execute') svc,
     exists(select 1 from aclexplode(p.proacl) a where a.grantee=0) pub from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and proname in ('current_user_audiences','suspended_user_ids','unconfirmed_listing_owner_ids') order by 1`)).rows;
  assert.equal(fns.length, 3);
  for (const f of fns) assert.deepEqual([f.prosecdef, f.provolatile, f.cfg, f.pronargs, f.anon, f.auth, f.svc, f.pub], [true, 's', '{"search_path=\\"\\""}', 0, false, true, false, false], f.proname);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [id(P.member)]);
  await db.exec('set role authenticated');
  try {
    const before = (await db.query(LIST)).rows.length;
    await db.exec(`create temp table account_suspensions(user_id uuid); create temp table listings(owner_id uuid); set search_path = pg_temp, public`);
    assert.equal((await db.query(LIST)).rows.length, before);
  } finally { await db.exec('reset search_path; reset role'); }
});
