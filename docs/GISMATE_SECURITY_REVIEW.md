# GISMATE security review — release candidate, 9 December 2026

Status: **engineering fixes applied to staging and verified; not a substitute
for an external penetration test.** Production is untouched and unauthorised.

## 1. Method and independence

| Item | What was done |
|---|---|
| Adversarial review | A separate agent context with no access to the author's reasoning reviewed the whole release candidate (schema, RLS, grants, SECURITY DEFINER functions, Edge Functions, client, PWA) and had to prove each finding with an executable proof of concept against the real migrations in PGlite. |
| Fixes | Implemented by the author context, then checked by regression tests, mutation tests (each fix removed in turn must make a test fail) and a live, rollback-only role matrix on staging. |
| Staging parity | Function source hashes, triggers, column grants and policies on staging match a database built from the repository (fingerprints in §6). |

**Independence limitations (disclosed):**

- The reviewer is the same model family as the author. It is a separate
  context, not an independent firm or human tester. Blind spots shared by the
  model family are not covered.
- No black-box testing against a deployed web origin (no stable staging origin
  exists yet), no device testing, no social-engineering or infrastructure
  testing.
- Not verifiable from here: hosted Auth settings (password policy, session
  lifetime, refresh-token rotation, rate limits), whether any extra schema is
  exposed through the Data API, Edge runtime behaviour under load, real SMTP
  timing, concurrency under real parallel traffic.
- **Recommendation:** commission an external penetration test before public beta.
  This is a cost item and needs your approval.

## 2. Findings

Severity: High = exploitable harm to another user; Medium = abuse at scale or
sanction evasion; Low = defence in depth; Info = hardening.

