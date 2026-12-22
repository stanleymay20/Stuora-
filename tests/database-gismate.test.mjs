// Gismate open registration: confirmed members, verified students, audience
// consent and multi-university verification. Runs the REAL migration files in
// PGlite; service_role has BYPASSRLS as in hosted Supabase. No hosted database
// is contacted. Legacy content is created under the GISMA-only migrations and
// the open-registration migrations are applied afterwards, as on staging.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
// S1/S2: legacy GISMA students. P: personal-email member. Q: second member.
// U: unconfirmed. X: member who verifies elsewhere. M: staff moderator. ADM: platform admin.
const S1 = id(1), S2 = id(2), P = id(3), Q = id(4), U = id(5), X = id(6), Y = id(7), M = id(9), ADM = id(10);
const dir = new URL('../supabase/migrations/', import.meta.url);
const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
const OPEN = '20261209100000';

async function harness() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls; create role supabase_auth_admin;
    create schema auth;
    create table auth.users (id uuid primary key, email character varying(255), email_confirmed_at timestamptz default now(), is_anonymous boolean default false);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text not null, public boolean not null default false,
      file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text not null,
      name text not null, unique (bucket_id, name));
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as $$
      select case when array_length(string_to_array(name, '/'), 1) > 1
        then (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
        else array[]::text[] end $$;
    create function storage.filename(name text) returns text language sql immutable as $$
      select (string_to_array(name, '/'))[array_length(string_to_array(name, '/'), 1)] $$;
    grant usage on schema public, auth, storage to anon, authenticated;
    grant usage on schema public to service_role;
    grant execute on function auth.uid() to anon, authenticated;
    grant execute on function storage.foldername(text), storage.filename(text) to anon, authenticated;
    grant select, insert, update, delete on storage.objects to authenticated;
  `);
  const apply = async list => { for (const f of list) await db.exec(readFileSync(new URL(f, dir), 'utf8')); };
  await apply(files.filter(f => f < OPEN));
  return { db, open: () => apply(files.filter(f => f >= OPEN)) };
}

function actors(db) {
  async function as(user, sql, role) {
    const r = role ?? (user ? 'authenticated' : 'anon');
    await db.exec(`set role ${r}; select set_config('request.jwt.claim.sub', '${user ?? ''}', false);`);
    try { return await db.query(sql); } finally { await db.exec('reset role'); }
  }
  const svc = sql => as(null, sql, 'service_role');
  const deny = (user, sql, code = '42501') =>
    assert.rejects(as(user, sql), e => e.code === code, `expected ${code}: ${sql.slice(0, 90)}`);
  const rows = async (user, sql) => (await as(user, sql)).rows;
  const sees = async (user, sql) => (await as(user, sql)).rows.length > 0;
  const listing = async (user, kind = 'housing', title = 'Room') =>
    (await as(user, `select public.save_student_listing(null,'${kind}','${title}','', 'Köln', 50000,'room',false,false,'good') id`)).rows[0].id;
  const group = async (user, name) =>
    (await as(user, `select public.create_student_group('${name}','', 'Köln','Study') id`)).rows[0].id;
  return { as, svc, deny, rows, sees, listing, group };
}

// The Edge Function's half: a random 8-digit code and its salted hash.
function challenge(code = String(randomBytes(4).readUInt32BE() % 100_000_000).padStart(8, '0')) {
  const salt = randomBytes(16).toString('hex');
  return { code, salt, hash: createHash('sha256').update(`${salt}:${code}`).digest('hex') };
}
async function begin(svc, user, email, c = challenge()) {
  const r = (await svc(`select public.begin_institution_email_challenge('${user}', '${email}', '${c.salt}', '${c.hash}') r`)).rows[0].r;
  return { ...r, code: c.code };
}

// Legacy (GISMA-only) world, then open registration.
async function world() {
  const { db, open } = await harness();
  const a = actors(db);
  await db.exec(`
    insert into auth.users (id, email) values ('${S1}','s1@gisma-student.com'),('${S2}','s2@gisma-student.com'),('${M}','mod@example.test');
    insert into public.profiles (id, display_name, city) values ('${S1}','Sam','Köln'),('${S2}','Sue','Köln'),('${M}','Mod','Köln');
    insert into public.moderators (user_id) values ('${M}');`);
  await a.as(S1, `select public.set_profile_discovery(true)`);
  const legacyRoom = await a.listing(S1, 'housing', 'Legacy student room');
  const legacyGroup = await a.group(S1, 'Legacy study circle');
  await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
  await open();
  await db.exec(`
    insert into auth.users (id, email, email_confirmed_at) values
      ('${P}','pat@gmail.com',now()),('${Q}','quinn@outlook.example',now()),('${U}','unconfirmed@gmail.com',null),
      ('${X}','xan@gmail.com',now()),('${Y}','yara@gmail.com',now()),('${ADM}','admin@example.test',now());
    insert into private.platform_admins (user_id) values ('${ADM}');`);
  for (const [u, n] of [[P, 'Pat'], [Q, 'Quinn'], [X, 'Xan'], [Y, 'Yara'], [ADM, 'Admin']])
    await a.as(u, `insert into public.profiles (id, display_name, city) values ('${u}','${n}','Köln')`);
  return { db, ...a, legacyRoom, legacyGroup };
}

test('Signup hook accepts any well-formed address, refuses malformed ones, and is Auth-only', async () => {
  const { db } = await harness();
  const { open } = { open: async () => { for (const f of files.filter(f => f >= OPEN)) await db.exec(readFileSync(new URL(f, dir), 'utf8')); } };
  await open();
  const verdict = async email => (await db.query(`select public.hook_require_gisma_signup($1::jsonb) r`,
    [JSON.stringify({ user: { email } })])).rows[0].r;
  for (const ok of ['pat@gmail.com', ' Name.Surname@GISMA-Student.com ', 'a.b+c@sub.uni-x.ac.uk', 'x@mail.example'])
    assert.deepEqual(await verdict(ok), {}, ok);
  for (const bad of ['', null, 'no-at-sign', 'a@b', 'a@b..com', 'a@-b.com', 'a b@c.com', 'a@b.com x'])
    assert.equal((await verdict(bad)).error?.http_code, 403, String(bad));
  const can = async role => (await db.query(`select has_function_privilege('${role}','public.hook_require_gisma_signup(jsonb)','execute') ok`)).rows[0].ok;
  assert.equal(await can('supabase_auth_admin'), true);
  for (const role of ['anon', 'authenticated']) assert.equal(await can(role), false, role);
  await db.close();
});

test('Members: profiles, server-owned status, directory consent scoped to its audience', async () => {
  const { db, as, deny, rows, sees } = await world();
  // Unconfirmed and anonymous accounts cannot create a profile; nobody can create one for another account.
  await deny(U, `insert into public.profiles (id, display_name, city) values ('${U}','U','Köln')`);
  await db.exec(`insert into auth.users (id, email, is_anonymous) values ('${id(30)}', 'anon@example.test', true)`);
  await deny(id(30), `insert into public.profiles (id, display_name, city) values ('${id(30)}','Anon','Köln')`);
  await deny(Q, `insert into public.profiles (id, display_name, city) values ('${U}','Impersonated','Köln')`);
  // A member is an individual account, unverified; clients cannot change either field.
  assert.deepEqual((await rows(P, `select account_kind, student_status from public.profiles where id='${P}'`))[0],
    { account_kind: 'student', student_status: 'unverified' });
  await deny(P, `update public.profiles set student_status='verified' where id='${P}'`);
  await deny(P, `update public.profiles set account_kind='partner' where id='${P}'`);
  await deny(P, `update public.profiles set discovery_audience='members' where id='${P}'`);
  // Legacy GISMA students are recorded as verified by the migration.
  assert.equal((await rows(S1, `select student_status from public.profiles where id='${S1}'`))[0].student_status, 'verified');

  // Directory: a member may opt in; the consent is for all members.
  await as(P, `select public.set_profile_discovery(true)`);
  assert.equal((await rows(P, `select discovery_audience from public.profiles where id='${P}'`))[0].discovery_audience, 'members');
  assert.ok(await sees(Q, `select id from public.profiles where id='${P}'`), 'members see members who opted in');
  assert.ok(await sees(S2, `select id from public.profiles where id='${P}'`), 'students see them too');
  // S1 consented under the GISMA-only release: still visible to students, not to members.
  assert.ok(await sees(S2, `select id from public.profiles where id='${S1}'`));
  assert.equal(await sees(P, `select id from public.profiles where id='${S1}'`), false, 'legacy student-only consent is respected');
  // Re-consenting today widens it; a verified student may narrow it again, a member may not.
  await as(S1, `select public.set_profile_discovery(true)`);
  assert.ok(await sees(P, `select id from public.profiles where id='${S1}'`));
  await as(S1, `select public.set_profile_discovery_audience('verified_students')`);
  assert.equal(await sees(P, `select id from public.profiles where id='${S1}'`), false);
  await deny(P, `select public.set_profile_discovery_audience('verified_students')`);
  // Signed-out visitors have no access to profiles at all.
  await assert.rejects(as(null, `select id from public.profiles`), /permission denied/);
  await db.close();
});

test('Members use Housing, Marketplace, messaging, groups and events; legacy student content keeps its audience', async () => {
  const { db, as, svc, deny, rows, sees, listing, group, legacyRoom, legacyGroup } = await world();
  // New listings by a member are visible to members and students; never to signed-out visitors.
  const desk = await listing(P, 'marketplace', 'Desk');
  assert.equal((await rows(P, `select audience from public.listings where id='${desk}'`))[0].audience, 'members');
  assert.ok(await sees(Q, `select id from public.listings where id='${desk}'`));
  assert.ok(await sees(S1, `select id from public.listings where id='${desk}'`));
  assert.equal(await sees(null, `select id from public.listings where id='${desk}'`), false);
  assert.ok(await sees(Q, `select listing_id from public.marketplace_details where listing_id='${desk}'`));

  // Messaging between members works and stays participant-only.
  const conv = (await as(Q, `select public.start_listing_conversation('${desk}') id`)).rows[0].id;
  await as(Q, `insert into public.messages(conversation_id,sender_id,body) values ('${conv}','${Q}','Still available?')`);
  await as(P, `insert into public.messages(conversation_id,sender_id,body) values ('${conv}','${P}','Yes')`);
  assert.equal((await rows(P, `select id from public.messages where conversation_id='${conv}'`)).length, 2);
  assert.equal((await rows(X, `select id from public.messages where conversation_id='${conv}'`)).length, 0, 'outsiders read nothing');
  // A student may contact a member's listing.
  assert.ok((await as(S2, `select public.start_listing_conversation('${desk}') id`)).rows[0].id);

  // Legacy content: students only, through every path, including SECURITY DEFINER RPCs and known ids.
  assert.equal(await sees(P, `select id from public.listings where id='${legacyRoom}'`), false);
  assert.ok(await sees(S2, `select id from public.listings where id='${legacyRoom}'`));
  await deny(P, `select public.start_listing_conversation('${legacyRoom}')`);
  await deny(P, `insert into public.saved_listings(user_id, listing_id) values ('${P}','${legacyRoom}')`);
  assert.equal(await sees(P, `select id from public.student_groups where id='${legacyGroup}'`), false);
  await deny(P, `insert into public.student_group_members(group_id,user_id) values ('${legacyGroup}','${P}')`);
  assert.ok(await sees(S2, `select id from public.student_groups where id='${legacyGroup}'`));
  // The author widens their own listing and group; members can then use them.
  await as(S1, `select public.set_listing_audience('${legacyRoom}','members')`);
  await as(S1, `select public.set_student_group_audience('${legacyGroup}','members')`);
  assert.ok(await sees(P, `select id from public.listings where id='${legacyRoom}'`));
  assert.ok((await as(P, `select public.start_listing_conversation('${legacyRoom}') id`)).rows[0].id);
  await as(P, `insert into public.student_group_members(group_id,user_id) values ('${legacyGroup}','${P}')`);
  // Only the owner sets the audience; a member cannot restrict to verified students.
  await deny(Q, `select public.set_listing_audience('${legacyRoom}','verified_students')`);
  await deny(P, `select public.set_listing_audience('${desk}','verified_students')`);
  await deny(P, `insert into public.listings(owner_id,kind,status,title,city,price_cents,audience)
    values ('${P}','marketplace','draft','Sneaky','Köln',100,'verified_students')`);

  // Groups: members create, join and talk.
  const g = await group(P, 'Berlin climbers');
  await as(Q, `insert into public.student_group_members(group_id,user_id) values ('${g}','${Q}')`);
  await as(Q, `select public.send_student_group_message('${g}','Hi all')`);
  assert.equal((await rows(P, `select id from public.student_group_messages where group_id='${g}'`)).length, 1);
  assert.equal((await rows(X, `select id from public.student_group_messages where group_id='${g}'`)).length, 0);
  assert.equal((await as(Q, `select public.can_read_student_group_files('${g}') ok`)).rows[0].ok, true);
  // A student-only group created by a student stays closed to members.
  const sg = await group(S2, 'GISMA thesis circle');
  await as(S2, `select public.set_student_group_audience('${sg}','verified_students')`);
  assert.equal(await sees(Q, `select id from public.student_groups where id='${sg}'`), false);
  await deny(Q, `insert into public.student_group_members(group_id,user_id) values ('${sg}','${Q}')`);

  // Events: members publish (moderator review first) and RSVP.
  const ev = (await as(P, `select public.publish_student_activity('event','Board games night','Köln','Bring a game',
    '{"venue_name":"Café","starts_at":"2099-01-01T18:00Z","capacity":10}') id`)).rows[0].id;
  await deny(Q, `select public.student_activity_response('${ev}','join')`);
  await as(M, `select public.review_student_activity('${ev}','approve','Public venue and details checked.')`);
  await as(Q, `select public.student_activity_response('${ev}','join')`);
  assert.equal((await rows(P, `select user_id from public.event_participants where event_listing_id='${ev}'`)).length >= 1, true);

  // Jobs and Trips are open to members (after moderator review), like events.
  const memberJob = (await as(P, `select public.publish_student_activity('job','Tutor','Köln','x','{"company_name":"Muster GmbH","compensation_text":"EUR 15/hour","workplace_mode":"hybrid"}') id`)).rows[0].id;
  const memberTrip = (await as(P, `select public.publish_student_activity('trip','Potsdam day','Köln','x','{"destination":"Potsdam","starts_at":"2099-01-01T12:00Z","capacity":4}') id`)).rows[0].id;
  await deny(Q, `select public.student_activity_response('${memberTrip}','join')`, '42501');
  await as(M, `select public.review_student_activity('${memberJob}','approve','Employer and pay checked.')`);
  await as(M, `select public.review_student_activity('${memberTrip}','approve','Organiser and plan checked.')`);
  await as(Q, `select public.student_activity_response('${memberTrip}','join')`);
  const notices = (await rows(P, `select message from public.moderation_notices where kind='activity_review' order by created_at`)).map(r => r.message);
  assert.ok(notices.some(m => /^Your GISMATE job "Tutor" was approved and is now visible to GISMATE members\.$/.test(m)), notices.join(' | '));
  assert.ok(notices.every(m => !/Stuora/.test(m)));
  await as(Q, `select public.student_activity_response('${memberJob}','apply','I would like to tutor.')`);
  assert.equal((await rows(P, `select id from public.job_applications where job_listing_id='${memberJob}'`)).length, 1, 'the author sees applications');
  assert.equal((await rows(X, `select id from public.job_applications where job_listing_id='${memberJob}'`)).length, 0, 'others do not');
  // A student-exclusive opportunity: a verified student limits a job to verified students.
  const job = (await as(S1, `select public.publish_student_activity('job','Werkstudent (students only)','Köln','x','{"company_name":"Muster GmbH","compensation_text":"EUR 15/hour","workplace_mode":"hybrid"}') id`)).rows[0].id;
  await as(S1, `select public.set_listing_audience('${job}','verified_students')`);
  await as(M, `select public.review_student_activity('${job}','approve','Employer and pay checked.')`);
  assert.ok((await rows(S1, `select message from public.moderation_notices where kind='activity_review'`)).some(r => /visible to verified students\.$/.test(r.message)));
  assert.equal(await sees(P, `select id from public.listings where id='${job}'`), false, 'members do not see it');
  await deny(P, `select public.student_activity_response('${job}','apply','Hi')`);
  await as(S2, `select public.student_activity_response('${job}','apply','I study data science.')`);
  // Members cannot create student-exclusive opportunities.
  await deny(P, `select public.set_listing_audience('${memberJob}','verified_students')`);

  // Quotas: confirmed, unsuspended members; suspension still removes them.
  assert.equal((await svc(`select public.consume_ai_request('${P}') ok`)).rows[0].ok, true);
  assert.equal((await svc(`select public.consume_ai_request('${U}') ok`)).rows[0].ok, false);
  assert.equal((await svc(`select public.consume_listing_photo_attempt('${P}','${desk}') ok`)).rows[0].ok, true);
  await db.exec(`insert into public.account_suspensions(user_id, reason) values ('${Q}', 'Suspended for testing purposes.')`);
  assert.equal((await svc(`select public.consume_ai_request('${Q}') ok`)).rows[0].ok, false);
  await assert.rejects(as(Q, `select public.create_student_group('Q group','', 'Köln','Study')`), e => /suspended/i.test(e.message));
  // Moderators still act on members' content.
  const r = (await as(S2, `select public.report_content('listing', '${desk}', 'fraud', 'Asks for payment upfront') id`)).rows[0].id;
  await as(M, `select public.moderate_report('${r}', 'remove_content', 'Upfront payments are not allowed.')`);
  assert.equal((await db.query(`select status from public.listings where id='${desk}'`)).rows[0].status, 'closed');
  await db.close();
});

test('Institution OTP expires at 15 minutes, stays account-bound and cannot be replayed', async t => {
  const { db, svc, rows } = await world();
  t.after(() => db.close());
  const confirm = async (user,code) => (await rows(user, `select public.confirm_institution_email('${code}') r`))[0].r.status;
  const first = await begin(svc,P,'first@gisma-student.com');
  assert.equal(first.status,'sent');
  const ttl = await db.query(`select extract(epoch from expires_at-created_at)::int seconds
    from private.institution_email_challenges where user_id='${P}'`);
  assert.equal(ttl.rows[0].seconds,900);
  await db.exec(`update private.institution_email_challenges set created_at=now()-interval '15 minutes', expires_at=now() where user_id='${P}'`);
  assert.equal(await confirm(P, first.code),'expired');
  const second = await begin(svc,Q,'second@gisma-student.com');
  assert.equal(second.status,'sent');
  assert.equal(await confirm(P, second.code),'expired');
  assert.equal(await confirm(Q, second.code),'verified');
  assert.equal(await confirm(Q, second.code),'expired');
});

test('Verification: emailed code proves an institutional address; only student domains grant status', async () => {
  const { db, as, svc, deny, rows, sees, legacyRoom } = await world();
  const status = async u => (await as(u, `select public.my_student_verification() r`)).rows[0].r;
  const confirm = async (u, code) => (await as(u, `select public.confirm_institution_email('${code}') r`)).rows[0].r;

  // Clients can neither issue codes nor read challenges.
  const c0 = challenge();
  await deny(P, `select public.begin_institution_email_challenge('${P}','p@gisma-student.com','${c0.salt}','${c0.hash}')`);
  await assert.rejects(as(P, `select * from private.institution_email_challenges`), /permission denied/);

  // Unsupported, staff and malformed addresses.
  assert.equal((await begin(svc, P, 'pat@unknown-uni.example')).status, 'unsupported_domain');
  assert.equal((await begin(svc, P, 'not-an-email')).status, 'invalid_email');
  assert.equal((await begin(svc, U, 'u@gisma-student.com')).status, 'profile_required');
  await as(ADM, `select public.admin_upsert_institution_domain('Example University','DE','https://uni.example','uni.example','staff')`);
  await as(ADM, `select public.admin_upsert_institution_domain('Example University','DE','https://uni.example','stud.uni.example','students', true)`);
  await as(ADM, `select public.admin_upsert_institution_domain('Mixed College','AT',null,'mixed.example','mixed')`);
  assert.equal((await begin(svc, P, 'prof@uni.example')).status, 'not_student_domain');
  // A subdomain under a students domain with include_subdomains is matched; the most specific entry wins.
  assert.equal((await begin(svc, X, 'x@cs.stud.uni.example')).grants_student, true);

  // Wrong codes are counted even though the call returns normally; five attempts, then locked.
  const sent = await begin(svc, P, ' Pat.Personal@GISMA-Student.com ');
  assert.equal(sent.status, 'sent');
  assert.equal(sent.email, 'pat.personal@gisma-student.com');
  assert.equal(sent.institution, 'GISMA University of Applied Sciences');
  for (let i = 0; i < 5; i++) assert.equal((await confirm(P, '00000000' === sent.code ? '11111111' : '00000000')).status, 'incorrect');
  assert.equal((await confirm(P, sent.code)).status, 'too_many_attempts');
  assert.equal((await status(P)).verified_student, false);

  // A new code (the old one is retired), then the right code.
  const again = await begin(svc, P, 'pat.personal@gisma-student.com');
  assert.equal((await confirm(P, sent.code === again.code ? '999999x' : sent.code)).status, 'incorrect', 'the old code is dead');
  const ok = await confirm(P, again.code);
  assert.equal(ok.status, 'verified');
  assert.equal(ok.verified_student, true);
  assert.equal((await rows(P, `select student_status from public.profiles where id='${P}'`))[0].student_status, 'verified');
  assert.equal(await sees(P, `select id from public.listings where id='${legacyRoom}'`), true, 'now sees student-only content');
  assert.equal((await confirm(P, again.code)).status, 'expired', 'a code is single-use');
  // The institutional address is private to its owner.
  assert.equal((await rows(P, `select email from public.student_affiliations`))[0].email, 'pat.personal@gisma-student.com');
  assert.equal((await rows(Q, `select email from public.student_affiliations`)).length, 0);
  assert.equal((await rows(S1, `select email from public.student_affiliations`)).length, 0);

  // Partner student offers: verified students only; legacy public benefits unchanged.
  await db.exec(`insert into public.student_benefits (id, title, benefit_type, sponsor_name, verified_at, offer_kind, redemption_instructions)
      values ('00000000-0000-4000-8000-0000000000b1', 'Student software deal', 'discount', 'Partner GmbH', now(), 'coupon', 'Show your student status.');
    insert into public.student_benefits (id, title, benefit_type, sponsor_name, verified_at)
      values ('00000000-0000-4000-8000-0000000000b2', 'Public museum discount', 'discount', 'Museum', now());`);
  const offer = `select id from public.student_benefits where id='00000000-0000-4000-8000-0000000000b1'`;
  assert.ok(await sees(P, offer), 'verified via institutional email');
  assert.ok(await sees(S1, offer), 'verified via GISMA login');
  assert.equal(await sees(Q, offer), false, 'members do not see student offers');
  assert.equal(await sees(Y, offer), false);
  assert.ok(await sees(Q, `select id from public.student_benefits where id='00000000-0000-4000-8000-0000000000b2'`));

  // One address, one account.
  // The answer looks like any other (no probing); nothing is emailed and no code can match.
  const taken = await begin(svc, Y, 'pat.personal@gisma-student.com');
  assert.deepEqual([taken.status, taken.deliver], ['sent', false]);
  assert.equal((await confirm(Y, taken.code)).status, 'incorrect');

  // The personal data export includes the institutional address and its history.
  const exported = (await as(P, `select public.export_my_data() d`)).rows[0].d;
  assert.equal(exported.student_affiliations.length, 1);
  assert.equal(exported.student_affiliations[0].email, 'pat.personal@gisma-student.com');
  assert.ok(Array.isArray(exported.institution_requests));
  assert.equal(exported.directory_audience, 'members');
  assert.equal((await as(Q, `select public.export_my_data() d`)).rows[0].d.student_affiliations.length, 0, 'only the caller');

  // Mixed domains record ownership without granting student status.
  const mixed = await begin(svc, Y, 'yara@mixed.example');
  const mixedOk = await confirm(Y, mixed.code);
  assert.deepEqual([mixedOk.status, mixedOk.verified_student, mixedOk.needs_manual_review], ['verified', false, true]);

  // Expiry and withdrawal remove the status; 'rejected' is a moderator decision that sticks.
  await db.exec(`update public.student_affiliations set verified_at = now() - interval '2 years', expires_at = now() - interval '1 day' where user_id='${P}'`);
  assert.equal((await status(P)).verified_student, false);
  await db.exec(`update public.student_affiliations set verified_at = now(), expires_at = now() + interval '1 year' where user_id='${P}'`);
  assert.equal((await status(P)).verified_student, true);
  const aff = (await status(P)).affiliations[0].id;
  await deny(Q, `select public.remove_student_affiliation('${aff}')`, '22023');
  await as(P, `select public.remove_student_affiliation('${aff}')`);
  assert.equal((await status(P)).verified_student, false);
  assert.equal((await rows(P, `select student_status from public.profiles where id='${P}'`))[0].student_status, 'unverified');
  await db.exec(`update public.profiles set student_status='rejected' where id='${S2}'`);
  assert.equal((await status(S2)).verified_student, false, 'rejected even with a GISMA login address');

  // Reclassifying a domain applies to existing affiliations.
  const xs = await begin(svc, X, 'x@stud.uni.example');
  assert.equal((await confirm(X, xs.code)).verified_student, true);
  await as(ADM, `select public.admin_upsert_institution_domain('Example University','DE','https://uni.example','stud.uni.example','mixed', true)`);
  assert.equal((await status(X)).verified_student, false);

  // Rate limits survive failures: 3 codes per 15 minutes per account.
  await db.exec(`delete from private.institution_email_challenges where user_id='${Q}'`);
  for (let i = 0; i < 3; i++) assert.equal((await begin(svc, Q, `q${i}@gisma-student.com`)).status, 'sent');
  assert.equal((await begin(svc, Q, 'q9@gisma-student.com')).status, 'rate_limited');
  // Suspended accounts cannot verify.
  await db.exec(`insert into public.account_suspensions(user_id, reason) values ('${Y}', 'Suspended for testing purposes.')`);
  assert.equal((await begin(svc, Y, 'y@gisma-student.com')).status, 'suspended');
  await db.close();
});

test('University requests and administration are owner-scoped and admin-only', async () => {
  const { db, as, svc, deny, rows } = await world();
  const req = (await as(P, `select public.request_institution('Freie Universität Berlin','fu-berlin.example','de','https://fu.example') id`)).rows[0].id;
  assert.equal((await rows(P, `select status, country_code from public.institution_requests`))[0].country_code, 'DE');
  assert.equal((await rows(Q, `select id from public.institution_requests`)).length, 0, 'requests are private');
  // Repeating a pending request does not duplicate it; a supported domain is refused.
  await as(P, `select public.request_institution('FU Berlin','student@fu-berlin.example')`);
  assert.equal((await rows(P, `select id from public.institution_requests`)).length, 1);
  await deny(P, `select public.request_institution('GISMA','gisma-student.com')`, '22023');
  // Only platform admins review, list or manage domains. Moderators are not admins.
  for (const u of [P, M, S1]) {
    await deny(u, `select * from public.admin_list_institution_requests()`);
    await deny(u, `select public.admin_review_institution_request('${req}','approve','Checked the domain.','students')`);
    await deny(u, `select public.admin_upsert_institution_domain('X','DE',null,'x.example','students')`);
  }
  assert.equal((await as(ADM, `select * from public.admin_list_institution_requests()`)).rows.length, 1);
  // Approval needs an explicit policy chosen by the admin; it is never inferred.
  await deny(ADM, `select public.admin_review_institution_request('${req}','approve','Checked the domain.')`, '22023');
  await as(ADM, `select public.admin_review_institution_request('${req}','approve','Student-only subdomain confirmed with the registrar.','students')`);
  assert.equal((await rows(P, `select status from public.institution_requests`))[0].status, 'approved');
  assert.equal((await rows(Q, `select policy from public.institution_email_domains where domain='fu-berlin.example'`))[0].policy, 'students');
  assert.equal((await begin(svc, P, 'pat@fu-berlin.example')).status, 'sent');
  // Signed-out visitors cannot read the supported list; clients cannot write it.
  await assert.rejects(as(null, `select domain from public.institution_email_domains`), /permission denied/);
  await assert.rejects(as(P, `insert into public.institution_email_domains(domain, institution_id, policy)
    values ('evil.example', '6a5d2c1e-0000-4000-8000-000000000001', 'students')`), /permission denied/);
  await db.close();
});

// Independent security review of 9 Dec 2026 (findings F1-F8): each proof,
// inverted to assert the fixed behaviour.
const confirmAs = async (as, u, code) => (await as(u, `select public.confirm_institution_email('${code}') r`)).rows[0].r;

test('Review F1: narrowing a group or losing verification removes access to its discussion', async () => {
  const { db, as, rows, group, svc, deny } = await world();
  const g = await group(S2, 'Open then closed');
  await as(P, `insert into public.student_group_members(group_id,user_id) values ('${g}','${P}')`);
  await as(S2, `select public.set_student_group_audience('${g}','verified_students')`);
  await as(S2, `select public.send_student_group_message('${g}','Verified-students-only discussion')`);
  assert.equal((await rows(P, `select body from public.student_group_messages where group_id='${g}'`)).length, 0);
  await deny(P, `select public.send_student_group_message('${g}','still here')`);
  assert.deepEqual((await rows(P, `select user_id from public.student_group_members where group_id='${g}'`)).map(r => r.user_id), [P], 'own row kept so P can leave');
  await as(P, `delete from public.student_group_members where group_id='${g}' and user_id='${P}'`);
  // Lapsed verification.
  const sg = await group(S1, 'Thesis circle');
  await as(S1, `select public.set_student_group_audience('${sg}','verified_students')`);
  const c = await begin(svc, X, 'x@gisma-student.com');
  assert.equal((await confirmAs(as, X, c.code)).verified_student, true);
  await as(X, `insert into public.student_group_members(group_id,user_id) values ('${sg}','${X}')`);
  await as(S1, `select public.send_student_group_message('${sg}','before')`);
  assert.equal((await rows(X, `select body from public.student_group_messages where group_id='${sg}'`)).length, 1);
  const aff = (await rows(X, `select id from public.student_affiliations`))[0].id;
  await as(X, `select public.remove_student_affiliation('${aff}')`);
  assert.equal((await rows(X, `select body from public.student_group_messages where group_id='${sg}'`)).length, 0);
  // The owner and verified students are unaffected.
  assert.equal((await rows(S1, `select body from public.student_group_messages where group_id='${sg}'`)).length, 1);
  await db.close();
});

test('Review F2: a held address cannot be probed, even after the quota is used up', async () => {
  const { db, as, svc } = await world();
  const c = await begin(svc, P, 'pat.personal@gisma-student.com');
  assert.equal((await confirmAs(as, P, c.code)).status, 'verified');
  for (let i = 0; i < 3; i++) assert.equal((await begin(svc, Q, `burn${i}@gisma-student.com`)).status, 'sent');
  for (let i = 0; i < 5; i++) {
    assert.equal((await begin(svc, Q, 'pat.personal@gisma-student.com')).status, 'rate_limited');
    assert.equal((await begin(svc, Q, 'nobody.here@gisma-student.com')).status, 'rate_limited');
  }
  await db.close();
});

test('Review F3: other accounts cannot lock a student out of verifying their own address', async () => {
  const { db, as, svc } = await world();
  await db.exec(`insert into auth.users (id, email) values ('${id(40)}','victim@gmail.example');`);
  await as(id(40), `insert into public.profiles (id, display_name, city) values ('${id(40)}','Vic','Köln')`);
  for (let i = 0; i < 3; i++) assert.equal((await begin(svc, X, 'victim@gisma-student.com')).status, 'sent');
  assert.equal((await begin(svc, X, 'victim@gisma-student.com')).status, 'rate_limited', 'per account and address');
  for (let i = 0; i < 3; i++) assert.equal((await begin(svc, Y, 'victim@gisma-student.com')).status, 'sent');
  const own = await begin(svc, id(40), 'victim@gisma-student.com');
  assert.deepEqual([own.status, own.deliver], ['sent', true], 'the real owner still gets a code');
  assert.equal((await confirmAs(as, id(40), own.code)).verified_student, true);
  // One account cannot target many addresses.
  await db.exec(`delete from private.institution_email_challenges where user_id='${Q}'`);
  for (const a of ['a1', 'a2', 'a3']) await begin(svc, Q, `${a}@gisma-student.com`);
  await db.exec(`update private.institution_email_challenges set created_at = now() - interval '1 hour' where user_id='${Q}'`);
  assert.equal((await begin(svc, Q, 'a4@gisma-student.com')).status, 'rate_limited');
  await db.close();
});

test('Review F4: an administrator revocation blocks the address from being verified again', async () => {
  const { db, as, rows, svc } = await world();
  const c = await begin(svc, P, 'pat@gisma-student.com'); await confirmAs(as, P, c.code);
  const aff = (await rows(P, `select id from public.student_affiliations`))[0].id;
  await as(ADM, `select public.admin_revoke_student_affiliation('${aff}','Fraudulent use of a shared mailbox')`);
  const again = await begin(svc, P, 'pat@gisma-student.com');
  assert.equal(again.deliver, false);
  assert.equal((await confirmAs(as, P, again.code)).status, 'incorrect');
  assert.equal((await as(P, `select private.current_user_is_verified_student() v`)).rows[0].v, false);
  await db.close();
});

test('Administrators find an affiliation to revoke; members and moderators cannot search', async () => {
  const { db, as, rows, svc, deny } = await world();
  const c = await begin(svc, P, 'pat.lookup@gisma-student.com'); await confirmAs(as, P, c.code);
  const aff = (await rows(P, `select id from public.student_affiliations`))[0].id;
  // RLS still hides the row from the administrator's direct reads.
  assert.equal((await rows(ADM, `select id from public.student_affiliations`)).length, 0);
  const found = await rows(ADM, `select id, email, display_name, institution from public.admin_find_student_affiliations('pat.lookup')`);
  assert.deepEqual(found.map(r => r.id), [aff]);
  assert.equal(found[0].display_name, 'Pat');
  // Wildcards are literal: '%' does not list every affiliation.
  assert.equal((await rows(ADM, `select id from public.admin_find_student_affiliations('%%%')`)).length, 0);
  await deny(ADM, `select * from public.admin_find_student_affiliations('pa')`, '22023');
  await deny(P, `select * from public.admin_find_student_affiliations('pat.lookup')`);
  await deny(M, `select * from public.admin_find_student_affiliations('pat.lookup')`);
  await deny(null, `select * from public.admin_find_student_affiliations('pat.lookup')`);
  assert.equal((await as(ADM, `select public.am_i_platform_admin() a`)).rows[0].a, true);
  assert.equal((await as(M, `select public.am_i_platform_admin() a`)).rows[0].a, false);
  assert.equal((await as(P, `select public.am_i_platform_admin() a`)).rows[0].a, false);
  await deny(null, `select public.am_i_platform_admin()`);
  await as(ADM, `select public.admin_revoke_student_affiliation('${found[0].id}','Shared mailbox misuse')`);
  assert.equal((await as(P, `select private.current_user_is_verified_student() v`)).rows[0].v, false);
  await db.close();
});

test('Verified students create student-only content atomically; members cannot, and nothing leaks', async () => {
  const { db, as, rows, deny } = await world();
  const desk = (await as(S1, `select public.save_student_listing_for_audience('verified_students','marketplace','Student-only desk','', 'Köln',0,null,null,null,'good') id`)).rows[0].id;
  const ev = (await as(S1, `select public.publish_student_activity_for_audience('verified_students','event','Student-only mixer','Köln','',
    '{"venue_name":"Hall","starts_at":"2099-01-01T12:00:00Z","capacity":5}'::jsonb) id`)).rows[0].id;
  const grp = (await as(S1, `select public.create_student_group_for_audience('verified_students','Students only circle','', 'Köln','Study') id`)).rows[0].id;
  for (const [table, id] of [['listings', desk], ['listings', ev], ['student_groups', grp]])
    assert.equal((await rows(S1, `select audience from public.${table} where id='${id}'`))[0].audience, 'verified_students');
  assert.equal((await rows(S2, `select id from public.listings where id='${desk}'`)).length, 1, 'another verified student sees it');
  assert.equal((await rows(P, `select id from public.listings where id='${desk}'`)).length, 0, 'a member does not');
  assert.equal((await rows(P, `select id from public.student_groups where id='${grp}'`)).length, 0);
  // A member asking for the student-only audience is refused and nothing is created.
  const before = (await rows(P, `select count(*)::int n from public.listings where owner_id='${P}'`))[0].n;
  await deny(P, `select public.save_student_listing_for_audience('verified_students','marketplace','Sneaky desk','', 'Köln',0,null,null,null,'good')`);
  await deny(P, `select public.create_student_group_for_audience('verified_students','Sneaky circle','', 'Köln','Study')`);
  assert.equal((await rows(P, `select count(*)::int n from public.listings where owner_id='${P}'`))[0].n, before);
  assert.equal((await rows(P, `select count(*)::int n from public.student_groups where owner_id='${P}'`))[0].n, 0);
  // Members create for all members through the same path.
  const open = (await as(P, `select public.publish_student_activity_for_audience('members','job','Barista','Köln','',
    '{"company_name":"Cafe","compensation_text":"EUR 14/h","workplace_mode":"onsite"}'::jsonb) id`)).rows[0].id;
  assert.equal((await rows(P, `select audience from public.listings where id='${open}'`))[0].audience, 'members');
  await deny(null, `select public.save_student_listing_for_audience('members','marketplace','Anon desk','', 'Köln',0,null,null,null,'good')`);
  await db.close();
});

test('Review F5: another account\'s login address cannot be verified as an affiliation', async () => {
  const { db, as, svc } = await world();
  const c = await begin(svc, P, 's1@gisma-student.com');
  assert.equal(c.deliver, false);
  assert.notEqual((await confirmAs(as, P, c.code)).status, 'verified');
  assert.equal((await as(P, `select private.current_user_is_verified_student() v`)).rows[0].v, false);
  await db.close();
});

test('Review F6: members cannot read state of student-only activities', async () => {
  const { db, as, deny } = await world();
  const ev = (await as(S1, `select public.publish_student_activity('event','Students-only mixer','Köln','x','{"venue_name":"Hall","starts_at":"2099-01-01T18:00Z","capacity":25}') id`)).rows[0].id;
  await as(S1, `select public.set_listing_audience('${ev}','verified_students')`);
  await deny(P, `select public.student_activity_response('${ev}','state')`, '42501');
  await as(M, `select public.review_student_activity('${ev}','approve','Venue and details checked.')`);
  await deny(P, `select public.student_activity_response('${ev}','state')`, '42501');
  assert.equal((await as(S2, `select public.student_activity_response('${ev}','state') r`)).rows[0].r.capacity, 25);
  assert.ok((await as(S1, `select public.student_activity_response('${ev}','state') r`)).rows[0].r, 'the author always can');
  await db.close();
});

test('Review F7: a later staff subdomain demotes affiliations made under the parent domain', async () => {
  const { db, as, svc } = await world();
  await as(ADM, `select public.admin_upsert_institution_domain('Example University','DE',null,'uni.example','students', true)`);
  const c = await begin(svc, X, 'prof.x@staff.uni.example');
  assert.equal((await confirmAs(as, X, c.code)).verified_student, true);
  await as(ADM, `select public.admin_upsert_institution_domain('Example University','DE',null,'staff.uni.example','staff')`);
  assert.equal((await as(X, `select private.current_user_is_verified_student() v`)).rows[0].v, false);
  assert.equal((await as(X, `select student_status from public.profiles where id='${X}'`)).rows[0].student_status, 'unverified');
  // Consumer mail providers and public suffixes are refused as institutions.
  for (const d of ['gmail.com', 'co.uk', 'ac.uk'])
    await assert.rejects(as(ADM, `select public.admin_upsert_institution_domain('X','GB',null,'${d}','students', true)`), e => e.code === '22023', d);
  // Names are printable text without links (they appear in emails).
  await assert.rejects(as(P, `select public.request_institution('Click https://evil.example now','evil-uni.example')`));
  await db.close();
});

test('Review F8: rolling back restores the GISMA-only directory and resets recorded status', async () => {
  const { db, as, rows, group } = await world();
  await as(P, `select public.set_profile_discovery(true)`);
  await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
  const rb = new URL('../supabase/rollback/', import.meta.url);
  // Every GA rollback, newest first (derived from the folder so none is skipped).
  const downs = readdirSync(rb).filter(f => f.endsWith('.down.sql') && f >= '20261209100000').sort().reverse();
  assert.ok(downs.length >= 7);
  for (const f of downs) await db.exec(readFileSync(new URL(f, rb), 'utf8'));
  assert.equal((await db.query(`select is_discoverable from public.profiles where id='${P}'`)).rows[0].is_discoverable, false);
  assert.equal((await db.query(`select count(*)::int n from public.profiles where student_status='verified'`)).rows[0].n, 0);
  assert.equal((await rows(S2, `select id from public.profiles where id='${S1}'`)).length, 1, 'GISMA directory intact');
  await db.close();
});

// ---- Independent security review (docs/GISMATE_SECURITY_REVIEW.md) ----
async function activity(as, user, kind) {
  const details = kind === 'job' ? '{"company_name":"Muster GmbH","compensation_text":"EUR 15/hour","workplace_mode":"hybrid"}'
    : '{"destination":"Potsdam","starts_at":"2099-01-01T12:00Z","capacity":4}';
  const id = (await as(user, `select public.publish_student_activity('${kind}','Test ${kind}','Köln','x','${details}') id`)).rows[0].id;
  await as(M, `select public.review_student_activity('${id}','approve','Checked by the moderator.')`);
  return id;
}
async function uni(as) {
  await as(ADM, `select public.admin_upsert_institution_domain('Example University','DE','https://uni.example','stud.uni.example','students', true)`);
}

test('Review F-01/F-08/F-14: reports cannot frame another account, survive the reporter, and need visibility', async () => {
  const { db, as, svc, deny, rows, listing, legacyRoom } = await world();
  const desk = await listing(P, 'marketplace', 'Desk');
  // F-01: the forged pairing (P's listing, Q as the "author") is impossible both ways.
  await deny(S2, `insert into public.reports (reporter_id, listing_id, reported_user_id, reason) values ('${S2}','${desk}','${Q}','fraud')`);
  await assert.rejects(db.exec(`insert into public.reports (reporter_id, listing_id, reported_user_id, reason) values ('${S2}','${desk}','${Q}','fraud')`),
    /author of the reported content/);
  const r = (await as(S2, `select public.report_content('listing','${desk}','fraud','Asks for payment upfront') id`)).rows[0].id;
  assert.equal((await db.query(`select reported_user_id from public.reports where id='${r}'`)).rows[0].reported_user_id, P);
  // Earlier reports count distinct other reporters: S2's own repeats do not inflate it.
  await as(S2, `select public.report_content('user','${P}','spam','Messages me repeatedly')`);
  await as(Q, `select public.report_content('user','${P}','spam','Messages me repeatedly too')`);
  await as(Q, `select public.report_content('listing','${desk}','spam','Same desk again and again')`);
  const q = (await rows(M, `select * from public.moderation_queue() where id='${r}'`))[0];
  assert.equal(Number(q.prior_reports), 1, 'one other person, however many reports');
  // F-14: a member cannot report (or probe) verified-students-only content.
  await assert.rejects(as(P, `select public.report_content('listing','${legacyRoom}','spam','Probing hidden content')`));
  // F-08: the report outlives the reporter's account.
  await db.exec(`delete from public.profiles where id='${S2}'`);
  assert.equal((await db.query(`select reporter_id from public.reports where id='${r}'`)).rows[0].reporter_id, null);
  await db.close();
});

test('Review F-02/F-15: applications only through the guarded RPC; suspended accounts cannot apply or join', async () => {
  const { db, as, deny } = await world();
  const job = await activity(as, P, 'job');
  await deny(Q, `insert into public.job_applications (job_listing_id, applicant_id, cover_note) values ('${job}','${Q}','Hi')`);
  await as(Q, `select public.student_activity_response('${job}','apply','I can start Monday.')`);
  await deny(Q, `delete from public.job_applications where applicant_id='${Q}'`);
  await db.exec(`insert into public.account_suspensions(user_id, reason) values ('${X}', 'Suspended for testing purposes.')`);
  await assert.rejects(as(X, `select public.student_activity_response('${job}','apply','Spam')`), /suspended|confirmed/i);
  const trip = await activity(as, P, 'trip');
  await assert.rejects(as(X, `select public.student_activity_response('${trip}','join','')`), /suspended|confirmed/i);
  // The table-level guard holds even for a path that skipped the RPC's own check.
  for (const sql of [`insert into public.job_applications (job_listing_id, applicant_id) values ('${job}','${X}')`,
                     `insert into public.trip_participants (trip_listing_id, user_id) values ('${trip}','${X}')`])
    await assert.rejects(db.exec(`select set_config('request.jwt.claim.sub', '${X}', false); ${sql}`), /suspended/i);
  await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
  // F-15: saved items cannot be rewritten.
  await as(Q, `insert into public.saved_listings (listing_id, user_id) values ('${job}','${Q}')`);
  await deny(Q, `update public.saved_listings set created_at = now() where user_id='${Q}'`);
  await db.close();
});

test('Review F-03/F-04: one mailbox per account; revocations and suspensions outlive the account', async () => {
  const { db, as, svc } = await world();
  await uni(as);
  const confirm = async (u, code) => (await as(u, `select public.confirm_institution_email('${code}') r`)).rows[0].r;
  assert.equal((await confirm(P, (await begin(svc, P, 'pat@stud.uni.example')).code)).status, 'verified');
  // Plus-address and case variants of a held mailbox are never delivered and never verify.
  for (const variant of ['Pat+second@stud.uni.example', 'PAT@stud.uni.example']) {
    const b = await begin(svc, X, variant);
    assert.equal(b.status, 'sent'); assert.equal(b.deliver, false, variant);
    assert.notEqual((await confirm(X, b.code)).status, 'verified');
  }
  await assert.rejects(db.exec(`insert into public.student_affiliations select (jsonb_populate_record(null::public.student_affiliations, to_jsonb(a) ||
    jsonb_build_object('id', gen_random_uuid(), 'user_id', '${X}', 'email', 'pat+x@stud.uni.example'))).*
    from public.student_affiliations a where user_id='${P}'`), /unique|duplicate/i);
  // Admin revocation, then the account is deleted: the address stays blocked for everyone.
  const aff = (await db.query(`select id from public.student_affiliations where user_id='${P}'`)).rows[0].id;
  await as(ADM, `select public.admin_revoke_student_affiliation('${aff}', 'Not a current student at this university.')`);
  await db.exec(`delete from public.profiles where id='${P}'; delete from auth.users where id='${P}'`);
  assert.equal((await begin(svc, X, 'pat+new@stud.uni.example')).deliver, false);
  // A suspended account's verified address is blocked too, even after deletion.
  assert.equal((await confirm(Q, (await begin(svc, Q, 'quinn@stud.uni.example')).code)).status, 'verified');
  await db.exec(`insert into public.account_suspensions(user_id, reason) values ('${Q}', 'Suspended for testing purposes.')`);
  await db.exec(`delete from public.profiles where id='${Q}'; delete from auth.users where id='${Q}'`);
  assert.equal((await begin(svc, Y, 'Quinn+again@stud.uni.example')).deliver, false);
  // A blocked login address cannot become a verified student by signing in with it.
  await db.exec(`insert into auth.users (id, email) values ('${id(20)}','s1+alt@gisma-student.com')`);
  assert.equal((await db.query(`select private.has_gisma_student_email('${id(20)}') ok`)).rows[0].ok, false, '+tag logins never qualify');
  await db.close();
});

test('Review F-05: eight-digit codes, lifetime and platform caps', async () => {
  const { db, as, svc } = await world();
  await uni(as);
  const confirm = async (u, code) => (await as(u, `select public.confirm_institution_email('${code}') r`)).rows[0].r;
  const b = await begin(svc, X, 'xan@stud.uni.example');
  assert.match(b.code, /^[0-9]{8}$/);
  // A six-digit code is refused even when its hash is the stored one.
  const six = await begin(svc, Y, 'yara.six@stud.uni.example', challenge('123456'));
  assert.equal((await confirm(Y, '123456')).status, 'incorrect', 'six digits are never accepted');
  // 20 code entries per account across codes, then locked out.
  await db.exec(`update private.institution_email_challenges set attempts = 20 where user_id='${X}' and consumed_at is null and id <> (
    select id from private.institution_email_challenges where user_id='${X}' order by created_at desc limit 1)`);
  await db.exec(`insert into private.institution_email_challenges select (jsonb_populate_record(null::private.institution_email_challenges, to_jsonb(c) || jsonb_build_object('id', gen_random_uuid(),
      'attempts', 20, 'created_at', now() - interval '20 days', 'expires_at', now() - interval '20 days', 'consumed_at', now() - interval '20 days'))).*
      from private.institution_email_challenges c where user_id='${X}' limit 1`);
  assert.equal((await confirm(X, b.code)).status, 'too_many_attempts');
  assert.equal((await begin(svc, X, 'xan@stud.uni.example')).status, 'rate_limited');
  // Per-domain daily cap.
  await db.exec(`insert into private.institution_email_challenges select (jsonb_populate_record(null::private.institution_email_challenges, to_jsonb(c) || jsonb_build_object('id', gen_random_uuid(),
      'user_id', '${S1}', 'email', 'n'||g||'@stud.uni.example', 'attempts', 0, 'created_at', now() - interval '1 hour'))).*
      from generate_series(1, 100) g, (select * from private.institution_email_challenges where user_id='${X}' limit 1) c`);
  assert.equal((await begin(svc, Y, 'yara@stud.uni.example')).status, 'rate_limited');
  await db.close();
});

test('Review F-07: suspended moderators lose powers, cannot self-lift, and cannot suspend staff', async () => {
  const { db, as, listing } = await world();
  await db.exec(`insert into public.moderators (user_id) values ('${ADM}')`);
  const desk = await listing(ADM, 'marketplace', 'Admin desk');
  const r = (await as(P, `select public.report_content('listing','${desk}','spam','Testing staff protection') id`)).rows[0].id;
  await assert.rejects(as(M, `select public.moderate_report('${r}','suspend_user','Trying to suspend an administrator.')`), /administrator/);
  await db.exec(`insert into public.account_suspensions(user_id, reason) values ('${M}', 'Moderator suspended for review.')`);
  assert.equal((await db.query(`select private.is_moderator('${M}') ok`)).rows[0].ok, false);
  await assert.rejects(as(M, `select public.lift_suspension('${M}', 'Lifting my own suspension.')`));
  await as(ADM, `select public.lift_suspension('${M}', 'Review completed, reinstated.')`);
  assert.equal((await db.query(`select private.is_moderator('${M}') ok`)).rows[0].ok, true);
  await db.close();
});

test('Review F-09: the data export covers applications, participation, verification and files', async () => {
  const { db, as } = await world();
  const job = await activity(as, P, 'job');
  await as(Q, `select public.student_activity_response('${job}','apply','Maths tutor.')`);
  const e = (await as(Q, `select public.export_my_data() d`)).rows[0].d;
  for (const k of ['job_applications', 'trip_participation', 'event_participation', 'activity_details', 'verification_attempts', 'publisher_requests', 'group_files'])
    assert.ok(k in e, k);
  assert.equal(e.job_applications.length, 1);
  assert.equal(e.job_applications[0].cover_note, 'Maths tutor.');
  await db.close();
});

const openEmployerTrial = "insert into private.employer_window(ends_at) values(statement_timestamp()+interval '1 hour')";

test('Employer RPCs default closed even to admins and fail closed outside the approved interval', async t => {
  const { db, rows, deny, as } = await world();
  t.after(() => db.close());
  const apply = "select public.request_employer_review('Test Employer','example.test') id";
  for (const actor of [P,M,ADM]) {
    await deny(actor, apply);
    await deny(actor, 'select * from public.employer_requests(false)');
    await deny(actor, openEmployerTrial);
    await deny(actor, 'select private.employer_enabled()');
  }
  await deny(ADM, 'select * from public.employer_requests(true)');
  await assert.rejects(db.exec("insert into private.employer_window(ends_at) values(now()+interval '25 hours')"), {code:'23514'});
  await db.exec(openEmployerTrial);
  const rid=(await rows(M,apply))[0].id;
  await db.exec("update private.employer_window set starts_at=now()+interval '1 minute'");
  await deny(ADM,`select public.decide_employer('${rid}','approved')`);
  await db.exec("update private.employer_window set starts_at=now()-interval '2 hours', ends_at=now()-interval '1 hour'");
  await deny(M,'select * from public.employer_requests(false)');
  await deny(ADM,`select public.decide_employer('${rid}','approved')`);
  await as(M,'select public.export_my_data()');
});

test('Employer identity is private, requires independent review and cannot bypass job moderation', async t => {
  const { db, rows, deny, as } = await world();
  t.after(() => db.close());
  await db.exec(openEmployerTrial);
  await db.exec(`update auth.users set email='member@work.example' where id='${P}'`);
  const request = "select public.request_employer_review('Test Employer','work.example') id";
  await deny(null, request);
  await deny(U, request);
  await deny(Q, request,'22023');
  await deny(P,"select public.request_employer_review('Bad','https://work.example')",'22023');
  const rid=(await rows(P,request))[0].id;
  await deny(P,request);
  await deny(Q,"select * from private.employer_requests");
  await deny(M,"select * from public.employer_requests(true)");
  assert.equal((await rows(Q,'select * from public.employer_requests(false)')).length,0);
  assert.equal((await rows(P,'select * from public.employer_requests(false)'))[0].work_email,null);
  assert.equal((await rows(ADM,'select * from public.employer_requests(true)'))[0].work_email,'member@work.example');
  const decide=action=>`select public.decide_employer('${rid}','${action}')`;
  const post=`select public.submit_employer_job('${rid}','members','Research assistant','Berlin','Lab','EUR 20/hour','onsite') id`;
  await deny(P,post);
  await deny(M,decide('approved'));
  await deny(P,decide('approved'));
  await as(ADM,decide('approved'));
  await deny(ADM,decide('approved'));
  await deny(Q,post);
  await deny(P,post.replace("'members'","'verified_students'"));
  const job=(await rows(P,post))[0].id;
  const exported=(await rows(P,'select public.export_my_data() value'))[0].value;
  assert.equal(exported.employer_request.company,'Test Employer');
  assert.equal('reviewer' in exported.employer_request,false);
  assert.deepEqual(exported.employer_jobs,[job]);
  assert.equal((await rows(Q,'select public.export_my_data() value'))[0].value.employer_request,null);
  await deny(P,'select private.export_my_data()');
  const badge=`select public.is_employer_job('${job}') ok`;
  assert.equal((await rows(Q,badge))[0].ok,false);
  assert.equal((await rows(P,`select review_status from public.listings where id='${job}'`))[0].review_status,'pending');
  await as(M,`select public.review_student_activity('${job}','approve','Employer and pay checked.')`);
  assert.equal((await rows(Q,badge))[0].ok,true);
  await db.exec("delete from private.employer_window");
  await deny(P,post);
  assert.equal((await rows(Q,badge))[0].ok,false);
  await deny(ADM,decide('revoked'));
  await db.exec(openEmployerTrial);
  await deny(null,badge);
  assert.equal((await rows(Q,`select company_name from public.job_details where listing_id='${job}'`))[0].company_name,'Test Employer');
  await db.exec(`insert into public.account_suspensions(user_id,reason) values ('${P}','Suspended for review.')`);
  await deny(P,post);
  assert.equal((await rows(Q,badge))[0].ok,false);
  await db.exec(`delete from public.account_suspensions where user_id='${P}'`);
  await as(ADM,decide('revoked'));
  await deny(P,post);
  assert.equal((await rows(Q,badge))[0].ok,false);
  await deny(ADM,decide('approved'));
  await deny(P,request);
});

test('Employer vacancy approval rechecks the grant while rejection stays available', async t => {
  const { db, rows, deny, as } = await world();
  t.after(() => db.close());
  await db.exec(openEmployerTrial);
  await db.exec(`update auth.users set email='member@example.test' where id='${P}'`);
  const rid=(await rows(P,"select public.request_employer_review('Test Employer','example.test') id"))[0].id;
  const decide=action=>`select public.decide_employer('${rid}','${action}')`;
  await as(ADM,decide('approved'));
  const job=(await rows(P,`select public.submit_employer_job('${rid}','members','Research assistant','Berlin','Lab','EUR 20/hour','onsite') id`))[0].id;
  const review=action=>`select public.review_student_activity('${job}','${action}','Independent decision.')`;
  await db.exec('delete from private.employer_window');
  await deny(M,review('approve'));
  await db.exec(openEmployerTrial);
  await as(ADM,decide('revoked'));
  await deny(M,review('approve'));
  assert.equal((await rows(Q,`select id from public.listings where id='${job}'`)).length,0);
  await as(M,review('reject'));
  assert.equal((await rows(P,`select review_status from public.listings where id='${job}'`))[0].review_status,'rejected');
});

test('Employer review rejects self-approval, stale decisions and changed work addresses', async t => {
  const { db, rows, deny, as }=await world();
  t.after(()=>db.close());
  await db.exec(openEmployerTrial);
  const request="select public.request_employer_review('Test Employer','example.test') id";
  const rid=(await rows(ADM,request))[0].id;
  await deny(ADM,`select public.decide_employer('${rid}','approved')`);
  const other=(await rows(M,request))[0].id;
  await as(ADM,`select public.decide_employer('${other}','rejected')`);
  await deny(M,request);
  await db.exec(`update private.employer_requests set decided=now()-interval '2 days' where applicant='${M}'`);
  const fresh=(await rows(M,request))[0].id;
  await deny(ADM,`select public.decide_employer('${other}','approved')`);
  await as(ADM,`select public.decide_employer('${fresh}','approved')`);
  await db.exec(`update auth.users set email='new@example.test' where id='${M}'`);
  assert.equal((await rows(M,'select * from public.employer_requests(false)'))[0].state,'revoked');
  await assert.rejects(db.exec(readFileSync(new URL('../supabase/rollback/20261212120000_employer_review.down.sql',import.meta.url),'utf8')), /Refusing destructive/);
  await db.exec('rollback');
});

test('Ticketmaster budget is server-only, enforces bursts and a rolling day, and supports empty rollback', async t => {
  const { db, svc, deny } = await world();
  t.after(()=>db.close());
  const slot = 'select public.take_ticketmaster_slot() ok';
  await deny(P,slot);
  await deny(null,slot);
  assert.equal((await svc(slot)).rows[0].ok,true);
  assert.equal((await svc(slot)).rows[0].ok,false);
  await db.exec("delete from private.ticketmaster_slots; insert into private.ticketmaster_slots select now()-i*interval '1 second' from generate_series(1,4500) i");
  assert.equal((await svc(slot)).rows[0].ok,false);
  await db.exec("update private.ticketmaster_slots set issued_at=issued_at-interval '25 hours'");
  assert.equal((await svc(slot)).rows[0].ok,true);
  await db.exec("update private.ticketmaster_slots set issued_at=issued_at-interval '25 hours'");
  for (const file of ['20261213010000_employer_shutdown','20261212130000_employer_review_hardening','20261212121000_ticketmaster_budget','20261212120000_employer_review'])
    await db.exec(readFileSync(new URL('../supabase/rollback/'+file+'.down.sql',import.meta.url),'utf8'));
});

test('Audit E-01: consumer and institution mail domains cannot become employer domains', async t => {
  const { db, deny } = await world();
  t.after(() => db.close());
  await db.exec(openEmployerTrial);
  for (const [addr, domain] of [['someone@gmail.com','gmail.com'],['someone@gisma-student.com','gisma-student.com'],['someone@web.de','web.de']]) {
    await db.exec(`update auth.users set email='${addr}' where id='${P}'`);
    await deny(P, `select public.request_employer_review('Test Employer','${domain}')`, '22023');
  }
});

test('Audit E-02: revoking an employer withdraws its approved vacancies', async t => {
  const { db, rows, as } = await world();
  t.after(() => db.close());
  await db.exec(openEmployerTrial);
  await db.exec(`update auth.users set email='member@example.test' where id='${P}'`);
  const rid=(await rows(P,"select public.request_employer_review('Test Employer','example.test') id"))[0].id;
  await as(ADM,`select public.decide_employer('${rid}','approved')`);
  const job=(await rows(P,`select public.submit_employer_job('${rid}','members','Research assistant','Berlin','Lab','EUR 20/hour','onsite') id`))[0].id;
  await as(M,`select public.review_student_activity('${job}','approve','Independent decision.')`);
  assert.equal((await rows(Q,`select id from public.listings where id='${job}'`)).length,1);
  await as(ADM,`select public.decide_employer('${rid}','revoked')`);
  assert.equal((await rows(Q,`select id from public.listings where id='${job}'`)).length,0);
  assert.equal((await rows(P,`select review_status from public.listings where id='${job}'`))[0].review_status,'pending');
});

test('Audit E-02: an email change withdraws approved employer vacancies', async t => {
  const { db, rows, as } = await world();
  t.after(() => db.close());
  await db.exec(openEmployerTrial);
  await db.exec(`update auth.users set email='member@example.test' where id='${P}'`);
  const rid=(await rows(P,"select public.request_employer_review('Test Employer','example.test') id"))[0].id;
  await as(ADM,`select public.decide_employer('${rid}','approved')`);
  const job=(await rows(P,`select public.submit_employer_job('${rid}','members','Research assistant','Berlin','Lab','EUR 20/hour','onsite') id`))[0].id;
  await as(M,`select public.review_student_activity('${job}','approve','Independent decision.')`);
  await db.exec(`update auth.users set email='elsewhere@example.test' where id='${P}'`);
  assert.equal((await rows(Q,`select id from public.listings where id='${job}'`)).length,0);
});

const upsertDomain=(d,policy='staff',sub=false)=>`select public.admin_upsert_institution_domain('Audit University','DE',null,'${d}','${policy}',${sub})`;

test('Audit E-03: approval is refused once the domain is classified as an institution', async t => {
  const { db, rows, deny, as } = await world();
  t.after(() => db.close());
  await db.exec(openEmployerTrial);
  await db.exec(`update auth.users set email='hr@corp.example' where id='${P}'`);
  const rid=(await rows(P,"select public.request_employer_review('Corp','corp.example') id"))[0].id;
  await as(ADM, upsertDomain('corp.example'));
  assert.equal((await rows(P,'select state from public.employer_requests(false)'))[0].state,'revoked');
  await deny(ADM,`select public.decide_employer('${rid}','approved')`);
});

test('Audit E-03: a parent-domain reclassification with subdomains revokes an approved grant and withdraws its vacancy', async t => {
  const { db, rows, as } = await world();
  t.after(() => db.close());
  await db.exec(openEmployerTrial);
  await db.exec(`update auth.users set email='hr@jobs.corp.example' where id='${P}'`);
  const rid=(await rows(P,"select public.request_employer_review('Corp','jobs.corp.example') id"))[0].id;
  await as(ADM,`select public.decide_employer('${rid}','approved')`);
  const job=(await rows(P,`select public.submit_employer_job('${rid}','members','Tutor','Berlin','Lab','EUR 20/hour','onsite') id`))[0].id;
  await as(M,`select public.review_student_activity('${job}','approve','Independent decision.')`);
  await as(ADM, upsertDomain('xcorp.example', 'staff', true));
  assert.equal((await rows(P,'select state from public.employer_requests(false)'))[0].state,'approved', 'suffix lookalike must not match');
  await as(ADM, upsertDomain('corp.example', 'staff', true));
  assert.equal((await rows(P,'select state from public.employer_requests(false)'))[0].state,'revoked');
  assert.equal((await rows(Q,`select id from public.listings where id='${job}'`)).length,0);
  await assert.rejects(as(M,`select public.review_student_activity('${job}','approve','Again.')`));
});

test('Audit E-03: registration under an institution subdomain is refused; inactive entries still count', async t => {
  const { db, deny, as } = await world();
  t.after(() => db.close());
  await db.exec(openEmployerTrial);
  await as(ADM,`select public.admin_upsert_institution_domain('Audit University','DE',null,'uni.example','staff',true,false)`);
  await db.exec(`update auth.users set email='x@lab.uni.example' where id='${P}'`);
  await deny(P,"select public.request_employer_review('Lab','lab.uni.example')",'22023');
});

test('Audit E-03: revoked grants are not reinstated by approval, and other employers are isolated', async t => {
  const { db, rows, deny, as } = await world();
  t.after(() => db.close());
  await db.exec(openEmployerTrial);
  await db.exec(`update auth.users set email='hr@corp.example' where id='${P}'`);
  await db.exec(`update auth.users set email='hr@other.example' where id='${Q}'`);
  const a=(await rows(P,"select public.request_employer_review('Corp','corp.example') id"))[0].id;
  const b=(await rows(Q,"select public.request_employer_review('Other','other.example') id"))[0].id;
  await as(ADM,`select public.decide_employer('${a}','approved')`);
  await as(ADM,`select public.decide_employer('${b}','approved')`);
  await as(ADM, upsertDomain('corp.example'));
  await deny(ADM,`select public.decide_employer('${a}','approved')`);
  await deny(P,`select public.submit_employer_job('${a}','members','Tutor','Berlin','Lab','EUR 20/hour','onsite')`);
  await deny(P,`select public.submit_employer_job('${b}','members','Tutor','Berlin','Lab','EUR 20/hour','onsite')`);
  assert.equal((await rows(Q,'select state from public.employer_requests(false)'))[0].state,'approved');
  // Reapplying is blocked while the revoked row exists: reinstatement is never silent.
  await deny(P,"select public.request_employer_review('Corp','corp.example')",'22023');
  await db.exec(`update auth.users set email='hr@newco.example' where id='${P}'`);
  await deny(P,"select public.request_employer_review('NewCo','newco.example')");
});

test('Audit E-03: rollback of the hardening keeps revoked grants and withdrawn vacancies', async t => {
  const { db, rows, as } = await world();
  t.after(() => db.close());
  await db.exec(openEmployerTrial);
  await db.exec(`update auth.users set email='hr@corp.example' where id='${P}'`);
  const rid=(await rows(P,"select public.request_employer_review('Corp','corp.example') id"))[0].id;
  await as(ADM,`select public.decide_employer('${rid}','approved')`);
  const job=(await rows(P,`select public.submit_employer_job('${rid}','members','Tutor','Berlin','Lab','EUR 20/hour','onsite') id`))[0].id;
  await as(M,`select public.review_student_activity('${job}','approve','Independent decision.')`);
  await as(ADM,`select public.decide_employer('${rid}','revoked')`);
  await db.exec(readFileSync(new URL('../supabase/rollback/20261212130000_employer_review_hardening.down.sql',import.meta.url),'utf8'));
  assert.equal((await db.query("select state from private.employer_requests")).rows[0].state,'revoked');
  assert.equal((await db.query(`select review_status from public.listings where id='${job}'`)).rows[0].review_status,'pending');
  assert.equal((await db.query("select count(*)::int n from public.job_details where listing_id=$1",[job])).rows[0].n,1);
});

test('Audit R-01: rollbacks never need ownership of Auth tables and email changes survive them', async t => {
  const { db, as } = await world();
  t.after(() => db.close());
  for (const f of readdirSync(new URL('../supabase/rollback/', import.meta.url)).filter(f => f.endsWith('.sql'))) {
    const sql = readFileSync(new URL('../supabase/rollback/' + f, import.meta.url), 'utf8').replace(/--[^\n]*/g, '');
    assert.doesNotMatch(sql, /(drop|alter)\s+(trigger[^;]*\bon|table)\s+auth\./i, f);
  }
  for (const file of ['20261213010000_employer_shutdown','20261212130000_employer_review_hardening','20261212121000_ticketmaster_budget','20261212120000_employer_review'])
    await db.exec(readFileSync(new URL('../supabase/rollback/'+file+'.down.sql',import.meta.url),'utf8'));
  await db.exec(`update auth.users set email='after-rollback@example.test', email_confirmed_at=null where id='${P}'`);
  assert.equal((await db.query("select to_regclass('private.employer_requests') r")).rows[0].r, null);
});

const DOWN = f => readFileSync(new URL('../supabase/rollback/'+f+'.down.sql',import.meta.url),'utf8');
const UP = f => readFileSync(new URL('../supabase/migrations/'+f+'.sql',import.meta.url),'utf8');

test('Audit R-02: employer migrations reinstall after rollback and revocation still works', async t => {
  const { db, rows, as } = await world();
  t.after(() => db.close());
  await db.exec(DOWN('20261213010000_employer_shutdown'));
  await db.exec(DOWN('20261212130000_employer_review_hardening'));
  await db.exec(DOWN('20261212120000_employer_review'));
  // Supabase grants EXECUTE on new public functions to anon by default (staging 17.11).
  await db.exec('alter default privileges in schema public grant execute on functions to anon, authenticated, service_role');
  await db.exec(UP('20261212120000_employer_review'));
  await db.exec(UP('20261212130000_employer_review_hardening'));
    await db.exec(UP('20261213010000_employer_shutdown'));
  const trig = (await db.query("select count(*)::int n from pg_trigger where tgrelid='auth.users'::regclass and tgname='employer_address_changed'")).rows[0].n;
  assert.equal(trig, 1);
  const grants = (await db.query("select count(*)::int n from information_schema.role_routine_grants where routine_name in ('end_employer_access','check_employer_domain','employer_domain_allowed') and grantee in ('anon','authenticated','PUBLIC')")).rows[0].n;
  assert.equal(grants, 0);
  const anonExec = (await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','private') and (p.proname like '%employer%' or p.proname in ('export_my_data','employer_requests'))
      and has_function_privilege('anon', p.oid, 'execute')`)).rows.map(r => r.proname);
  assert.deepEqual(anonExec, []);
  await db.exec(openEmployerTrial);
  await db.exec(`update auth.users set email='hr@corp.example' where id='${P}'`);
  const rid=(await rows(P,"select public.request_employer_review('Corp','corp.example') id"))[0].id;
  await as(ADM,`select public.decide_employer('${rid}','approved')`);
  await db.exec(`update auth.users set email='hr2@corp.example' where id='${P}'`);
  assert.equal((await rows(P,'select state from public.employer_requests(false)'))[0].state,'revoked');
});

