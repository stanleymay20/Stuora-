// Who may use each privileged function the API serves? Every SECURITY DEFINER function that members can
// execute bypasses row security, so its own checks (or the triggers behind it) are the only protection.
//
// The matrix below is complete: every such function in the catalogue, for every role, with its exact result.
// A result is one of
//   42501, 22023, P0001 …  refused with exactly this SQLSTATE, and nothing in the database changed
//   read                   returned data, nothing changed except rate counters
//   true / false / null    a yes-or-no answer, nothing changed
//   done                   changed something, and the function's own proof query turned from false to true
// Any other SQL error, an unexpected change, or a "success" without its proof fails the test.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

const r12 = (folder, end) => readFileSync(new URL(`../supabase/${folder}/20261220040000_keep_verified_group_history${end}.sql`, import.meta.url), 'utf8');
const r09 = (folder, end) => readFileSync(new URL(`../supabase/${folder}/20261220030000_suspended_group_owner${end}.sql`, import.meta.url), 'utf8');

const dir = new URL('../supabase/migrations/', import.meta.url);
const id = (kind, n) => `0000000${kind}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const WHO = { normal: 1, suspended: 2, unconfirmed: 3, outsider: 4, moderator: 5, suspendedModerator: 6, admin: 7, employer: 8, verified: 9 };
const ROLES = ['visitor', 'normal', 'suspended', 'unconfirmed', 'moderator', 'suspendedModerator', 'admin', 'employer', 'verified'];
const user = w => id(1, WHO[w] ?? 0), listing = w => id(2, WHO[w]), group = w => id(3, WHO[w]), talk = w => id(4, WHO[w]), file = w => id(6, 90 + WHO[w]), said = w => id(7, WHO[w]), affiliation = w => id(6, WHO[w]), pending = w => id(8, WHO[w]), emptyGroup = w => id(3, 50 + WHO[w]);
// Only the verified student's university address lies on a domain that grants student status.
const uniMail = w => w === 'verified' ? 'verified@uni-verified.test' : `${w.toLowerCase()}@uni.test`;
const closedListing = w => id('a', WHO[w]);
const email = w => `${w.toLowerCase()}@example.test`, report = id(5, 1), request = id(9, 1), openTrip = id(8, 99), employerJob = id(8, 98);
const q = v => v === null ? 'null' : typeof v === 'boolean' || typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
const job = JSON.stringify({ company_name: 'Test GmbH', compensation_text: '15 EUR/h', workplace_mode: 'onsite' }), why = 'Reason of more than ten letters';
const has = (table, where) => `exists (select 1 from ${table} where ${where})`;

// args(o): o owns what the call names. proof(w, o): true only once the change by w has really happened.
const FN = {
  // members
  can_read_student_group_files: { args: o => [group(o)] },
  close_student_activity: { args: o => [pending(o)], proof: (w, o) => has('public.listings', `id='${pending(o)}' and status='closed'`) },
  confirm_institution_email: { args: () => ['12345678'], proof: w => has('public.student_affiliations', `user_id='${user(w)}' and domain='code.test' and grants_student and revoked_at is null`) },
  conversation_safety_state: { args: o => [talk(o)] },
  create_student_group: { args: () => ['Lerngruppe', 'Text', 'Berlin', 'Study'], proof: w => `${has('public.student_groups g', `g.owner_id='${user(w)}' and g.name='Lerngruppe' and ${has('public.student_group_members m', `m.group_id=g.id and m.user_id=g.owner_id`)}`)}` },
  delete_student_group_file: { args: o => [file(o)], proof: (w, o) => `not ${has('public.student_group_files', `id='${file(o)}'`)} and ${has('private.student_group_file_cleanup', `object_path like '%${file(o)}%'`)}` },
  employer_requests: { args: () => [false] },
  export_my_data: { args: () => [] },
  is_employer_job: { args: () => [employerJob] },
  job_sources: { args: () => [`{${employerJob}}`] },
  my_student_verification: { args: () => [] },
  my_republishable_listings: { args: () => [] },
  republish_listing_after_suspension: { args: o => [closedListing(o)], proof: (w, o) => `${has('public.listings', `id='${closedListing(o)}' and status='active'`)} and not ${has('private.suspension_closed_listings', `listing_id='${closedListing(o)}'`)}` },
  publish_student_activity: { args: () => ['job', 'Kellner gesucht', 'Berlin', 'Text', job], proof: w => has('public.listings l join public.job_details d on d.listing_id=l.id', `l.owner_id='${user(w)}' and l.title='Kellner gesucht' and l.review_status='pending'`) },
  remove_student_affiliation: { args: o => [affiliation(o)], proof: (w, o) => has('public.student_affiliations', `id='${affiliation(o)}' and revoked_at is not null`) },
  report_content: { args: o => ['message', said(o), 'spam', 'Neue Meldung'], proof: (w, o) => has('public.reports', `reporter_id='${user(w)}' and message_id='${said(o)}' and details='Neue Meldung'`) },
  request_employer_review: { args: () => ['Neue GmbH', 'example.test'], proof: w => has('private.employer_requests', `applicant='${user(w)}' and company='Neue GmbH' and state='pending'`) },
  request_institution: { args: () => ['Neue Hochschule', 'neu.example', 'DE', null], proof: w => has('public.institution_requests', `requester_id='${user(w)}' and email_domain='neu.example' and status='pending'`) },
  require_external_student: { args: () => [] },
  send_student_group_message: { args: o => [group(o), 'Neue Nachricht'], proof: (w, o) => has('public.student_group_messages', `group_id='${group(o)}' and author_id='${user(w)}' and body='Neue Nachricht'`) },
  set_conversation_block: { args: o => [talk(o), true], proof: w => has('public.user_blocks', `blocker_id='${user(w)}'`) },
  set_listing_audience: { args: o => [listing(o), 'members'], proof: (w, o) => has('public.listings', `id='${listing(o)}' and audience='members'`) },
  set_profile_discovery: { args: () => [true], proof: w => has('public.profiles', `id='${user(w)}' and is_discoverable and discoverable_consented_at is not null`) },
  set_profile_discovery_audience: { args: () => ['members'], proof: w => has('public.profiles', `id='${user(w)}' and discovery_audience='members'`) },
  set_student_group_audience: { args: o => [emptyGroup(o), 'members'], proof: (w, o) => has('public.student_groups', `id='${emptyGroup(o)}' and audience='members'`) },
  student_activity_response: { args: () => [openTrip, 'join', ''], proof: w => has('public.trip_participants', `user_id='${user(w)}'`) },
  submit_employer_job: { args: () => [request, 'members', 'Koch gesucht', 'Berlin', 'Text', '15 EUR/h', 'onsite'], proof: w => has('private.employer_jobs j join public.listings l on l.id=j.listing_id', `l.owner_id='${user(w)}' and l.title='Koch gesucht'`) },
  // moderators
  moderation_queue: { args: () => ['open', 10] },
  list_pending_student_activities: { args: () => [] },
  moderate_report: { args: () => [report, 'suspend_user', why], proof: () => `${has('public.account_suspensions', `user_id='${user('outsider')}'`)} and ${has('public.reports', `id='${report}' and status='actioned'`)}` },
  lift_suspension: { args: () => [user('suspended'), why], proof: () => `not ${has('public.account_suspensions', `user_id='${user('suspended')}'`)}` },
  review_student_activity: { args: () => [pending('outsider'), 'approve', why], proof: () => has('public.listings', `id='${pending('outsider')}' and review_status='approved'`) },
  // administrators
  admin_find_student_affiliations: { args: () => ['uni.test'] },
  admin_list_institution_requests: { args: () => [] },
  admin_review_institution_request: { args: () => [id(9, 2), 'approve', 'Reason text', 'students', false], proof: () => `${has('public.institution_requests', `id='${id(9, 2)}' and status='approved'`)} and ${has('public.institution_email_domains', `domain='uni2.example' and policy='students' and active`)}` },
  admin_revoke_student_affiliation: { args: () => [affiliation('outsider'), 'Reason text'], proof: () => has('public.student_affiliations', `id='${affiliation('outsider')}' and revoked_by_admin`) },
  admin_upsert_institution_domain: { args: () => ['Uni', 'DE', null, 'uni3.example', 'students', false, true], proof: () => has('public.institution_email_domains', `domain='uni3.example' and active`) },
  decide_employer: { args: () => [request, 'revoked'], proof: () => has('private.employer_requests', `request_id='${request}' and state='revoked'`) },
  // everyone
  am_i_moderator: { args: () => [] }, am_i_platform_admin: { args: () => [] },
};
let db, fns;

before(async () => {
  db = new PGlite();
  await db.exec(readFileSync(new URL('../scripts/backup/supabase-shim.sql', import.meta.url), 'utf8'));
  await db.exec('alter table auth.users add column is_anonymous boolean default false');
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'));
  await db.exec('set session_replication_role = replica');
  const institution = (await db.query(`insert into public.institutions(name,country_code) values ('Test-Hochschule','DE') returning id`)).rows[0].id;
  for (const w of Object.keys(WHO)) {
    const u = user(w);
    await db.query('insert into auth.users(id,email,email_confirmed_at) values ($1,$2,$3)', [u, email(w), w === 'unconfirmed' ? null : new Date()]);
    await db.query(`insert into public.profiles(id,display_name,city,discovery_audience) values ($1,'Name','Berlin','verified_students')`, [u]);
    await db.query(`insert into public.listings(id,owner_id,kind,status,title,city,price_cents,review_status,audience) values ($1,$2,'marketplace','active','Titel','Berlin',100,'not_required','verified_students')`, [listing(w), u]);
    await db.query(`insert into public.marketplace_details(listing_id,item_condition) values ($1,'good')`, [listing(w)]);
    await db.query(`insert into public.listings(id,owner_id,kind,status,title,city,price_cents,review_status,audience) values ($1,$2,'trip','active','Reise','Berlin',0,'pending','members')`, [pending(w), u]);
    await db.query(`insert into public.student_groups(id,owner_id,name,description,city,topic,audience) values ($1,$2,'Name','Text','Berlin','Study','verified_students')`, [group(w), u]);
    await db.query(`insert into public.student_group_members(group_id,user_id) values ($1,$2)`, [group(w), u]);
    await db.query(`insert into public.conversations(id,creator_id,title) values ($1,$2,'Titel')`, [talk(w), u]);
    await db.query(`insert into public.conversation_members(conversation_id,user_id) values ($1,$2),($1,$3)`, [talk(w), u, w === 'employer' ? user('normal') : user('employer')]);
    await db.query(`insert into public.messages(id,conversation_id,sender_id,body) values ($1,$2,$3,'Text')`, [said(w), talk(w), w === 'employer' ? user('normal') : user('employer')]);
    await db.query(`insert into public.student_affiliations(id,user_id,institution_id,email,domain,grants_student,expires_at) values ($1,$2,$3,$4,split_part($4,'@',2),true,now()+interval '1 year')`, [affiliation(w), u, institution, uniMail(w)]);
    await db.query(`insert into public.student_groups(id,owner_id,name,description,city,topic,audience) values ($1,$2,'Leer','Text','Berlin','Study','verified_students')`, [emptyGroup(w), u]);
    await db.query(`insert into public.student_group_members(group_id,user_id) values ($1,$2)`, [emptyGroup(w), u]);
    // A listing that a past suspension closed (R-15): only its owner may republish it.
    await db.query(`insert into public.listings(id,owner_id,kind,status,title,city,price_cents,review_status,audience) values ($1,$2,'marketplace','closed','Alt','Berlin',100,'not_required','members')`, [closedListing(w), u]);
    await db.query(`insert into public.marketplace_details(listing_id,item_condition) values ($1,'good')`, [closedListing(w)]);
    await db.query(`insert into private.suspension_closed_listings(listing_id,owner_id) values ($1,$2)`, [closedListing(w), u]);
    await db.query(`insert into public.student_group_files(id,group_id,uploader_id,original_name,object_path,media_type,size_bytes) values ($1::uuid,$2::uuid,$3,'skript.pdf',$2::uuid||'/'||$1::uuid||'.pdf','application/pdf',50)`, [file(w), group(w), u]);
    await db.query(`insert into private.institution_email_challenges(user_id,institution_id,email,domain,policy,code_salt,code_hash,expires_at) values ($1,$2,$3,'code.test','students','salz-salz-salz-salz',encode(sha256(convert_to('salz-salz-salz-salz:12345678','UTF8')),'hex'),now()+interval '10 minutes')`, [u, institution, `${w.toLowerCase()}@code.test`]);
  }
  await db.query(`insert into public.listings(id,owner_id,kind,status,title,city,price_cents,review_status,audience) values ($1,$2,'trip','active','Reise','Berlin',0,'approved','members')`, [openTrip, user('outsider')]);
  await db.query(`insert into public.trip_details(listing_id,destination,starts_at,ends_at,capacity) values ($1,'Prag','2031-05-01','2031-05-03',4)`, [openTrip]);
  await db.query(`insert into public.institution_email_domains(domain,institution_id,policy) values ('code.test',$1,'students'),('uni-verified.test',$1,'students')`, [institution]);
  await db.query(`insert into public.moderators(user_id) values ($1),($2)`, [user('moderator'), user('suspendedModerator')]);
  await db.query(`insert into private.platform_admins(user_id) values ($1)`, [user('admin')]);
  for (const w of ['suspended', 'suspendedModerator']) await db.query(`insert into public.account_suspensions(user_id,reason) values ($1,'Suspended for this test.')`, [user(w)]);
  await db.query(`insert into public.reports(id,reporter_id,reported_user_id,reason,details,content_snapshot) values ($1,$2,$3,'spam','Text','Text')`, [report, user('employer'), user('outsider')]);
  await db.query(`insert into public.institution_requests(id,requester_id,institution_name,email_domain) values ($1,$2,'Uni','uni2.example')`, [id(9, 2), user('employer')]);
  await db.exec("insert into private.employer_window(ends_at) values(statement_timestamp()+interval '1 hour')");
  await db.query(`insert into private.employer_requests(request_id,applicant,company,domain,state) values ($1,$2,'Test GmbH','example.test','approved')`, [request, user('employer')]);
  await db.query(`insert into public.listings(id,owner_id,kind,status,title,city,price_cents,review_status,audience) values ($1,$2,'job','active','Job','Berlin',0,'approved','members')`, [employerJob, user('employer')]);
  await db.query(`insert into public.job_details(listing_id,company_name,compensation_text,workplace_mode) values ($1,'Test GmbH','15 EUR/h','onsite')`, [employerJob]);
  await db.query('insert into private.employer_jobs values ($1,$2)', [employerJob, request]);
  await db.exec('set session_replication_role = origin');
  // One hash per table, so that any change anywhere is noticed. Rate counters are listed separately.
  await db.exec(`create function public.test_tables() returns jsonb language plpgsql as $$ declare r record; h text; o jsonb := '{}'; begin
    for r in select c.oid::regclass::text t from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='r' and (n.nspname in ('public','private') or c.oid='auth.users'::regclass) loop
      execute format('select md5(coalesce(string_agg(x::text, chr(10) order by x::text), %L)) from %s x', '', r.t) into h; o := o || jsonb_build_object(r.t, h); end loop; return o; end $$; revoke all on function public.test_tables() from public`);
  fns = (await db.query(`select p.proname name from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and has_function_privilege('authenticated',p.oid,'execute') order by 1`)).rows.map(r => r.name);
});
after(() => db.close());

const COUNTERS = ['private.student_group_action_limits', 'private.action_limits', 'private.service_request_windows'];
/** Calls fn as role w on o's things, measures what happened, and rolls everything back. */
async function attempt(w, fn, o = w) {
  const { args, proof } = FN[fn]; const tables = async () => (await db.query('select public.test_tables() t')).rows[0].t;
  const proven = async () => proof ? (await db.query(`select (${proof(w, o)}) p`)).rows[0].p : null;
  await db.exec('begin');
  try {
    const before = await tables(); assert.notEqual(await proven(), true, `${fn}: the proof is already true, so it proves nothing`);
    await db.exec('savepoint s'); let code = null, message = '', value;
    try {
      if (w !== 'visitor') await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [user(w)]);
      await db.exec(`set local role ${w === 'visitor' ? 'anon' : 'authenticated'}`);
      value = (await db.query(`select to_json(r) a from public.${fn}(${args(o).map(q).join(', ')}) r`)).rows.map(r => r.a);
      await db.exec('reset role');
    } catch (e) { ({ code, message } = e); await db.exec('rollback to savepoint s'); }
    const after = await tables(), changed = Object.keys(after).filter(t => after[t] !== before[t]), real = changed.filter(t => !COUNTERS.includes(t)), done = await proven();
    let result;
    if (code) { result = code; assert.deepEqual(changed, [], `${fn} as ${w}: refused but changed something`); }
    else if (real.length) result = done === true ? 'done' : `CHANGED WITHOUT PROOF ${real}`;
    else if (done === true) result = 'PROOF WITHOUT CHANGE';
    else result = value.length === 1 && typeof value[0] === 'boolean' ? String(value[0]) : value.length === 1 && value[0] === null ? 'null' : proof ? `NOTHING HAPPENED ${JSON.stringify(value).slice(0, 80)}` : 'read';
    return { result, code, message, value, changed: real };
  } finally { await db.exec('rollback'); }
}

// Each role on its own things. Order: visitor, member, suspended, unconfirmed, moderator, suspended moderator,
// administrator, approved employer, verified student. Reviewed 20 Dec 2026: suspended and unconfirmed accounts keep what data
// protection gives them (read and export their data, remove their verification, delete their files, block
// someone, narrow their own profile).
const MATRIX = {
  can_read_student_group_files: '42501 true true false true true true true true',
  close_student_activity: '42501 done 42501 42501 done 42501 done done done',
  confirm_institution_email: '42501 done 42501 done done 42501 done done done',
  conversation_safety_state: '42501 read read read read read read read read',
  create_student_group: '42501 done 42501 42501 done 42501 done done done',
  delete_student_group_file: '42501 done done done done done done done done',
  employer_requests: '42501 read 42501 42501 read 42501 read read read',
  export_my_data: '42501 read read read read read read read read',
  is_employer_job: '42501 true false false true false true true true',
  job_sources: '42501 read read read read read read read read',
  my_student_verification: '42501 read read read read read read read read',
  my_republishable_listings: '42501 read read read read read read read read',
  republish_listing_after_suspension: '42501 done 42501 42501 done 42501 done done done',
  publish_student_activity: '42501 done 42501 42501 done 42501 done done done',
  remove_student_affiliation: '42501 done done done done done done done done',
  report_content: '42501 done 42501 42501 done 42501 done done done',
  request_employer_review: '42501 done 42501 42501 done 42501 done 42501 done',
  request_institution: '42501 done 42501 done done 42501 done done done',
  require_external_student: '42501 null 42501 42501 null 42501 null null null',
  send_student_group_message: '42501 done 42501 42501 done 42501 done done done',
  set_conversation_block: '42501 done done done done done done done done',
  set_listing_audience: '42501 done done 42501 done done done done done',
  set_profile_discovery: '42501 done 42501 42501 done 42501 done done done',
  set_profile_discovery_audience: '42501 done done done done done done done done',
  set_student_group_audience: '42501 done 42501 42501 done 42501 done done done',
  student_activity_response: '42501 done 42501 42501 done 42501 done done done',
  submit_employer_job: '42501 42501 42501 42501 42501 42501 42501 done 42501',
  moderation_queue: '42501 42501 42501 42501 read 42501 42501 42501 42501',
  list_pending_student_activities: '42501 42501 42501 42501 read 42501 42501 42501 42501',
  moderate_report: '42501 42501 42501 42501 done 42501 42501 42501 42501',
  lift_suspension: '42501 42501 42501 42501 done 42501 42501 42501 42501',
  review_student_activity: '42501 42501 42501 42501 done 42501 42501 42501 42501',
  admin_find_student_affiliations: '42501 42501 42501 42501 42501 42501 read 42501 42501',
  admin_list_institution_requests: '42501 42501 42501 42501 42501 42501 read 42501 42501',
  admin_review_institution_request: '42501 42501 42501 42501 42501 42501 done 42501 42501',
  admin_revoke_student_affiliation: '42501 42501 42501 42501 42501 42501 done 42501 42501',
  admin_upsert_institution_domain: '42501 42501 42501 42501 42501 42501 done 42501 42501',
  decide_employer: '42501 42501 42501 42501 42501 42501 done 42501 42501',
  am_i_moderator: '42501 false false false true false false false false',
  am_i_platform_admin: '42501 false false false false false true false false',
};

test('exactly one identity is a verified student, and only through a domain that grants it', async () => {
  const status = (await db.query(`select array_agg(u.email order by u.email) v from auth.users u where private.is_verified_student(u.id)`)).rows[0].v;
  assert.deepEqual(status, [email('verified')]);
  assert.deepEqual([await attempt('verified', 'my_student_verification'), await attempt('normal', 'my_student_verification')].map(r => r.value[0].verified_student), [true, false]);
  // Visible result: only the verified student sees and may join someone else's verified-only group.
  const join = async w => { await db.exec('begin'); try { await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [user(w)]); await db.exec('set local role authenticated');
    return await db.query(`insert into public.student_group_members(group_id,user_id) values ($1,$2)`, [group('outsider'), user(w)]).then(() => 'joined', e => e.code); } finally { await db.exec('rollback'); } };
  assert.deepEqual([await join('verified'), await join('normal')], ['joined', '42501']);
});

test('the matrix covers exactly the privileged functions members can execute', () => {
  assert.deepEqual(fns, Object.keys(FN).sort()); assert.deepEqual(Object.keys(MATRIX).sort(), fns);
});

test('every function gives every role exactly the reviewed result', async () => {
  let cells = 0;
  for (const [fn, row] of Object.entries(MATRIX)) for (const [i, expected] of row.split(' ').entries()) {
    const w = ROLES[i], r = await attempt(w, fn, w === 'visitor' ? 'normal' : w); cells++;
    assert.equal(r.result, expected, `${fn} as ${w}: ${r.message}`);
    // A visitor is stopped by the missing grant, everyone else by the function's own rule, not by a side effect.
    if (r.code) (w === 'visitor' ? assert.match : assert.doesNotMatch)(r.message, /^permission denied/, `${fn} as ${w}`);
  }
  assert.equal(cells, Object.keys(MATRIX).length * ROLES.length);
  // Every function works for at least one role, so no refusal above is just a broken call.
  for (const [fn, row] of Object.entries(MATRIX)) assert.match(row, FN[fn].proof ? /\bdone\b/ : /\b(read|true|null)\b/, `${fn} has no positive control`);
});

// The same call on somebody else's things: refused with this code, or "false", and the record is still there.
const FOREIGN = { can_read_student_group_files: 'false', close_student_activity: '42501', conversation_safety_state: '42501', delete_student_group_file: 'false', remove_student_affiliation: '22023', report_content: '22023', republish_listing_after_suspension: '42501',
  send_student_group_message: '42501', set_conversation_block: '42501', set_listing_audience: '42501', set_student_group_audience: '42501' };
test("nobody can act on someone else's things, staff included, and the records stay unchanged", async () => {
  // Every function whose arguments name an owned object is in the list.
  assert.deepEqual(Object.keys(FN).filter(fn => JSON.stringify(FN[fn].args('normal')) !== JSON.stringify(FN[fn].args('outsider'))).sort(), Object.keys(FOREIGN));
  for (const [fn, expected] of Object.entries(FOREIGN)) for (const w of ['normal', 'suspended', 'unconfirmed', 'moderator', 'admin', 'employer', 'verified']) {
    const r = await attempt(w, fn, 'outsider');
    // The employer account is the other person in everyone's conversation, so two calls are its own right.
    const partner = w === 'employer' && { conversation_safety_state: 'read', set_conversation_block: 'done' }[fn];
    assert.equal(r.result, partner || expected, `${fn} as ${w}`); if (!partner) assert.deepEqual(r.changed, []);
  }
});

test('group files: uploader and group owner can delete an existing file, nobody else', async () => {
  // Uploader is not the group owner here; tests/group-file-intake-security.test.mjs covers former members and Storage.
  const shared = id(6, 80);
  await db.query(`insert into public.student_group_members(group_id,user_id) values ($1,$2),($1,$3)`, [group('outsider'), user('normal'), user('employer')]);
  await db.query(`insert into public.student_group_files(id,group_id,uploader_id,original_name,object_path,media_type,size_bytes) values ($1::uuid,$2::uuid,$3,'notiz.pdf',$2::uuid||'/'||$1::uuid||'.pdf','application/pdf',50)`, [shared, group('outsider'), user('normal')]);
  const row = async () => (await db.query('select * from public.student_group_files where id=$1', [shared])).rows, untouched = await row(); assert.equal(untouched.length, 1);
  const saved = FN.delete_student_group_file; FN.delete_student_group_file = { args: () => [shared], proof: () => `not ${has('public.student_group_files', `id='${shared}'`)}` };
  try {
    for (const [w, expected] of [['employer', 'false'], ['moderator', 'false'], ['admin', 'false'], ['suspended', 'false'], ['visitor', '42501'], ['normal', 'done'], ['outsider', 'done']]) {
      assert.equal((await attempt(w, 'delete_student_group_file')).result, expected, w); assert.deepEqual(await row(), untouched, w);
    }
  } finally { FN.delete_student_group_file = saved; await db.query('delete from public.student_group_files where id=$1', [shared]); await db.query('delete from public.student_group_members where group_id=$1 and user_id<>$2', [group('outsider'), user('outsider')]); }
});

test('export and verification give each account all of its own data and nobody else\'s', async () => {
  for (const w of ['normal', 'suspended', 'unconfirmed', 'employer', 'verified']) {
    const { value: [data] } = await attempt(w, 'export_my_data'), text = JSON.stringify(data);
    assert.deepEqual([data.account.id, data.account.email, data.profile.id], [user(w), email(w), user(w)]);
    for (const [what, mine] of Object.entries({ listing: listing(w), trip: pending(w), group: group(w), conversation: talk(w), verification: uniMail(w) })) assert.ok(text.includes(mine), `${w}: own ${what} is missing from the export`);
    assert.equal(data.employer_request?.company ?? null, w === 'employer' ? 'Test GmbH' : null);
    const { value: [verification] } = await attempt(w, 'my_student_verification');
    assert.deepEqual(verification.affiliations.map(a => [a.id, a.email, a.institution, a.grants_student]), [[affiliation(w), uniMail(w), 'Test-Hochschule', true]]);
    for (const other of Object.keys(WHO).filter(o => o !== w)) for (const theirs of [email(other), uniMail(other), listing(other), group(other), affiliation(other), file(other)])
      assert.ok(!text.includes(theirs) && !JSON.stringify(verification).includes(theirs), `${w} receives ${theirs}`);
  }
});

test('the measuring itself: broken calls, hidden changes and empty successes do not count as results', async () => {
  const run = async (sql, proof) => { await db.exec(sql); FN.test_fn = { args: () => [], proof }; try { return (await attempt('normal', 'test_fn')).result; } finally { delete FN.test_fn; await db.exec('drop function public.test_fn()'); } };
  const fn = (returns, body) => `create function public.test_fn() returns ${returns} language plpgsql security definer set search_path='' as $$ begin ${body} end $$`;
  assert.equal(await run(fn('int', 'return 1/0;')), '22012'); // a crash is its own code, never 42501
  assert.equal(await run(fn('void', 'perform missing_function();')), '42883');
  assert.match(await run(fn('boolean', `update public.profiles set bio='x'; return false;`)), /^CHANGED WITHOUT PROOF/);
  assert.match(await run(fn('text', `return 'ok';`), () => 'false'), /^NOTHING HAPPENED/);
});

test('R-09: after a suspension the owner can no longer rewrite or open his group; everything else still works', async () => {
  const g = w => group(w), member = user('normal');
  const as = async (w, sql) => { await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [user(w)]); await db.exec('set local role authenticated; savepoint a'); try { const r = await db.query(sql); await db.exec('reset role'); return { n: r.affectedRows, rows: r.rows }; } catch (e) { await db.exec('rollback to savepoint a; reset role'); return { code: e.code, message: e.message }; } };
  const tx = async f => { await db.exec('begin'); try { return await f(); } finally { await db.exec('rollback'); } };
  const edits = (w, open = g(w)) => [`update public.student_groups set name='Neuer Name' where id='${g(w)}'`, `update public.student_groups set description='Neuer Text' where id='${g(w)}'`, `select public.set_student_group_audience('${open}','members')`];
  const state = async w => (await db.query('select name, description, audience::text from public.student_groups where id=$1', [g(w)])).rows[0], was = await state('suspended');
  const leak = () => tx(async () => { // a stranger reading old messages of a verified-only group
    await db.exec('set local session_replication_role=replica'); await db.query(`insert into public.student_group_messages(group_id,author_id,body) values ($1,$2,'Nur für Verifizierte')`, [g('suspended'), user('employer')]); await db.exec('set local session_replication_role=origin');
    await as('suspended', edits('suspended')[2]); await as('normal', `insert into public.student_group_members(group_id,user_id) values ('${g('suspended')}','${member}')`);
    return (await as('normal', `select body from public.student_group_messages where group_id='${g('suspended')}'`)).rows.length; });

  for (const [w, message] of [['suspended', /suspended/], ['unconfirmed', /confirmed GISMATE account/]]) for (const sql of edits(w)) await tx(async () => { const r = await as(w, sql); assert.equal(r.code, '42501', `${w}: ${sql}`); assert.match(r.message, message); assert.deepEqual(await state(w), { ...was }); });
  assert.equal(await leak(), 0);
  // Active owners, and what data protection gives a suspended one.
  for (const sql of edits('normal', emptyGroup('normal'))) await tx(async () => assert.equal((await as('normal', sql)).code, undefined, sql));
  await tx(async () => assert.equal((await as('suspended', `delete from public.student_groups where id='${g('suspended')}'`)).n, 1));
  await tx(async () => { await db.query('delete from auth.users where id=$1', [user('suspended')]); assert.equal(await state('suspended'), undefined, 'account deletion still removes the group'); });
  await tx(async () => assert.equal((await db.query(`update public.student_groups set description='x' where id=$1`, [g('suspended')])).affectedRows, 1, 'maintenance without a user'));
  // The moment the suspension is lifted, editing works again.
  await tx(async () => { await as('moderator', `select public.lift_suspension('${user('suspended')}','${why}')`); assert.equal((await as('suspended', edits('suspended')[0])).n, 1); });

  await db.exec(r12('rollback', '.down')); await db.exec(r09('rollback', '.down')); assert.equal(await leak(), 1, 'without the guards the leak is real, so this test can see it');
  await db.exec(r09('migrations', '')); assert.equal(await leak(), 0); await db.exec(r12('migrations', ''));
});

test('R-12: a verified-only group with history stays verified-only, for everyone and every route', async () => {
  const G = group('verified'), stranger = user('normal'), msg = 'Nur für Verifizierte';
  const as = async (w, sql) => { await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [user(w)]); await db.exec('set local role authenticated; savepoint a');
    try { const r = await db.query(sql); await db.exec('reset role'); return { n: r.affectedRows, rows: r.rows }; } catch (e) { await db.exec('rollback to savepoint a; reset role'); return { code: e.code, message: e.message }; } };
  const tx = async f => { await db.exec('begin'); try { return await f(); } finally { await db.exec('rollback'); } };
  const audience = async () => (await db.query('select audience::text a from public.student_groups where id=$1', [G])).rows[0].a;
  const widen = w => as(w, `select public.set_student_group_audience('${G}','members')`);
  const strangerSees = async () => { await as('normal', `insert into public.student_group_members(group_id,user_id) values ('${G}','${stranger}')`);
    return [(await as('normal', `select body from public.student_group_messages where group_id='${G}'`)).rows?.length ?? 0, (await as('normal', `select public.can_read_student_group_files('${G}') ok`)).rows?.[0]?.ok]; };
  const addMessage = async () => { await db.exec('set local session_replication_role=replica'); await db.query(`insert into public.student_group_messages(group_id,author_id,body) values ($1,$2,$3)`, [G, user('verified'), msg]); await db.exec('set local session_replication_role=origin'); };
  const REFUSED = /already has messages, files or members for verified students only/;
  // The verified group of the fixtures has a file. Owner, moderator, administrator: refused by function and directly.
  for (const w of ['verified', 'moderator', 'admin']) await tx(async () => { const r = await widen(w); if (w === 'verified') { assert.equal(r.code, '42501'); assert.match(r.message, REFUSED); } else assert.equal(r.code, '42501'); });
  await tx(async () => { await db.exec('set local role postgres'); await assert.rejects(db.query(`update public.student_groups set audience='members' where id=$1`, [G]), REFUSED); });
  await tx(async () => { assert.equal((await widen('verified')).code, '42501'); assert.equal(await audience(), 'verified_students'); assert.deepEqual(await strangerSees(), [0, false]); });
  // Each kind of history is enough on its own.
  await tx(async () => { await db.query('delete from public.student_group_files where group_id=$1', [G]); await addMessage(); assert.match((await widen('verified')).message, REFUSED); });
  await tx(async () => { await db.query('delete from public.student_group_files where group_id=$1', [G]); await db.query('insert into public.student_group_members(group_id,user_id) values ($1,$2)', [G, user('employer')]); assert.match((await widen('verified')).message, REFUSED); });
  // Allowed: opening a group with no history, narrowing any group, editing text.
  await tx(async () => { await db.query('delete from public.student_group_files where group_id=$1', [G]); assert.equal((await widen('verified')).code, undefined); assert.equal(await audience(), 'members');
    await addMessage(); assert.equal((await as('verified', `select public.set_student_group_audience('${G}','verified_students')`)).code, undefined); assert.equal(await audience(), 'verified_students'); });
  await tx(async () => assert.equal((await as('verified', `update public.student_groups set name='Neu' where id='${G}'`)).n, 1));
  // The test sees the leak without the migration, and the migration can be applied again.
  const inside = sql => sql.replace(/^(begin|commit);$/gm, ''); // the scripts bring their own transaction
  await tx(async () => { await db.exec(inside(r12('rollback', '.down'))); await addMessage(); assert.equal((await widen('verified')).code, undefined); assert.deepEqual(await strangerSees(), [1, true]); });
  await tx(async () => { await db.exec(inside(r12('rollback', '.down'))); await db.exec(inside(r12('migrations', ''))); assert.match((await widen('verified')).message, REFUSED); });
});

if (process.env.EXPLORE) test('explore', async () => {
  for (const fn of Object.keys(FN)) { const r = []; for (const w of ROLES) r.push((await attempt(w, fn, w === 'visitor' ? 'normal' : w)).result); console.log(`  ${fn}: '${r.join(' ')}'`); }
});
