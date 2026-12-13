# Approval request: controlled employer activation, concurrency test and real multi-user acceptance (staging)

## Part 0 (prerequisite, needs its own approval): emergency-shutdown migration E-04

Stanley approved Parts 1–3 on 2026-12-13 02:32, conditional on this fix.

| Item | Value |
|---|---|
| Migration | `supabase/migrations/20261213010000_employer_shutdown.sql`, SHA-256 `10b4531986f732a25e7b2073ef550d7b4fbd82e6fde48a30f361d5b84c296389`, MD5 `521962019a77af76f7ec0462d21bbe8c` |
| Rollback | `supabase/rollback/20261213010000_employer_shutdown.down.sql`, SHA-256 `c0184481a1f667056f2ca2b88fdba2308ae2069ce905b159e813d64c6b9935f2` |
| Rehearsal script | `python3 scripts/employer-shutdown-rehearsal-gen.py`, SHA-256 `c041f3c1ec59a5d9899ad7400009b70f46a02c42fc60b8e53561dcb50f465bfd`. Dry run passes on a local database equivalent to staging after Phase B |

**Steps, each requiring approval:**
1. A Phase A-style rehearsal on staging: one statement that always raises, so nothing persists.
2. `apply_migration` with name `employer_shutdown`.
3. Read-only verification:
   - history 61 → 62;
   - policy and triggers present and enabled;
   - window still closed;
   - with no employer listings existing, no visible change for any account;
   - security advisors;
   - schema compared against the repository.

The rehearsal and verification follow the same before-and-after snapshot method as Phases A and B.


Status: **prepared, not started.** Each part needs its own explicit approval. Everything stays on staging `uptjcspizukpjcoayhtn`, at €0, with no production change.

## Part 1: controlled employer activation window

- **What:** the owner opens one window, **approved for at most 4 hours** (the table itself allows 24):
  `insert into private.employer_window(ends_at) values (now() + interval '<N> hours')`, with N ≤ 4. All test resources are prepared before it opens, and it is closed immediately after testing.
- **App:** a staging-only web build on Cloudflare Pages preview with `EXPO_PUBLIC_STUORA_ENV=staging` and `EXPO_PUBLIC_GISMATE_EMPLOYERS=enabled`.
  - This is a staging deployment and needs its own approval.
  - Production builds cannot enable the feature: `features.employerReview` requires the env `test` or `staging`.
- **Emergency off:**
  - `delete from private.employer_window` closes everything server-side immediately;
  - every RPC then returns 42501 and the badges return false;
  - **with E-04 applied**, employer vacancies are hidden from all but their owner and new applications are refused;
  - nothing is deleted.
- **Close at end:** delete the window row, then verify 0 rows and that `employer_enabled()` is false.

## Part 2: concurrency test (approval vs. reclassification)

- **Why:** E-03's safety under concurrent sessions is reasoned, not yet executed. PGlite is single-connection, and the SQL tool runs one statement at a time.
- **How, at no cost and without new extensions:**
  1. During the window, one QA employer submits a request.
  2. Two genuinely parallel HTTPS calls are fired through `pg_net` (already enabled) to PostgREST, as the QA admin session:
     - `decide_employer(approved)`;
     - `admin_upsert_institution_domain(<the QA employer domain>)`.
  3. Repeat 20 times with alternating order.
- **Pass:** the final state is never "approved on an institution domain". Every run ends `revoked`, or refused with no approval.
- **Needs:** a QA admin session. The existing admin is Stanley's account; using it requires his sign-in, or approval to issue a short-lived QA admin role. The single-owner admin index means that a second admin cannot be added without a schema change, which is **not** proposed.

## Part 3: real multi-user acceptance

- **Roles:** Student A, Student B, ordinary member, independent moderator, platform admin, employer applicant, approved employer.
- **Accounts:**
  - QA accounts on `@example.invalid` (labelled QA, never presented as real people), with passwords held in Supabase Vault as before;
  - no verified-student identities are manufactured;
  - the student role uses only what open registration allows.
- **Tests:** `tests/hosted/browser/role-isolation.spec.ts`, `tests/hosted/browser/real-two-student.spec.ts` and `tests/hosted/acceptance-role-counts.sql` against the staging preview.
- **Blocker:** real email confirmation and recovery cannot be tested until transactional SMTP exists (owner sender-identity decision). Until then QA accounts are created confirmed in SQL, and this is labelled in all evidence as *live staging session, email not exercised*.
- **Cleanup:** delete every QA account through the `delete-account` Edge Function (which also exercises deletion), then remove the Vault secrets, and verify zero residue, as in the Phase A comparisons.

## Not included

Production, Ticketmaster, Adzuna, Bundesagentur jobs, VBB production, external communications and purchases.