test('Audit R-02: with the window closed the badge RPC returns false and protected RPCs refuse', async t => {
  const { db, rows, deny } = await world();
  t.after(() => db.close());
  assert.equal((await db.query('select count(*)::int n from private.employer_window')).rows[0].n, 0);
  assert.equal((await rows(P,"select public.is_employer_job('00000000-0000-4000-8000-000000000001') ok"))[0].ok, false);
  await deny(P,"select public.request_employer_review('Corp','corp.example')");
  await deny(P,'select * from public.employer_requests(false)');
  await deny(ADM,'select * from public.employer_requests(true)');
  await deny(ADM,"select public.decide_employer('00000000-0000-4000-8000-000000000001','approved')");
  await deny(P,"select public.submit_employer_job('00000000-0000-4000-8000-000000000001','members','T','Berlin','D','EUR 1','onsite')");
});

test('Audit R-03: reinstall accepts the retained trigger under Supabase column types and rejects altered definitions', async t => {
  const { db } = await world();
  t.after(() => db.close());
  assert.equal((await db.query("select format_type(atttypid, atttypmod) t from pg_attribute where attrelid='auth.users'::regclass and attname='email'")).rows[0].t, 'character varying(255)');
  const reset = async () => {
    await db.exec(DOWN('20261213010000_employer_shutdown'));
    await db.exec(DOWN('20261212130000_employer_review_hardening'));
    await db.exec(DOWN('20261212120000_employer_review'));
  };
  await reset();
  await db.exec(UP('20261212120000_employer_review'));          // genuine retained trigger: accepted
  await db.exec(UP('20261212130000_employer_review_hardening'));
    await db.exec(UP('20261213010000_employer_shutdown'));
  const altered = [
    "create trigger employer_address_changed after update of email on auth.users for each row when (old.email is distinct from new.email or new.email_confirmed_at is null) execute function private.end_employer_access()",
    "create trigger employer_address_changed after update of email, email_confirmed_at on auth.users for each row when (old.email is distinct from new.email) execute function private.end_employer_access()",
    "create trigger employer_address_changed before update of email, email_confirmed_at on auth.users for each row when (old.email is distinct from new.email or new.email_confirmed_at is null) execute function private.end_employer_access()",
    "create function private.other_trigger() returns trigger language plpgsql as $$ begin return new; end $$; create trigger employer_address_changed after update of email, email_confirmed_at on auth.users for each row when (old.email is distinct from new.email or new.email_confirmed_at is null) execute function private.other_trigger()",
  ];
  for (const sql of altered) {
    await reset();
    await db.exec('drop trigger employer_address_changed on auth.users; drop function if exists private.other_trigger();');
    await db.exec(sql);
    await assert.rejects(db.exec(UP('20261212120000_employer_review')), /unexpected definition/, sql.slice(0, 80));
    await db.exec('rollback').catch(() => {});
    await db.exec('drop trigger employer_address_changed on auth.users; drop function if exists private.other_trigger();');
    await db.exec(UP('20261212120000_employer_review'));
    await db.exec(UP('20261212130000_employer_review_hardening'));
    await db.exec(UP('20261213010000_employer_shutdown'));
  }
  // Exactly the known triggers remain after repeated reinstalls: no stray or duplicate one.
  assert.deepEqual((await db.query("select tgname from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal order by tgname")).rows.map(r => r.tgname),
    ['account_rate_windows_forgotten', 'employer_address_changed']);
});

