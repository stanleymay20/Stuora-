# Staging package: employer review, with hardening (NOT APPLIED; awaiting approval)

- **Target:** staging `uptjcspizukpjcoayhtn` (PostgreSQL 17.11) only. Production `mljmifovcthvtuquvyzf` is untouched.
- **Source:** PR #62 head (the commit that ships this file; recorded in the evidence register).
- **Excluded:** `20261212121000_ticketmaster_budget.sql`. All employer and audit tests pass without it.
- **Employer activation stays off:** no row is written to `private.employer_window`, and no staging or production build sets `EXPO_PUBLIC_GISMATE_EMPLOYERS`.

## Files and checksums (revision R-02)

| File | SHA-256 | MD5 |
|---|---|---|
| `supabase/migrations/20261212120000_employer_review.sql` (PR #61 file with the R-02 reinstall fix) | `d787e21b34a160ae4403044e3f2dc12df6fdabf065feb33fad148e036a084a09` | `818f1e7e67ca7df1058eff78ac9a633c` |
| `supabase/migrations/20261212130000_employer_review_hardening.sql` | `6382cd3fa05822e74e1f517806a10e8269c3fce9ac88e0352e2d0f0f0b32a579` | `0cab315f1a1812f231d81c3b854ac858` |
| `supabase/rollback/20261212120000_employer_review.down.sql` | `46393f699a9e499ec912104c41740fd237a8dde71ddcf1a7f7edc84c55de8ff1` | |
| `supabase/rollback/20261212130000_employer_review_hardening.down.sql` | `4e123dd9d12c909407e1a5f7a2fd52527e705a096782a9c17086a92f0b3d5847` | |

Superseded: the employer migration's earlier SHA-256 `2ce35a45…a4ad71` (PR #61 `ddb646f`). Do not apply that version: it cannot reinstall after a rollback.

Recompute the hashes from the approved commit immediately before step 1. Abort on any mismatch.

## Pre-apply snapshot (2026-12-12 21:29:34 UTC, read-only)

| Item | Value |
|---|---|
| Users / profiles | 3 / 3 |
| Listings / job details | 0 / 0 |
| Institution domains | 1 |
| Platform admins / moderators | 1 / 1 |
| `public.export_my_data()` | `702ce4f9502446c471ca3d3422a5efbb`, security definer, identical to the repository |
| `private.employer_requests`, `private.ticketmaster_slots` | absent |
| Triggers on `auth.users` | none |
| Last history entry | `20261212061710 cover_foreign_keys` |

## Recovery option, verified before anything is applied

The package rewrites no existing rows. The only pre-existing object it modifies is `public.export_my_data` (moved to `private` and wrapped). Everything else is added:
- 3 tables and 13 functions;
- triggers on `auth.users`, `public.listings`, `public.institution_email_domains` and `private.employer_requests`.

**Recovery is the reviewed rollback pair.** Verified locally (`scripts/employer-recovery-proof.mjs`, and the tests named below):

- Install then roll back returns every function, policy, trigger, index and RLS flag in `public` and `private` to its pre-package value. `export_my_data` comes back with the same hash, `702ce4f9…`.
- The only residue is intended: trigger `employer_address_changed` on `auth.users` and its function `private.end_employer_access()`, now a no-op. Only `supabase_auth_admin` may drop a trigger on `auth.users`.
- A second install and rollback cycle reaches the identical state: zero differences, and exactly one trigger on `auth.users`.
- The reinstall after rollback works (R-02), and revocation after reinstall works.
- Under Supabase-like ownership (`scripts/auth-owner-probe.mjs`, now part of `npm run test:database`):
  - install, rollback and reinstall all succeed with TRIGGER privilege alone;
  - `DROP TRIGGER` is refused with 42501 as predicted;
  - one trigger remains, and an email change revokes the grant.
- With Supabase's default `EXECUTE` grants on `public` functions simulated, no employer function is executable by `anon`, and none of the new trigger or policy functions has any grant to `anon`, `authenticated` or `PUBLIC`.
- The employer rollback refuses (`Employer data exists`) if any employer request exists, so real data is never destroyed. Use a forward fix in that case.

**Platform backup:** the Free plan has no point-in-time recovery. Whether a daily backup can be downloaded is not readable with the tools here. That is why the package is designed so that its rollback alone restores the pre-package state.

## Steps (all require explicit approval)

**Phase A: rehearsal on staging that persists nothing**

1. Re-run the snapshot query. Abort if the history gained an entry, any employer object exists, or `auth.users` has any trigger.
2. In **one transaction ending in `ROLLBACK`**, with the files' `begin`/`commit` removed, run:
   1. both migrations;
   2. the verification queries in step 5;
   3. both rollbacks;
   4. both migrations again;
   5. a check that there is exactly one `employer_address_changed` trigger;
   6. `ROLLBACK`.
   This proves install, rollback and reinstall under the real `supabase_auth_admin` ownership on PostgreSQL 17.11.
3. Re-run step 1 and confirm nothing persisted.

**Phase B: apply**

4. Run `apply_migration` with name `employer_review`, then name `employer_review_hardening`, each with the file content verbatim.
5. Read-only verification:
   - the objects listed above exist;
   - there is one trigger on `auth.users`;
   - `private.employer_window` holds 0 rows;
   - inside a rolled-back transaction acting as an authenticated QA user, `public.is_employer_job(<any uuid>)` returns `false`, and every other employer RPC raises `42501`;
   - `has_function_privilege('anon', …)` is false for every employer function;
   - `export_my_data()` still runs for one QA account;
   - the security advisors show no new findings.
6. Re-run the schema fingerprint against the repository built through `20261212130000`, without Ticketmaster, and record it in the evidence register.

**Not included (separate approval: it opens the employer window):** the live two-session concurrency test and live employer onboarding with QA accounts.