| ID | Sev | Finding | Remediation | Regression test | Status |
|---|---|---|---|---|---|
| F-01 | High | Members could insert `reports` rows directly and pair any listing with any `reported_user_id`; a moderator acting on the queue would suspend an innocent account. | Direct INSERT revoked (table and columns); `report_content` is the only path; trigger `a_report_target` requires `reported_user_id` = author of the target; earlier-report counts use distinct other reporters. | PGlite "Review F-01/F-08/F-14"; live matrix "F-01 …" (3 checks); legacy suite updated | Fixed (staging) |
| F-02 | Medium | Direct `job_applications` INSERT/DELETE bypassed the suspension check and the "withdrawal is final" rule. | INSERT/DELETE revoked; `a_suspension_guard` on applications, trip and event participation. | PGlite "Review F-02/F-15"; live "F-02 …" | Fixed (staging) |
| F-03 | Medium | One mailbox could back several verified accounts (plus-addressing, case, an affiliation reused as another account's login). | `private.canonical_email` (+tag stripped) used in every comparison; unique index on the canonical address of active affiliations. | PGlite "Review F-03/F-04"; live "F-03 …" | Fixed (staging) |
| F-04 | Medium | Sanctions did not survive deleting and re-creating an account. | `private.blocked_mailboxes` (hash of canonical address, no foreign keys) filled by admin revocation and by suspension (login + every university address); checked at code issue, confirmation, login-based student status and profile creation; cleared when a suspension is lifted. | PGlite "Review F-03/F-04" (revocation, suspension, deletion); live "F-04 …" (2) | Fixed (staging) |
| F-05 | Medium | Guessing verification codes at scale with many accounts. | 8-digit codes (SQL, Edge, app, email); platform cap 150 codes/day, per-domain cap 100/day, 20 code entries per account per 30 days (on top of 5 per code). | PGlite "Review F-05"; Deno "codes are eight digits"; Playwright verification spec | Fixed (staging; Edge v2) |
| F-06 | Medium | Response time revealed whether an address was held (no email sent → faster). | Every "sent" answer is padded to a 3-second floor. **Residual:** an SMTP exchange slower than 3 s is still distinguishable; revisit with real Brevo timings. | Deno "held and deliverable addresses take the same time" | Fixed (staging Edge v2), residual open |
| F-07 | Low | Suspended moderators kept their powers and could lift their own suspension; moderators could suspend administrators. | `is_moderator` excludes suspended accounts; self-lift refused; suspending staff requires a platform administrator. | PGlite "Review F-07"; live "F-07 …" (2) | Fixed (staging) |
| F-08 | Low | Reports disappeared when the reporter deleted their account (evidence loss). | `reporter_id` ON DELETE SET NULL. | PGlite "Review F-01/F-08/F-14"; live "F-08 …" | Fixed (staging) |
| F-09 | Low | Data export missed applications, participation, activity details, verification attempts, publisher requests and group files (GDPR Art. 15/20). | Added to `export_my_data`. | PGlite "Review F-09" | Fixed (staging) |
| F-10 | Low | Listing-photo attempt windows are global per user, not per listing. | Accepted; documented. Re-assess once photos are enabled. | — | Accepted |
| F-11 | Low | University requests carry a requester-supplied institution name. | Admin review is mandatory before any domain is added; names are never shown publicly. | Existing "University requests…" test | Accepted |
| F-12 | Low | The legacy `@gisma-student.com` login rule ignored held and blocked mailboxes and accepted +tag logins. | Rule now rejects +tag logins, addresses held as another account's affiliation, and blocked mailboxes. | PGlite "Review F-03/F-04"; live "F-12 …" (2) | Fixed (staging) |
| F-13 | Low | `profiles.student_status` can lag after an affiliation expires (authorisation itself uses the live check). | Planned: daily `pg_cron` sync. Display-only impact. | — | Open |
| F-14 | Info | `report_content` confirmed the existence of listings the reporter cannot see. | Listings must be visible to the reporter. | PGlite "Review F-01/F-08/F-14" | Fixed (staging) |
| F-15 | Info | Members could UPDATE their saved-item rows (no product use). | UPDATE revoked. | PGlite "Review F-02/F-15"; live "F-15 …" | Fixed (staging) |
| F-16 | Info | Private helper functions would be callable if the `private` schema were ever exposed through the Data API. | Verified it is not exposed by the database role configuration; keep it out of "Exposed schemas" in the dashboard (checklist item). | — | Accepted, checklist |
| F-17 | Info | Suspended accounts keep read access to content. | Product decision (lets them read the statement of reasons and export data). | — | Accepted |
| F-18 | Info | Content-Security-Policy is report-only on the web build. | Enforce after the Cloudflare staging origin exists and reports are clean. | Planned Playwright header check | Open |
| F-19 | Info | Some rows outlive account deletion by design (rate-limit windows, address-level blocks). | Hashes only, no direct identifiers; documented in the privacy notice. | — | Accepted |

Mutation evidence: each of 13 fixes was removed in turn and the regression
tests failed every time (F-01 trigger, F-01 distinct count, F-02, F-03, F-04
revocation block, F-04 suspension block, F-05 code length, F-05 per-domain cap,
F-05 lifetime cap, F-07 moderator, F-07 staff, F-08, F-09, F-12, F-14, F-15).

## 3. Supabase security advisor — every warning examined (staging, 9 Dec 2026, after the fixes)

### 3.1 `authenticated_security_definer_function_executable` (32 WARN)

These are the app's RPC endpoints. SECURITY DEFINER is needed because the
functions write to tables members cannot write directly. Each was read
individually; the gate is enforced inside the function, not by the client.

| # | Function | Who may call successfully | Server-side gate | Decision |
|---|---|---|---|---|
| 1 | `admin_find_student_affiliations` | Platform admins | `is_platform_admin(auth.uid())`; 3–320 chars; wildcards escaped; 50 rows | Keep |
| 2 | `admin_list_institution_requests` | Platform admins | `is_platform_admin` | Keep |
| 3 | `admin_review_institution_request` | Platform admins | `is_platform_admin`; note 5–500 chars | Keep |
| 4 | `admin_revoke_student_affiliation` | Platform admins | `is_platform_admin`; reason 5–200; now also blocks the address (F-04) | Keep |
| 5 | `admin_upsert_institution_domain` | Platform admins | `is_platform_admin`; consumer-mail and public-suffix domains refused | Keep |
| 6 | `am_i_moderator` | Anyone signed in | Returns only the caller's own flag | Keep |
| 7 | `am_i_platform_admin` | Anyone signed in | Returns only the caller's own flag | Keep |
| 8 | `can_read_student_group_files` | Members | Caller must be a member account and group member, audience respected | Keep |
| 9 | `close_student_activity` | Members | Member check; only `owner_id = auth.uid()` rows | Keep |
| 10 | `confirm_institution_email` | Signed-in, not suspended | Caller's own newest challenge; attempts counted before comparison; caps (F-05) | Keep |
| 11 | `conversation_safety_state` | Conversation members | Membership check; reveals only the caller's own block state | Keep |
| 12 | `create_student_group` | Members | Profile required; member and suspension triggers on `student_groups` | Keep |
| 13 | `delete_student_group_file` | Uploader or group owner | Row filter on uploader/owner | Keep |
| 14 | `export_my_data` | Signed-in | Caller's own data; 5 per day | Keep |
| 15 | `lift_suspension` | Unsuspended moderators | `is_moderator`; no self-lift (F-07) | Keep |
| 16 | `list_pending_student_activities` | Moderators | `is_moderator` | Keep |
| 17 | `moderate_report` | Unsuspended moderators | `is_moderator`; not a party to the report; staff suspension needs an admin (F-07) | Keep |
| 18 | `moderation_queue` | Moderators | `is_moderator` | Keep |
| 19 | `my_student_verification` | Signed-in | Caller's own status only | Keep |
| 20 | `publish_student_activity` | Members | Member check; validated details; moderation review before publication | Keep |
| 21 | `remove_student_affiliation` | Signed-in | Only the caller's own affiliation | Keep |
| 22 | `report_content` | Members with a profile | Target must be visible to the caller (F-14); author derived server-side (F-01) | Keep |
| 23 | `request_institution` | Members, not suspended | Profile required; already-supported domains refused | Keep |
| 24 | `require_external_student` | Signed-in | Raises unless the caller is a member; used by Edge Functions as a gate. Name is historical (it checks membership, not student status). | Keep; rename tracked |
| 25 | `review_student_activity` | Moderators | `is_moderator`; reason 10–1000 | Keep |
| 26 | `send_student_group_message` | Group members | Profile and membership; per-user quota | Keep |
| 27 | `set_conversation_block` | Conversation members | Membership check; blocks only the other participant | Keep |
| 28 | `set_listing_audience` | Listing owners | `owner_id = actor`; guard trigger refuses "verified students" from non-verified owners | Keep |
| 29 | `set_profile_discovery` | Members, not suspended (to opt in) | Consent recorded; suspended accounts cannot opt in | Keep |
| 30 | `set_profile_discovery_audience` | Profile owners | Own profile only; guard as in 28 | Keep |
| 31 | `set_student_group_audience` | Group owners | `owner_id = actor`; guard as in 28 | Keep |
| 32 | `student_activity_response` | Members | Member check; listing visible to the caller; owner not suspended; contact allowed | Keep |

Each "who may call" column is covered by the PGlite suites and the live role
matrix (75/75 on staging, rolled back).

### 3.2 `auth_leaked_password_protection` (1 WARN) — open, needs a decision

Supabase documents leaked-password protection (HaveIBeenPwned) as available on
the **Pro plan and above**. Staging and production are on the free plan, so
enabling it is a **cost decision for you**. Free compensating control to set in
the dashboard (Auth → Providers → Email): minimum length 10, require lower,
upper and digits. Not yet applied (needs dashboard access).

### 3.3 `rls_enabled_no_policy` (15 INFO)

RLS on with no policy means "nobody but service code and SECURITY DEFINER
functions", which is the intent for all 15:

`private.action_limits`, `private.blocked_mailboxes`, `private.external_cache`,
`private.institution_email_challenges`, `private.listing_photo_attempt_windows`,
`private.listing_photo_processing_leases`, `private.nominatim_throttle`,
`private.platform_admins`, `private.service_request_windows`,
`private.student_group_action_limits`, `private.student_group_file_cleanup`,
`private.student_group_file_upload_limits`, `private.student_group_pdf_scan_jobs`,
`private.suspended_identities` — internal state, and `private` is not exposed;
`public.moderators` — membership is read only through `am_i_moderator` and
`is_moderator`, never listed to clients. Decision: keep.

## 4. Audit areas requested, with where they are covered

| Area | Coverage |
|---|---|
| RLS, grants, SECURITY DEFINER | §3; schema parity §6; role matrix |
| Authentication and sessions | Edge Functions take identity only from `auth.getUser(token)`; hosted session settings not verifiable here (§1) |
| Impersonation, privilege escalation, cross-account access | Role matrix (members, unconfirmed, verified, moderator-only, admin-only, suspended, owner); F-01, F-07 |
| Verification abuse and brute force | F-03, F-04, F-05, F-06, F-12 |
| Listing and photo upload | Photo intake gated off until the staging origin exists; F-10 |
| Messaging privacy | Membership checks (rows 11, 26, 27); existing conversation tests |
| Admin actions | Rows 1–5; admin/moderator separation in the role matrix |
| Suspension and ban evasion | F-02, F-04, F-07, F-12 |
| PWA cache isolation | Service worker caches only same-origin GET shell and hashed assets; backend responses never cached (Playwright `pwa.spec.ts`) |
| API abuse and rate limits | Per-user windows on posting, messaging, AI, export, photos; F-05 caps |
| Data deletion and export | F-08, F-09, F-19 |

## 5. Rollback

`supabase/rollback/20261209170000_security_review_fixes.down.sql` restores every
function exactly as before and removes the new objects. Proven by the exact
schema round trip in `tests/staging-rollback.test.mjs`. Run it before the
20261209160000 … 20261209100000 rollbacks. Note: reports whose reporter has
deleted their account are removed by the rollback, because the old schema
requires a reporter.

## 6. Staging evidence (9 Dec 2026)

- Migration `security_review_fixes` applied to staging `uptjcspizukpjcoayhtn` only.
- Parity with the repository (15 changed functions, 19 triggers on the affected
  tables, 24 column grants, 7 policies): fingerprints
  `e0a72fcd…`, `8d7e3997…`, `4125e441…`, `b81304b3…` identical on both sides.
- Live role matrix `tests/hosted/gismate-role-matrix-staging-rollback.sql`:
  75/75 passed, rolled back, no residue (0 QA users, 0 reports, 0 blocks).
- Edge Function `institution-email` v2 deployed (8-digit codes, timing floor);
  still fails closed until SMTP secrets are set.