test('Audit R-04: reinstall rejects a retained trigger that is disabled or not in origin mode', async t => {
  const { db } = await world();
  t.after(() => db.close());
  for (const mode of ['DISABLE TRIGGER', 'ENABLE REPLICA TRIGGER', 'ENABLE ALWAYS TRIGGER']) {
    await db.exec(DOWN('20261213010000_employer_shutdown'));
    await db.exec(DOWN('20261212130000_employer_review_hardening'));
    await db.exec(DOWN('20261212120000_employer_review'));
    await db.exec(`alter table auth.users ${mode} employer_address_changed`);
    await assert.rejects(db.exec(UP('20261212120000_employer_review')), /is not enabled \(tgenabled=[DRA]\)/, mode);
    await db.exec('rollback').catch(() => {});
    assert.equal((await db.query("select to_regclass('private.employer_requests') r")).rows[0].r, null, 'nothing half-installed');
    await db.exec('alter table auth.users enable trigger employer_address_changed');
    await db.exec(UP('20261212120000_employer_review'));
    await db.exec(UP('20261212130000_employer_review_hardening'));
    await db.exec(UP('20261213010000_employer_shutdown'));
    assert.equal((await db.query("select tgenabled::text e from pg_trigger where tgname='employer_address_changed'")).rows[0].e, 'O');
  }
});

