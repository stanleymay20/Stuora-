# Staging package: employer review, with hardening (NOT APPLIED; awaiting approval)

- **Target:** staging `uptjcspizukpjcoayhtn` (PostgreSQL 17.11) only. Production `mljmifovcthvtuquvyzf` is untouched.
- **Source:** PR #62 head (the commit that ships this file; recorded in the evidence register).
- **Excluded:** `20261212121000_ticketmaster_budget.sql`. All employer and audit tests pass without it.
- **Employer activation stays off:** no row is written to `private.employer_window`, and no staging or production build sets `EXPO_PUBLIC_GISMATE_EMPLOYERS`.

## Files and checksums (revision R-04)

| File | SHA-256 | MD5 |
|---|---|---|
| `supabase/migrations/20261212120000_employer_review.sql` (PR #61 file with the R-02, R-03 and R-04 fixes) | `b136cfc5106e3463e74d1c543526603217754241b081b53c613d71890c856555` | `8d4c176339fa038c5e0373fe2c275b59` |
| `supabase/migrations/20261212130000_employer_review_hardening.sql` | `6382cd3fa05822e74e1f517806a10e8269c3fce9ac88e0352e2d0f0f0b32a579` | `0cab315f1a1812f231d81c3b854ac858` |
| `supabase/rollback/20261212120000_employer_review.down.sql` | `46393f699a9e499ec912104c41740fd237a8dde71ddcf1a7f7edc84c55de8ff1` | |
| `supabase/rollback/20261212130000_employer_review_hardening.down.sql` | `4e123dd9d12c909407e1a5f7a2fd52527e705a096782a9c17086a92f0b3d5847` | |

Superseded employer migration versions; do not apply either:
- `2ce35a45…a4ad71` (PR #61 `ddb646f`): cannot reinstall after a rollback.
- `d787e21b…084a09` (`a7972ce`): reinstall guard fails on Supabase (R-03) and accepts a disabled trigger (R-04).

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

## Phase A evidence: rehearsal of `a7972ce` on staging (2026-12-12, approved run)

- **Project identity:** `uptjcspizukpjcoayhtn` "stuora-staging", organisation `olnrnjxahvkhjkmjhavf`, eu-central-1, PostgreSQL 17.11.0.003, ACTIVE_HEALTHY.
- **Checksums at `a7972ce`:** matched the package (employer `d787e21b…`, hardening `6382cd3f…`, rollbacks `46393f69…` / `4e123dd9…`).
- **Embedded SQL:** the rehearsal held the four files verbatim, minus only their `begin;`/`commit;` lines; verified line by line.
- **One statement, no commits:** a single `DO` block. The generator refuses if any transaction-control line remains; plpgsql cannot commit here; and the block always ends with `RAISE`, which rolls back the whole statement.
- **Temporary in-transaction data:**
  - four accounts (`*@rehearsal-*.example`) and one moderator;
  - the employer window was opened **only inside the transaction**, needed to exercise approval, revocation and reclassification;
  - the existing admin account was used for decisions, never printed.

**Results on staging:**

| Check | Result |
|---|---|
| Install of both migrations | ok |
| `employer_address_changed` | 1, enabled (`O`) |
| Window rows after install | 0 |
| Badge with the window closed | `false` |
| Protected RPCs and table with the window closed | request, list, decide and submit each `42501`; direct table read `42501` |
| Employer functions executable by `anon` | 0 |
| Private function grants to clients | 0 |
| Isolation | another member saw the approved vacancy (1) but 0 of the employer's requests; badge `true` only while granted |
| Revocation by email change | `revoked`; the vacancy disappeared for the other member (0) |
| Reclassification of the domain as an institution | `revoked` |
| Employer rollback with data present | refused (`Employer data exists`) |
| Rollback after clearing rehearsal rows | catalogue diff = 2 rows, exactly the intended residue: the trigger (`O`) and the no-op `end_employer_access()`; `export_my_data` restored to `702ce4f9…`; 1 trigger on `auth.users` |
| **Reinstall** | **failed: `auth.users trigger employer_address_changed exists with an unexpected definition` (R-03)** |
| Before (22:16:51 UTC) vs after (22:19:06 UTC) | identical: catalogue hashes for functions, policies, triggers, indexes, RLS, function grants and table grants; migration history (59 rows, max `20261212061710`, md5 `55084ad8…`); all data counts and the hash of all accounts. **Nothing persisted.** |

**Response:** R-03 and R-04 fixed on separate commits. Locally, the `a7972ce` rehearsal fails exactly as on staging, and the revised one passes every check, including reinstall (rehearsal SQL SHA-256 `37e39ce4…bca4b0`, generated by `scripts/employer-rehearsal-gen.py`).

## Phase A evidence: repeated rehearsal of `ac34576` (approved run, PASSED)

- **Approved revision:** commit `ac3457615cb23b06b8541cc8b32f96a5c4b35ad3`; rehearsal SHA-256 `37e39ce426503ab080a62108388ad8fabf43274611fcf81541c515d445bca4b0`. Re-verified, and regenerated byte-identically, immediately before execution.
- **Project:** `uptjcspizukpjcoayhtn` "stuora-staging", organisation `olnrnjxahvkhjkmjhavf`, PostgreSQL 17.11.0.003, ACTIVE_HEALTHY.
- **First attempt (~22:46 UTC):** timed out waiting on Supabase's confirmation prompt. The snapshot at 22:57:34 UTC is identical to the one at 22:43:54, so nothing ran or persisted.
- **Executed (~22:59 UTC):** the approved script only. It ended in `REHEARSAL-OK`, the intended forced rollback.

| Result | Value |
|---|---|
| install | ok |
| `employer_address_changed` enabled after install / after reinstall | 1 / 1 |
| triggers on `auth.users` after rollback / after reinstall | 1 / 1 |
| window rows after install / after reinstall / at end | 0 / 0 / 0 |
| badge with window closed / while granted | `false` / `true` |
| protected operations with window closed | request, list, decide and submit each `42501`; table read `42501` |
| employer functions executable by `anon` | 0 |
| private function grants to clients | 0 |
| other member sees approved vacancy / sees employer's requests | 1 / 0 |
| state after email change / after reclassification / after email change post-reinstall | `revoked` / `revoked` / `revoked` |
| other member sees vacancy after revocation | 0 |
| employer rollback with data present | refused |
| catalogue rows differing after rollback | 2 (the intended residue: trigger `O` and the no-op `end_employer_access`) |
| `export_my_data` after rollback | `702ce4f9502446c471ca3d3422a5efbb` (original) |
| catalogue rows differing, reinstall vs first install | 0 |
| migration history rows inside the transaction | 59 → 59 |

**Before and after (outside the transaction):**
- Snapshots at 22:43:54, 22:57:34 and 23:00:54 UTC are identical in:
  - functions (125), function grants (51), indexes (115), policies (85), RLS flags (50), triggers (73) and table grants (54);
  - role memberships (24), default privileges (24) and schema privileges (4).
- Migration history is unchanged: 59 rows, max `20261212061710`, md5 `55084ad883697aee6fbb62eca61e85ba`.
- Data is unchanged: 3 users, 3 identities, 3 profiles, 0 listings, 1 institution, 1 domain, 1 admin and 1 moderator, with identical hashes of accounts, profiles, moderators and domains.
- No rehearsal accounts, listings, institutions or domains; no employer tables or functions; no `end_employer_access`; no triggers on `auth.users`; 0 temporary objects.

## If the second migration fails after the first succeeds (Phase B)

Each `apply_migration` is one transaction, so a failed hardening migration leaves **none** of its objects and **no** history row. The state is then "employer_review installed, hardening absent".

- **Exposure in that state:** none while the window is closed. Every employer RPC raises `42501`, the badge is `false`, no rows exist, and the app flag is off. What is missing are the E-01, E-02 and E-03 checks, which only matter once the window opens.

**Response:**
1. **Stop.** Do not open the employer window or apply anything else. Record the error, SQLSTATE and time in the evidence register.
2. Confirm the state read-only:
   - `employer_review` is in the history and `employer_review_hardening` is not;
   - `to_regprocedure('private.employer_domain_allowed(text)')` is null;
   - `private.employer_window` has 0 rows;
   - `private.employer_requests` has 0 rows;
   - one enabled `employer_address_changed` trigger.
3. Then **either**:
   - **forward-fix:** correct the hardening file on a review branch, pass CI, rehearse again on staging inside a rolled-back transaction, and apply only after your approval; **or**
   - **revert:** with your approval, run `20261212120000_employer_review.down.sql` alone. It is safe here: no employer data exists; it restores `export_my_data` byte-identically; it leaves only the inert trigger. Its own guard refuses if any request exists.
4. In neither case is existing user data touched, and no step needs `auth.users` ownership.

## Steps (all require explicit approval)

**Phase A (repeat on the revised commit): rehearsal on staging that persists nothing**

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
