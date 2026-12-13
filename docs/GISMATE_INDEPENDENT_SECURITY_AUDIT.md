# GISMATE independent security audit: PR #60 + PR #61

Audited by Claude on 12 Dec 2026, against `ddb646f` (the head of PR #61).
This audit is separate from ChatGPT/Codex's own evidence. It covers the source code, and runs only local isolated tests (PGlite, Node, tsc). It ran nothing against live systems.

## Scope and ancestry

- PR #60 is `4fa3ad5`, and PR #61 is `ddb646f`. `4fa3ad5` is an ancestor of `ddb646f`, so PR #61 already contains all of PR #60.
- Recommendation: close PR #60 without merging and review/merge only PR #61 (with this branch on top). Merging both independently would apply the same commit twice through two review paths.
- Staging (`uptjcspizukpjcoayhtn`) has **not** applied `20261212120000_employer_review` or `20261212121000_ticketmaster_budget`. The latest applied migration is `20261212061710 cover_foreign_keys`.

## Findings

| ID | Severity | Component | Status |
|---|---|---|---|
| E-01 | Medium | `request_employer_review` domain check | Fixed on this branch (not applied) |
| E-02 | Medium | Employer revocation | Fixed on this branch (not applied) |
| E-03 | Medium | Domain reclassified as an institution after the request (reported by Codex) | Fixed on this branch (not applied) |
| R-01 | High (rollback safety) | `20261212120000_employer_review.down.sql` drops a trigger on `auth.users` | Fixed on this branch |
| R-02 | High (recovery) | Reinstall after rollback fails with 42723 (reported by Codex) | Fixed on this branch |
| R-03 | High (recovery) | Reinstall guard rejects the genuine trigger on Supabase (found by the Phase A staging rehearsal) | Fixed on this branch |
| R-04 | Medium | Retained trigger in a disabled, replica or always mode survives reinstall (reported by Codex) | Fixed on this branch |
| E-04 | High (operational safety) | Closing the employer window leaves employer vacancies visible and open to applications (reported by Codex) | Fixed on this branch; migration awaits approval |
| S-01 | — | SMTP reply buffer | **Withdrawn: not a defect** (see below) |
| — | — | SMTP envelope / AUTH capability / native callback | Reviewed, no defect |

### E-01: consumer and institution domains accepted as employer domains

- **Root cause:** the request checks only that the domain matches the applicant's confirmed address. Gmail, web.de, GMX and `gisma-student.com` addresses all pass.
- **Impact:** a student or a private mailbox can ask to represent any company name, for example "Google" with `gmail.com`. The only safeguard is the reviewer reading `work_email` correctly, and the server never enforces the "work email" requirement.
- **Fix:** migration `20261212130000_employer_review_hardening.sql` adds a `BEFORE INSERT OR UPDATE OF domain` trigger on `private.employer_requests`. It rejects with `22023`:
  - consumer mailbox providers;
  - `gisma-student.com`;
  - every domain registered in `public.institution_email_domains`, including subdomains where `include_subdomains` is set;
  - bare public suffixes.
- **Regression test:** `Audit E-01 …` in `tests/database-gismate.test.mjs`. It fails without the migration and passes with it.
- **Remaining risk:** an attacker who owns a real look-alike domain still relies on human review. That review is the intended control.

### E-02: revoked employers' vacancies stay published

- **Root cause:** revocation (by `decide_employer`, or by the email-change trigger) changes only `employer_requests.state`. Approved listings remain `active` and `approved` under the company name. Only the badge disappears.
- **Impact:** an employer whose grant was withdrawn for cause keeps live vacancies, and students keep applying to them.
- **Fix:** an `AFTER UPDATE OF state` trigger returns every approved listing linked to that grant to `review_status = 'pending'`. That hides the listing from other members and puts it back into moderation. The existing publication check then refuses re-approval while the grant is not current.
- **Why this approach:** nothing is deleted or closed, applications are preserved, and a moderator can still reject.
- **Regression tests:** `Audit E-02 …` (administrator revocation, and email change). Both fail without the migration and pass with it.
- **Rollback:** `supabase/rollback/20261212130000_employer_review_hardening.down.sql`. It is non-destructive: it drops the two triggers, and withdrawn listings stay pending.

### E-03: approval after the domain became an institution domain

Reported by Codex. Codex's patch (`9c70a04`) was not pushed or attached, so this is an independent implementation. Compare the two when Codex's patch is available.

- **Root cause:** E-01 checked the domain only at registration. If an administrator later registered the domain, or a parent domain with `include_subdomains`, as an institution, a pending request could still be approved and an approved grant stayed live.
- **Fix:** one function, `private.employer_domain_allowed(domain)`, is enforced:
  - by a row trigger on every insert, domain change and transition to `approved`;
  - by an `AFTER INSERT OR UPDATE` trigger on `public.institution_email_domains`, which revokes matching pending and approved grants. Revocation then withdraws their vacancies through E-02.
- Inactive institution entries still count: deactivation does not turn a university domain into a company domain.
- Subdomain matching uses an exact `'.' || domain` suffix, so `xcorp.example` does not match `corp.example`.
- **Concurrency (reasoned, not simulated):** both paths update the same request row.
  - If the reclassification's `UPDATE` reaches the row first, approval's `UPDATE … WHERE state='pending'` re-reads it after the lock (READ COMMITTED) and finds it revoked, so the approval is refused.
  - If approval commits first, the reclassification's `UPDATE` sees `approved` and revokes it.
  - Either order ends with no live grant on an institution domain. PGlite is single-connection, so the interleaving itself is not executed. A two-session test on staging is part of the staging plan below.
- **Reinstatement:** none. A revoked row blocks re-application (`on conflict do nothing`), so any reinstatement must be a deliberate, future, owner-designed path.
- **Tests:** five `Audit E-03 …` tests, covering:
  - refused approval after reclassification;
  - parent-domain reclassification with subdomains, including a look-alike suffix that must not match;
  - registration under an inactive institution subdomain;
  - isolation of a second employer and no silent reinstatement;
  - data-preserving rollback.

### R-01: the employer rollback cannot run on Supabase

- **Root cause:** on staging, `auth.users` is owned by `supabase_auth_admin`, and the migration role (`postgres`) is not a member of that role. `postgres` holds the TRIGGER privilege, so the forward migration can create `employer_address_changed`. Only the table owner can drop it.
- Reproduced locally with the same ownership (`scripts/auth-owner-probe.mjs`): `CREATE TRIGGER` succeeds; `DROP TRIGGER` fails with `42501 must be owner of relation users`; dropping its function fails with `2BP01`.
- **Impact:** the rollback aborts, atomically, so it is safe but impossible to apply. Worse, any partial or hand-written teardown that dropped the employer tables would leave a trigger whose function fails, breaking email changes for every account.
- **Fix:** the rollback replaces `private.end_employer_access()` with a no-op that references nothing it drops, leaves the trigger in place, and drops everything else.
- **Test:** `Audit R-01`. It statically rejects any rollback that drops or alters an object on `auth.*`, then runs the full employer rollback chain and performs an email change afterwards. It fails against the old rollback.
- **Why tests missed it:** PGlite runs everything as superuser.

### R-02: reinstall after rollback fails (42723)

Reported by Codex. Codex's patch was not attached or pushed; this is an independent fix.

- **Root cause:** the R-01 rollback deliberately keeps `private.end_employer_access()` and its `auth.users` trigger. The forward migration used `create function` and an unconditional `create trigger`, so a reinstall failed with `42723` (and would then have failed with `42710` on the trigger).
- **Fix:**
  - the migration uses `create or replace function`;
  - it creates `employer_address_changed` only when it is absent;
  - if a trigger with that name exists with any other function or definition, it aborts instead of silently accepting it.
- **No duplicate triggers or grants:** exactly one trigger after install, rollback and reinstall (PGlite, and the ownership probe). `create or replace` keeps the revoked privileges.
- **Supabase default privileges:** with them simulated (`alter default privileges in schema public grant execute … to anon`, as on staging), no employer function is executable by `anon`.
- **Tests:**
  - `Audit R-02: … reinstall after rollback and revocation still works`, which fails before the fix with the reported 42723;
  - `Audit R-02: with the window closed the badge RPC returns false and protected RPCs refuse`;
  - `tests/auth-owner-lifecycle.test.mjs`, which runs the trigger lifecycle as a non-owner with TRIGGER privilege only.
- **Recovery proof:** `scripts/employer-recovery-proof.mjs` shows install plus rollback leaves the catalogue identical to before, apart from the intended no-op function and its trigger. A second cycle is identical to the first.

### R-03: reinstall guard fails on Supabase column types

Found by the Phase A staging rehearsal of `a7972ce` on 2026-12-12 at 22:17 UTC. The rehearsal was rolled back, so nothing persisted.

- **Root cause:** Supabase declares `auth.users.email` as `character varying(255)`; the local harnesses used `text`. `pg_get_triggerdef` on staging renders `((old.email)::text IS DISTINCT FROM (new.email)::text)`, so the R-02 guard, which matched the definition text, rejected the genuine retained trigger. Reinstall after rollback would have been impossible on staging, while every local test passed.
- **Fix (`5c8caaf`):** the guard checks catalogue properties instead:
  - the trigger function;
  - `tgtype = 17` (row, update, after);
  - no arguments;
  - the column set, with `int2vector` rebuilt as a one-based array; a second bug found while fixing;
  - the WHEN clause, normalised by lower-casing and stripping casts, parentheses and whitespace.
- All test harnesses now declare `email` as `varchar(255)`. With that, the old `a7972ce` rehearsal fails locally exactly as it did on staging, and the revised rehearsal passes.
- **Tests:** `Audit R-03`. It accepts the genuine trigger under Supabase types and rejects four altered definitions: wrong column list, wrong WHEN, BEFORE instead of AFTER, and a different function.

### R-04: retained trigger not enabled

Reported by Codex. Codex's patch was not available; this is an independent fix.

- **Root cause:** reinstall accepted a retained `employer_address_changed` in `tgenabled = 'D'` (disabled). That would silently stop revocation on email change. Replica (`R`) and always (`A`) modes were also accepted.
- **Fix (`7c551c1`):** reinstall refuses unless `tgenabled = 'O'`, naming the mode. Enabling the trigger requires the `auth.users` owner, so the migration cannot repair it; it fails atomically instead.
- **Tests:** `Audit R-04` covers all three modes, confirms nothing is half-installed after the refusal, and confirms reinstall works once the trigger is enabled. The test fails without the fix.

### E-04: emergency shutdown does not hide employer vacancies

Reported by Codex after Phase B. The fix is independent; Codex's patch was not available.

- **Root cause:** the window gates the employer RPCs and the badge. Listing visibility (`listings_read_member_catalogue_or_owned`) and the application and conversation guards (`student_activity_response`, `b_require_published_activity`, `start_listing_conversation_impl`) check only status and moderation. Closing the window therefore left approved employer vacancies readable, and new applications could still be submitted by anyone holding the ID.
- **Fix:** migration `20261213010000_employer_shutdown`, not yet applied:
  - a SECURITY DEFINER helper `private.employer_listing_hidden(id)`, true when the listing has an `employer_jobs` row and no window is open;
  - a **restrictive** SELECT policy `a_employer_shutdown` on `public.listings` that hides such rows from everyone but their owner. `job_details`, `listing_media` and storage photos follow, because their policies depend on parent visibility;
  - `before insert` triggers `c_employer_shutdown` on `job_applications` and `conversations` that refuse with 42501.
- **What it does not do:** no row is deleted or rewritten. Status, moderation state and existing applications are untouched, and applicants still see their own application. Reopening a window restores visibility. Member-posted jobs (no `employer_jobs` row) are unaffected.
- **Note:** messages inside an existing conversation are not blocked. An emergency against a specific employer should also use suspension, which already blocks contact.
- **Tests:** `Audit E-04 …` ×2. The first fails without the migration. The full chain rollback, R-01 static check and reinstall tests include the new rollback.
- **Rollback:** drops the policy, the triggers and the two functions. No data is read or changed.

### S-01: withdrawn

Codex is right. `smtpSend` checks `pending.length > 16_384` before every read (core.ts line 181), so the buffer is bounded at about 20 KB. `index.ts` also wraps the connection and the send in a 20-second deadline. I missed the line-181 check.

Remaining, non-security: the reply is decoded per chunk without `{stream: true}`. A multi-byte UTF-8 character split across reads would be replaced. That can only make a reply fail its validation (fail closed). It cannot cause injection or an unbounded read.

### Reviewed without defect

SMTP:
- the sender is validated in both `smtpConfig` and `encodeMessage`;
- control characters are rejected in recipient, subject, username and password;
- `MAIL FROM` uses the validated address;
- `AUTH PLAIN` must be advertised before credentials are sent;
- replies must be complete, single-code and unpipelined;
- writes of zero bytes fail.

Also reviewed:
- The native callback regex is anchored before URL normalisation.
- Ticketmaster responses fail closed on malformed or truncated responses.
- Employer RPCs fail closed outside the window, and self-approval is blocked.
- Stale request IDs cannot be reused, and the export omits reviewer identity.

## Test results (local, isolated)

| Suite | Result |
|---|---|
| Node suites incl. PGlite DB (`node --test tests/*.test.mjs`) | 213/213 pass (210 before, plus 3 new) |
| Removing the new migration | All 3 new tests fail |
| Full rollback chain test | Passes, with the new rollback included |
| `tsc --noEmit` | Passes |

## Access-control evidence (GitHub, read via API, 12 Dec 2026)

| Check | Result |
|---|---|
| `berkehanyercizen` permission on stanleymay20/Stuora- | **read**. They cannot push, merge, deploy or change settings. |
| Rulesets | Two: "Owner merge control for main and releases" and "Only the owner can create release and production branches" (created 12 Dec). |
| Deployments | Only `vercel[bot]` Preview deployments are visible (last 30). |

These could not be read through this session's proxy:
- collaborator list, invitations, webhooks, deploy keys;
- environments, Actions secrets and permissions;
- branch protection details, app installations.

Stanley must check them at github.com/stanleymay20/Stuora-/settings (Collaborators, Webhooks, Deploy keys, Environments, Secrets, GitHub Apps).

Supabase, Vercel, Cloudflare, Expo, Apple and Google Play need owner sign-in and were not inspected in this pass.

## Staging migration history reconciliation (12 Dec 2026, read-only)

- **Version numbers are application timestamps, not repository filenames.** For example, `20261212071000_cover_foreign_keys` is recorded as version `20261212061710` with name `cover_foreign_keys`.
- Its recorded SQL is byte-identical to the repository file: MD5 `bf1fafce8ff48c5a9dd6c781e0b7d3da` on both sides.
- `enable_pg_net` and `private_listing_media_bucket` match the repository once header comments are removed. Supabase stored the statements without their leading comments.
- All 59 staging history entries map to repository files.
- Six group-file migrations were recorded under names with a `_20261122` suffix.
- 25 older entries' recorded text differs from today's files. That is comment or formatting history.
- **Live catalogue check** of everything in schemas `public` and `private`, plus the relevant storage policies. Staging was compared with a PGlite database built from the repository up to `cover_foreign_keys`:

| Object class | Count | Result |
|---|---|---|
| Indexes | 115 | identical |
| Policies | 85 | identical |
| RLS flags | 50 | identical |
| Triggers (incl. enabled state) | 73 | identical |
| Functions | 125 | 124 identical, 1 cosmetic difference (below) |

  The one cosmetic difference is `private.geo_fold`. Staging stores the literal combining-mark range where the repository has `\u0300-\u036f`. They behave the same: staging folds `Brandenburg an der Havel – Straße Łódź Ærø` to `brandenburg an der havel strasse lodz aero`.
- **Not on staging:** `20261212120000_employer_review`, `20261212121000_ticketmaster_budget` and `20261212130000_employer_review_hardening`. No duplicates exist.
- **Consequence:** never run `supabase db push` against staging. It would treat every repository version as unapplied and re-run them; `create index` and `create function` without `if not exists` would fail. Apply reviewed files individually under their repository stem name (as before), or repair the history first. Repairing history is a remote change and needs owner approval.