async function liveEmployerJob(db, rows, as) {
  await db.exec(openEmployerTrial);
  await db.exec(`update auth.users set email='hr@corp.example' where id='${P}'`);
  const rid=(await rows(P,"select public.request_employer_review('Corp','corp.example') id"))[0].id;
  await as(ADM,`select public.decide_employer('${rid}','approved')`);
  const job=(await rows(P,`select public.submit_employer_job('${rid}','members','Tutor','Berlin','Lab','EUR 20/hour','onsite') id`))[0].id;
  await as(M,`select public.review_student_activity('${job}','approve','Independent decision.')`);
  return job;
}

test('Audit E-04: closing the window hides employer vacancies and refuses new applications without deleting anything', async t => {
  const { db, rows, deny, as } = await world();
  t.after(() => db.close());
  const job = await liveEmployerJob(db, rows, as);
  // A member-posted job, which must stay visible throughout.
  const memberJob=(await rows(Q,`select public.publish_student_activity_for_audience('members','job','Barista','Berlin','',
    '{"company_name":"Cafe","compensation_text":"EUR 14/h","workplace_mode":"onsite"}'::jsonb) id`))[0].id;
  await as(M,`select public.review_student_activity('${memberJob}','approve','Independent decision.')`);
  await as(Q,`select public.student_activity_response('${job}','apply','Before shutdown.')`);
  assert.equal((await rows(Q,`select id from public.listings where id='${job}'`)).length,1);
  const before=(await db.query(`select to_jsonb(l) l, (select count(*)::int from public.job_applications where job_listing_id=l.id) apps from public.listings l where id=$1`,[job])).rows[0];

  await db.exec('delete from private.employer_window');   // emergency shutdown
  assert.equal((await rows(Q,`select id from public.listings where id='${job}'`)).length,0,'hidden from other members');
  assert.equal((await rows(Q,`select listing_id from public.job_details where listing_id='${job}'`)).length,0,'details hidden');
  assert.equal((await rows(P,`select id from public.listings where id='${job}'`)).length,1,'owner still sees it');
  assert.equal((await rows(Q,`select public.is_employer_job('${job}') b`))[0].b,false);
  await deny(S2,`select public.student_activity_response('${job}','apply','After shutdown.')`);
  await assert.rejects(as(S2,`select public.start_listing_conversation('${job}')`));
  // The conversation trigger refuses even a privileged insert (defence in depth).
  await assert.rejects(db.query(`insert into public.conversations(creator_id,title,listing_id) values ($1,'x',$2)`,[S2,job]), /not currently available/);
  assert.equal((await rows(S2,`select id from public.listings where id='${memberJob}'`)).length,1,'member job unaffected');
  await as(S2,`select public.student_activity_response('${memberJob}','apply','Still open.')`);
  const after=(await db.query(`select to_jsonb(l) l, (select count(*)::int from public.job_applications where job_listing_id=l.id) apps from public.listings l where id=$1`,[job])).rows[0];
  assert.deepEqual(after, before, 'listing row and applications unchanged');
  assert.equal((await rows(Q,`select count(*)::int n from public.job_applications where job_listing_id='${job}'`))[0].n,1,'applicant keeps own application');

  await db.exec(openEmployerTrial);                          // reopening restores visibility
  assert.equal((await rows(Q,`select id from public.listings where id='${job}'`)).length,1);
});

