// Who may use each privileged function the API serves? Every SECURITY DEFINER function that members can
// execute bypasses row security, so its own checks (or the triggers behind it) are the only protection.
// Read from the catalogue: a new function fails here until someone has classified it.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

const dir = new URL('../supabase/migrations/', import.meta.url);
const id = (kind, n) => `0000000${kind}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const WHO = { normal: 1, suspended: 2, unconfirmed: 3, outsider: 4, moderator: 5, suspendedModerator: 6, admin: 7, peer: 8 };
const user = w => id(1, WHO[w]), listing = w => id(2, WHO[w]), group = w => id(3, WHO[w]), talk = w => id(4, WHO[w]), said = w => id(7, WHO[w]), affiliation = w => id(6, WHO[w]), pending = w => id(8, WHO[w]), report = id(5, 1), request = id(9, 1);
const q = v => v === null ? 'null' : typeof v === 'boolean' || typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
const trip = JSON.stringify({ destination: 'Prag', departs_at: '2031-05-01T08:00:00Z', returns_at: '2031-05-03T08:00:00Z', capacity: 4 });
const job = JSON.stringify({ company_name: 'Test GmbH', compensation_text: '15 EUR/h', workplace_mode: 'onsite' });

// o = whose things the call names. Each call succeeds for an ordinary member using his own things.
const MEMBER = {
  can_read_student_group_files: o => [group(o)], close_student_activity: o => [pending(o)], confirm_institution_email: () => ['00000000'], conversation_safety_state: o => [talk(o)],
  create_student_group: () => ['Lerngruppe', 'Text', 'Berlin', 'Study'], delete_student_group_file: o => [id(6, 90 + WHO[o])], employer_requests: () => [false], export_my_data: () => [], is_employer_job: o => [listing(o)],
  my_student_verification: () => [], publish_student_activity: () => ['job', 'Kellner gesucht', 'Berlin', 'Text', job], remove_student_affiliation: o => [affiliation(o)], report_content: o => ['message', said(o), 'spam', 'Text'],
  request_employer_review: () => ['Test GmbH', 'example.test'], request_institution: () => ['Neue Hochschule', 'neu.example', 'DE', null], require_external_student: () => [], send_student_group_message: o => [group(o), 'Hallo'],
  set_conversation_block: o => [talk(o), true], set_listing_audience: o => [listing(o), 'members'], set_profile_discovery: () => [true], set_profile_discovery_audience: () => ['members'], set_student_group_audience: o => [group(o), 'members'],
  student_activity_response: () => [id(8, 99), 'state', ''], submit_employer_job: () => [request, 'members', 'Kellner gesucht', 'Berlin', 'Text', '15 EUR/h', 'onsite'],
};
const MODERATOR = { moderation_queue: () => ['open', 10], moderate_report: () => [report, 'dismiss', 'Reason of more than ten letters'], lift_suspension: () => [user('suspended'), 'Reason of more than ten letters'],
  list_pending_student_activities: () => [], review_student_activity: () => [pending('outsider'), 'approve', 'Reason of more than ten letters'] };
const ADMIN = { admin_find_student_affiliations: () => ['example'], admin_list_institution_requests: () => [], admin_review_institution_request: () => [id(9, 2), 'reject', 'Reason text', null, false], admin_revoke_student_affiliation: () => [affiliation('outsider'), 'Reason text'],
  admin_upsert_institution_domain: () => ['Uni', 'DE', null, 'uni.example', 'students', false, true], decide_employer: () => [request, 'revoked'] };
const ANYONE = { am_i_moderator: () => [], am_i_platform_admin: () => [] };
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
    await db.query('insert into auth.users(id,email,email_confirmed_at) values ($1,$2,$3)', [u, `${w.toLowerCase()}@example.test`, w === 'unconfirmed' ? null : new Date()]);
    await db.query(`insert into public.profiles(id,display_name,city) values ($1,'Name','Berlin')`, [u]);
    await db.query(`insert into public.listings(id,owner_id,kind,status,title,city,price_cents,review_status,audience) values ($1,$2,'marketplace','active','Titel','Berlin',100,'not_required','members')`, [listing(w), u]);
    await db.query(`insert into public.listings(id,owner_id,kind,status,title,city,price_cents,review_status,audience) values ($1,$2,'trip','active','Reise','Berlin',0,'pending','members')`, [pending(w), u]);
    await db.query(`insert into public.student_groups(id,owner_id,name,description,city,topic) values ($1,$2,'Name','Text','Berlin','Study')`, [group(w), u]);
    await db.query(`insert into public.student_group_members(group_id,user_id) values ($1,$2)`, [group(w), u]);
    await db.query(`insert into public.conversations(id,creator_id,title) values ($1,$2,'Titel')`, [talk(w), u]);
    await db.query(`insert into public.conversation_members(conversation_id,user_id) values ($1,$2),($1,$3)`, [talk(w), u, w === 'peer' ? user('normal') : user('peer')]);
    await db.query(`insert into public.messages(id,conversation_id,sender_id,body) values ($1,$2,$3,'Text')`, [said(w), talk(w), w === 'peer' ? user('normal') : user('peer')]);
    await db.query(`insert into public.student_affiliations(id,user_id,institution_id,email,domain,grants_student,expires_at) values ($1,$2,$3,$4,'uni.test',true,now()+interval '1 year')`, [affiliation(w), u, institution, `${w.toLowerCase()}@uni.test`]);
  }
  await db.query(`insert into public.listings(id,owner_id,kind,status,title,city,price_cents,review_status,audience) values ($1,$2,'trip','active','Reise','Berlin',0,'approved','members')`, [id(8, 99), user('peer')]);
  await db.query(`insert into public.moderators(user_id) values ($1),($2)`, [user('moderator'), user('suspendedModerator')]);
  await db.query(`insert into private.platform_admins(user_id) values ($1)`, [user('admin')]);
  for (const w of ['suspended', 'suspendedModerator']) await db.query(`insert into public.account_suspensions(user_id,reason) values ($1,'Suspended for this test.')`, [user(w)]);
  await db.query(`insert into public.reports(id,reporter_id,reported_user_id,reason,details,content_snapshot) values ($1,$2,$3,'spam','Text','Text')`, [report, user('peer'), user('outsider')]);
  await db.query(`insert into public.institution_requests(id,requester_id,institution_name,email_domain) values ($1,$2,'Uni','uni2.example')`, [id(9, 2), user('peer')]);
  await db.exec("insert into private.employer_window(ends_at) values(statement_timestamp()+interval '1 hour')");
  await db.query(`insert into private.employer_requests(request_id,applicant,company,domain,state) values ($1,$2,'Test GmbH','example.test','approved')`, [request, user('peer')]);
  await db.exec('set session_replication_role = origin');
  fns = (await db.query(`select p.proname name from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and has_function_privilege('authenticated',p.oid,'execute') order by 1`)).rows.map(r => r.name);
});
after(() => db.close());

/** 'ok …' or the SQL error, always rolled back. who = null: signed out. */
async function call(who, fn, args) {
  await db.exec('begin');
  try {
    if (who) await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [user(who)]);
    await db.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
    return 'ok ' + JSON.stringify((await db.query(`select to_json(r) a from public.${fn}(${args.map(q).join(', ')}) r`)).rows.map(r => r.a));
  } catch (e) { return `${e.code} ${e.message}`; } finally { await db.exec('rollback'); }
}
const ok = r => r.startsWith('ok '), refused = r => /^(42501|22023) /.test(r);

test('every privileged function served to members is classified here', () => {
  assert.deepEqual(fns, Object.keys({ ...MEMBER, ...MODERATOR, ...ADMIN, ...ANYONE }).sort());
});

test('signed-out visitors can call none of them', async () => {
  for (const [fn, args] of Object.entries({ ...MEMBER, ...MODERATOR, ...ADMIN, ...ANYONE })) assert.match(await call(null, fn, args('normal')), /^42501 permission denied/, fn);
});

test('moderator and administrator functions: only an active moderator, only an administrator', async () => {
  for (const [fn, args] of Object.entries(MODERATOR)) { assert.ok(ok(await call('moderator', fn, args())), `${fn}: control`);
    for (const w of ['normal', 'suspended', 'unconfirmed', 'suspendedModerator', 'admin']) assert.match(await call(w, fn, args()), /^42501 /, `${fn} as ${w}`); }
  for (const [fn, args] of Object.entries(ADMIN)) { assert.ok(ok(await call('admin', fn, args())), `${fn}: control`);
    for (const w of ['normal', 'suspended', 'unconfirmed', 'moderator', 'suspendedModerator']) assert.match(await call(w, fn, args()), /^42501 /, `${fn} as ${w}`); }
  for (const [w, mod, admin] of [['normal', false, false], ['moderator', true, false], ['suspendedModerator', false, false], ['admin', false, true]])
    assert.deepEqual([await call(w, 'am_i_moderator', []), await call(w, 'am_i_platform_admin', [])], [`ok [${mod}]`, `ok [${admin}]`], w);
});

test('a member cannot act on, or read, what belongs to someone else', async () => {
  for (const fn of ['close_student_activity', 'conversation_safety_state', 'remove_student_affiliation', 'report_content', 'send_student_group_message', 'set_conversation_block', 'set_listing_audience', 'set_student_group_audience']) {
    assert.ok(ok(await call('normal', fn, MEMBER[fn]('normal'))), `${fn}: control`);
    for (const w of ['outsider', 'peer', 'admin']) if (!(w === 'peer' && ['conversation_safety_state', 'set_conversation_block', 'report_content'].includes(fn))) // the caller is in peer's conversation
      assert.ok(refused(await call('normal', fn, MEMBER[fn](w))), `${fn} on ${w}`);
  }
  assert.equal(await call('normal', 'can_read_student_group_files', [group('outsider')]), 'ok [false]');
  assert.equal(await call('normal', 'submit_employer_job', MEMBER.submit_employer_job()), '42501 insufficient_privilege', "an approved employer's request cannot be used by another member");
  assert.ok(ok(await call('peer', 'submit_employer_job', MEMBER.submit_employer_job())), 'control: the approved employer');
  for (const fn of ['export_my_data', 'my_student_verification']) { const out = await call('normal', fn, []);
    for (const w of ['outsider', 'suspended', 'admin', 'moderator']) assert.ok(!out.includes(user(w)) && !out.includes(`${w.toLowerCase()}@`), `${fn} contains ${w}`); }
});

// What a suspended or unconfirmed account may still do. Reviewed 20 Dec 2026. Reading and exporting one's own
// data, blocking someone and removing one's own verification are intended. The two audience functions are
// finding R-09: a suspended owner can still widen who sees his own group or listing. Fixing that needs a
// migration; until then this list keeps the gap from growing.
const STILL_ALLOWED = {
  suspended: ['can_read_student_group_files', 'conversation_safety_state', 'delete_student_group_file', 'export_my_data', 'is_employer_job', 'my_student_verification', 'remove_student_affiliation', 'set_conversation_block',
    'set_listing_audience', 'set_profile_discovery_audience', 'set_student_group_audience'],
  unconfirmed: ['can_read_student_group_files', 'confirm_institution_email', 'conversation_safety_state', 'delete_student_group_file', 'export_my_data', 'is_employer_job', 'my_student_verification', 'remove_student_affiliation',
    'request_institution', 'set_conversation_block', 'set_profile_discovery_audience', 'set_student_group_audience'],
};
test('suspended and unconfirmed accounts can do nothing beyond the reviewed list', async () => {
  for (const [w, allowed] of Object.entries(STILL_ALLOWED)) {
    const got = []; for (const [fn, args] of Object.entries(MEMBER)) if (ok(await call(w, fn, args(w)))) got.push(fn);
    assert.deepEqual(got.sort(), allowed, w);
  }
  assert.match(await call('unconfirmed', 'can_read_student_group_files', [group('unconfirmed')]), /false/);
});