test('Audit E-04: the shutdown rollback removes only its checks', async t => {
  const { db, rows, as } = await world();
  t.after(() => db.close());
  const job = await liveEmployerJob(db, rows, as);
  await db.exec('delete from private.employer_window');
  assert.equal((await rows(Q,`select id from public.listings where id='${job}'`)).length,0);
  await db.exec(DOWN('20261213010000_employer_shutdown'));
  assert.equal((await rows(Q,`select id from public.listings where id='${job}'`)).length,1,'pre-fix behaviour restored');
  await db.exec(UP('20261213010000_employer_shutdown'));
  assert.equal((await rows(Q,`select id from public.listings where id='${job}'`)).length,0,'reapplies cleanly');
});

test('R-15: listings closed by a suspension stay closed after reinstatement; only their owner can republish them, one by one', async t => {
  const { db, as, deny, rows, listing } = await world();
  t.after(() => db.close());
  const desk = await listing(P, 'marketplace', 'Desk lamp');
  const room = await listing(P, 'housing', 'Bright room');
  const job = await activity(as, P, 'job');
  await db.exec(`update public.listings set review_status = 'approved', reviewed_at = now() where id = '${job}'`);
  const closedBefore = await listing(P, 'marketplace', 'Old chair');
  await as(P, `update public.listings set status = 'closed' where id = '${closedBefore}'`);
  const other = await listing(Q, 'marketplace', 'Quinn bike');
  const r = (await as(Q, `select public.report_content('listing','${desk}','spam','QA suspension test') id`)).rows[0].id;
  await as(M, `select public.moderate_report('${r}','suspend_user','Repeated spam listings.')`);
  const state = async () => Object.fromEntries((await db.query(`select id, status::text s, review_status rs from public.listings where owner_id = '${P}'`)).rows.map(x => [x.id, `${x.s}/${x.rs}`]));
  // Suspension closed every open listing; the record holds exactly those, not the one P had closed himself.
  assert.deepEqual((await db.query(`select listing_id from private.suspension_closed_listings order by listing_id`)).rows.map(x => x.listing_id).sort(), [desk, room, job].sort());
  // While suspended: nothing can be republished and nothing is offered.
  assert.deepEqual(await rows(P, `select * from public.my_republishable_listings()`), []);
  await deny(P, `select public.republish_listing_after_suspension('${desk}')`);
  await as(M, `select public.lift_suspension('${P}', 'Appeal accepted after review.')`);
  // Reinstated: still closed; the notice says so; the explanation exists in German.
  assert.ok(Object.values(await state()).every(v => v.startsWith('closed')));
  const notice = (await rows(P, `select message from public.moderation_notices where kind = 'suspension_lifted'`))[0].message;
  assert.equal(notice, 'Your GISMATE account suspension was lifted. Appeal accepted after review. Listings closed during the suspension stay closed. You can republish each one from your account page.');
  assert.deepEqual((await rows(P, `select * from public.my_republishable_listings() id`)).map(x => x.id).sort(), [desk, room, job].sort());
  // Refusals: someone else's listing, a listing P closed himself, a direct status update, a stranger, signed out, the table itself.
  await deny(Q, `select public.republish_listing_after_suspension('${desk}')`);
  await deny(P, `select public.republish_listing_after_suspension('${closedBefore}')`);
  await deny(P, `select public.republish_listing_after_suspension('${other}')`);
  await deny(P, `update public.listings set status = 'active' where id = '${desk}'`);
  await assert.rejects(as(null, `select public.republish_listing_after_suspension('${desk}')`), e => e.code === '42501');
  await assert.rejects(as(P, `select * from private.suspension_closed_listings`), e => e.code === '42501');
  // The marker alone does not help a member: his own session is never the table owner.
  await db.exec(`select set_config('gismate.republish_listing', '${desk}', false)`);
  await deny(P, `update public.listings set status = 'active' where id = '${desk}'`);
  await db.exec(`select set_config('gismate.republish_listing', '', false)`);
  // Republish one by one: marketplace and housing go back online; the job goes back to review.
  await as(P, `select public.republish_listing_after_suspension('${desk}')`);
  await as(P, `select public.republish_listing_after_suspension('${job}')`);
  const s = await state();
  assert.equal(s[desk], 'active/not_required');
  assert.equal(s[job], 'active/pending');
  assert.equal(s[room], 'closed/not_required');
  assert.equal(s[closedBefore], 'closed/not_required');
  // Others see the republished item, not the job awaiting review; a second republish is refused.
  assert.equal((await rows(Q, `select id from public.listings where id in ('${desk}','${job}')`)).map(x => x.id).join(), desk);
  await deny(P, `select public.republish_listing_after_suspension('${desk}')`);
  assert.deepEqual((await rows(P, `select * from public.my_republishable_listings() id`)).map(x => x.id), [room]);
  // A notice without suspension-closed listings carries no extra sentence.
  const r2 = (await as(P, `select public.report_content('listing','${other}','spam','QA second test') id`)).rows[0].id;
  await as(M, `select public.moderate_report('${r2}','suspend_user','Second suspension test.')`);
  await db.exec(`delete from private.suspension_closed_listings where owner_id = '${Q}'`);
  await as(M, `select public.lift_suspension('${Q}', 'Second appeal accepted.')`);
  assert.equal((await rows(Q, `select message from public.moderation_notices where kind = 'suspension_lifted'`))[0].message,
    'Your GISMATE account suspension was lifted. Second appeal accepted.');
});

test('R-15: an employer vacancy closed by a suspension is never republished through the member path; rollback restores the reviewed functions', async t => {
  const { db, as, deny } = await world();
  t.after(() => db.close());
  const item = await activity(as, P, 'job');
  // Model an approved employer's vacancy closed during a suspension (set up directly, as the service would).
  await db.exec(`insert into private.employer_requests(applicant, company, domain, state) values ('${P}','QA Employer','example.test','approved');
    insert into private.employer_jobs(listing_id, request_id) select '${item}', request_id from private.employer_requests where applicant = '${P}';
    insert into public.account_suspensions(user_id, reason) values ('${P}', 'Suspended for this test.');
    update public.listings set status = 'closed' where id = '${item}';`);
  // Closed while suspended, yet not recorded: employer vacancies return through employer review only.
  assert.equal((await db.query(`select count(*)::int n from private.suspension_closed_listings where listing_id = '${item}'`)).rows[0].n, 0);
  // Even a record written by mistake is refused by the function's own check.
  await db.exec(`delete from public.account_suspensions where user_id = '${P}';
    insert into private.suspension_closed_listings(listing_id, owner_id) values ('${item}','${P}');`);
  assert.equal((await db.query(`select count(*)::int n from private.employer_jobs where listing_id = '${item}'`)).rows[0].n, 1);
  await deny(P, `select public.republish_listing_after_suspension('${item}')`);
  assert.equal((await db.query(`select status::text s from public.listings where id = '${item}'`)).rows[0].s, 'closed');
  const md5 = async f => (await db.query(`select md5(prosrc) m from pg_proc where oid = '${f}'::regprocedure`)).rows[0].m;
  await db.exec(readFileSync(new URL('../supabase/rollback/20261221090000_republish_after_suspension.down.sql', import.meta.url), 'utf8'));
  assert.equal(await md5('private.enforce_listing_integrity()'), 'cebb5e1181b149faab2149cb09111797');
  assert.equal(await md5('public.lift_suspension(uuid,text)'), '4a1e447bd73ef185cb4b506426e6d5b9');
  assert.equal(await md5('public.moderate_report(uuid,text,text)'), '3907d80573f7a3c69b637d14a4446422');
  assert.equal((await db.query(`select to_regclass('private.suspension_closed_listings') t`)).rows[0].t, null);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261221090000_republish_after_suspension.sql', import.meta.url), 'utf8'));
});

test('R-15: explicit takedowns cannot be republished, even if suspension closed the item first', async t => {
  const { db, as, deny, rows, listing } = await world();
  t.after(() => db.close());
  const removed = await listing(P, 'marketplace', 'QA removed item');
  const eligible = await listing(P, 'marketplace', 'QA eligible item');
  const suspension = (await as(Q, `select public.report_content('listing','${removed}','spam','QA suspension test') id`)).rows[0].id;
  const takedown = (await as(S2, `select public.report_content('listing','${removed}','spam','QA removal test') id`)).rows[0].id;
  await as(M, `select public.moderate_report('${suspension}','suspend_user','Repeated spam listings.')`);
  assert.equal((await db.query(`select count(*)::int n from private.suspension_closed_listings where listing_id = '${removed}'`)).rows[0].n, 1);
  await as(M, `select public.moderate_report('${takedown}','remove_content','Independent content removal.')`);
  await as(M, `select public.lift_suspension('${P}', 'Appeal accepted after review.')`);
  assert.deepEqual((await rows(P, 'select * from public.my_republishable_listings() id')).map(x => x.id), [eligible]);
  await deny(P, `select public.republish_listing_after_suspension('${removed}')`);
  await as(P, `select public.republish_listing_after_suspension('${eligible}')`);
  assert.equal((await db.query(`select status::text s from public.listings where id = '${removed}'`)).rows[0].s, 'closed');
});

test('R-15: a privileged close during suspension creates no eligibility; absent reopen marker fails closed', async t => {
  const { db, as, deny, listing } = await world();
  t.after(() => db.close());
  const item = await listing(P, 'marketplace', 'QA independent closure');
  await db.exec(`select set_config('request.jwt.claim.sub', '', false);
    insert into public.account_suspensions(user_id,reason) values ('${P}','QA simulated suspension');
    update public.listings set status = 'closed' where id = '${item}';`);
  assert.equal((await db.query(`select count(*)::int n from private.suspension_closed_listings where listing_id = '${item}'`)).rows[0].n, 0);
  await as(M, `select public.lift_suspension('${P}', 'Appeal accepted after review.')`);
  await deny(P, `select public.republish_listing_after_suspension('${item}')`);
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', '${P}', false)`);
    // Privileged owner context, but no transaction-local marker has ever been set.
    assert.equal((await db.query("select current_setting('gismate.republish_listing',true) s")).rows[0].s, null);
    await assert.rejects(db.exec(`update public.listings set status = 'active' where id = '${item}'`), e => e.code === '42501');
  } finally { await db.exec("select set_config('request.jwt.claim.sub', '', false)"); }
});

// 20261222090000_job_sources (reviews of #145 and #151): provenance is affirmative ('member' recorded at
// creation, 'employer' when a vacancy row is created) and immutable; legacy jobs are 'unknown'; the
// rollback keeps the ledger; a false verification, a deleted request or a lost ledger never yields
// 'community'; only visible job listings are answered; bounded.
const jobSourcesSql = () => readFileSync(new URL('../supabase/migrations/20261222090000_job_sources.sql', import.meta.url), 'utf8');
const jobSourcesDown = () => readFileSync(new URL('../supabase/rollback/20261222090000_job_sources.down.sql', import.meta.url), 'utf8');
test('U-15: job_sources tells employer vacancies, community jobs and unconfirmable ones apart', async t => {
  const { db, rows, deny, as } = await world();
  t.after(() => db.close());
  await db.exec(openEmployerTrial);
  await db.exec(`update auth.users set email='member@work.example' where id='${P}'`);
  const rid = (await rows(P, "select public.request_employer_review('Test Employer','work.example') id"))[0].id;
  await as(ADM, `select public.decide_employer('${rid}','approved')`);
  const vacancy = (await rows(P, `select public.submit_employer_job('${rid}','members','Research assistant','Berlin','Lab','EUR 20/hour','onsite') id`))[0].id;
  const pendingVacancy = (await rows(P, `select public.submit_employer_job('${rid}','members','Second vacancy','Berlin','Lab','EUR 20/hour','onsite') id`))[0].id;
  await as(M, `select public.review_student_activity('${vacancy}','approve','Employer and pay checked.')`);
  // The employer's own member-route job is a community post: it never went through employer review.
  const studentRoute = (await rows(P, `select public.publish_student_activity('job','Tutor','Köln','x','{"company_name":"Test Employer","compensation_text":"EUR 15/hour","workplace_mode":"hybrid"}') id`))[0].id;
  const community = (await rows(Q, `select public.publish_student_activity('job','Babysitting','Köln','x','{"company_name":"Family","compensation_text":"EUR 14/hour","workplace_mode":"onsite"}') id`))[0].id;
  for (const j of [studentRoute, community]) await as(M, `select public.review_student_activity('${j}','approve','Checked by moderation.')`);
  const origin = async id => (await db.query(`select origin from private.listing_origin where listing_id='${id}'`)).rows[0]?.origin ?? null;
  assert.deepEqual([await origin(vacancy), await origin(pendingVacancy), await origin(studentRoute), await origin(community)], ['employer', 'employer', 'member', 'member']);
  const unknown = '00000000-0000-4000-8000-0000000000ff';
  const call = ids => `select listing_id::text id, source from public.job_sources(array[${ids.map(i => `'${i}'`).join(',')}]::uuid[]) order by 1`;
  const map = async (who, ids) => Object.fromEntries((await rows(who, call(ids))).map(r => [r.id, r.source]));
  assert.deepEqual(await map(Q, [vacancy, pendingVacancy, studentRoute, community, unknown, vacancy]),
    { [vacancy]: 'employer', [studentRoute]: 'community', [community]: 'community' });
  assert.equal((await rows(Q, `select public.is_employer_job('${vacancy}') ok`))[0].ok, true);

  // Feature off: the vacancy is unconfirmable, not community; community stays community.
  await db.exec('delete from private.employer_window');
  assert.deepEqual(await map(Q, [vacancy, community]), { [vacancy]: 'unavailable', [community]: 'community' });
  await db.exec(openEmployerTrial);

  // Provenance is immutable: no downgrade, no member->unknown, no relabel by anyone (owner included).
  await assert.rejects(db.query(`update private.listing_origin set origin='member' where listing_id='${vacancy}'`), e => e.code === '42501');
  await assert.rejects(db.query(`update private.listing_origin set origin='unknown' where listing_id='${community}'`), e => e.code === '42501');
  await deny(Q, 'select * from private.listing_origin');
  await deny(P, `update private.listing_origin set origin='member' where listing_id='${vacancy}'`);
  await deny(P, `insert into private.listing_origin(listing_id, origin) values ('${unknown}','member')`);

  // Rollback keeps the ledger; while rolled back the RPC is gone, recording continues.
  await db.exec(jobSourcesDown());
  assert.equal((await db.query("select to_regprocedure('public.job_sources(uuid[])') f")).rows[0].f, null);
  assert.equal(await origin(vacancy), 'employer');
  const duringRollback = (await rows(Q, `select public.publish_student_activity('job','Nachhilfe','Köln','x','{"company_name":"Quinn Nachhilfe","compensation_text":"EUR 15/hour","workplace_mode":"onsite"}') id`))[0].id;
  await as(M, `select public.review_student_activity('${duringRollback}','approve','Checked by moderation.')`);
  assert.equal(await origin(duringRollback), 'member');
  // The worst case the review named: the vacancy's employer request is deleted while rolled back
  // (its employer_jobs row cascades away), the vacancy stays active, then the migration is reapplied.
  // (The integrity trigger refuses to reactivate a revoked employer's vacancy, so the request goes first.)
  await db.exec(`delete from private.employer_requests where request_id='${rid}';
    update public.listings set status='active', review_status='approved' where id='${vacancy}'`);
  assert.equal((await db.query(`select count(*)::int n from private.employer_jobs where listing_id='${vacancy}'`)).rows[0].n, 0);
  await db.exec(jobSourcesSql());
  assert.equal(await origin(vacancy), 'employer');
  assert.deepEqual(await map(Q, [vacancy, duringRollback, community]), { [vacancy]: 'unavailable', [duringRollback]: 'community', [community]: 'community' });

  // Legacy job from before the migration (no ledger row): 'unknown', shown as unavailable, never community.
  // Even after the separate destructive ledger removal, a reapply never yields community.
  const legacy = (await rows(Q, `select public.publish_student_activity('job','Alt','Köln','x','{"company_name":"Altbau GmbH","compensation_text":"EUR 13/hour","workplace_mode":"onsite"}') id`))[0].id;
  await as(M, `select public.review_student_activity('${legacy}','approve','Checked by moderation.')`);
  await db.exec(`drop trigger listing_origin_immutable on private.listing_origin; delete from private.listing_origin where listing_id='${legacy}'`);
  await db.exec(jobSourcesSql());
  assert.equal(await origin(legacy), 'unknown');
  assert.deepEqual(await map(Q, [legacy]), { [legacy]: 'unavailable' });
  await db.exec(`drop trigger listings_record_job_origin on public.listings; drop trigger employer_jobs_record_origin on private.employer_jobs;
    drop table private.listing_origin;`);
  await db.exec(jobSourcesSql());
  assert.deepEqual(await map(Q, [vacancy, community, legacy]), { [vacancy]: 'unavailable', [community]: 'unavailable', [legacy]: 'unavailable' });

  // A gap in the ledger (a job with no provenance row at all) is unavailable, never community.
  const gap = (await rows(Q, `select public.publish_student_activity('job','Lücke','Köln','x','{"company_name":"Gap GmbH","compensation_text":"EUR 14/hour","workplace_mode":"onsite"}') id`))[0].id;
  await as(M, `select public.review_student_activity('${gap}','approve','Checked by moderation.')`);
  await db.exec(`delete from private.listing_origin where listing_id='${gap}'`);
  assert.deepEqual(await map(Q, [gap]), { [gap]: 'unavailable' });

  // Closed, or not visible to the caller: no row at all.
  const fresh = (await rows(Q, `select public.publish_student_activity('job','Kellner','Köln','x','{"company_name":"Bar Mitte","compensation_text":"EUR 14/hour","workplace_mode":"onsite"}') id`))[0].id;
  await as(M, `select public.review_student_activity('${fresh}','approve','Checked by moderation.')`);
  assert.deepEqual(await map(S2, [fresh]), { [fresh]: 'community' });
  await db.exec(`update public.listings set status='closed' where id='${fresh}'`);
  assert.deepEqual(await map(S2, [fresh]), {});
  const studentsOnly = (await rows(S1, `select public.publish_student_activity_for_audience('verified_students','job','Student assistant','Köln','x','{"company_name":"Lab","compensation_text":"EUR 15/hour","workplace_mode":"onsite"}') id`))[0].id;
  await as(M, `select public.review_student_activity('${studentsOnly}','approve','Checked by moderation.')`);
  assert.deepEqual(await map(S2, [studentsOnly]), { [studentsOnly]: 'community' });
  assert.deepEqual(await rows(Q, `select id from public.listings where id='${studentsOnly}'`), []);
  assert.deepEqual(await map(Q, [studentsOnly]), {});

  // Callers: visitors refused; unconfirmed and suspended get nothing; more than 24 ids refused.
  await deny(null, call([community]));
  assert.deepEqual(await map(U, [studentsOnly]), {});
  await db.exec(`insert into public.account_suspensions(user_id,reason) values ('${S2}','Suspended for review.')`);
  assert.deepEqual(await map(S2, [studentsOnly]), {});
  await db.exec(`delete from public.account_suspensions where user_id='${S2}'`);
  await deny(Q, call(Array.from({ length: 25 }, (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`)), '22023');
  assert.equal((await rows(Q, call(Array.from({ length: 24 }, () => community)))).length, 1);

  // Deletion: removing a listing (as account deletion does) removes its provenance row too.
  await db.exec(`delete from public.listings where id='${studentsOnly}'`);
  assert.equal(await origin(studentsOnly), null);
  // Account deletion (auth user removed): the member's jobs and their provenance rows go with it.
  const qJobs = (await db.query(`select id from public.listings where owner_id='${Q}' and kind='job'`)).rows.map(r => r.id);
  assert.ok(qJobs.length >= 3);
  await db.exec(`delete from auth.users where id='${Q}'`);
  assert.equal((await db.query(`select count(*)::int n from private.listing_origin where listing_id = any($1::uuid[])`, [qJobs])).rows[0].n, 0);
});
