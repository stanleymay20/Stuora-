# Staging package: employer review, with hardening (not applied)

- **Target:** staging `uptjcspizukpjcoayhtn` only. Production `mljmifovcthvtuquvyzf` is untouched.
- **Source commit:** see PR #62 head (this file ships in it).
- **Excluded:** `20261212121000_ticketmaster_budget.sql`. All employer and audit tests pass without it (local run, 2026-12-12).
- **Employer activation:** **stays off.** No row is written to `private.employer_window`, and no staging or production build sets `EXPO_PUBLIC_GISMATE_EMPLOYERS`.

## Files and checksums

| File | SHA-256 | MD5 |
|---|---|---|
| `supabase/migrations/20261212120000_employer_review.sql` (unchanged from PR #61 `ddb646f`) | `2ce35a4577ba391d78fc139cd2820e7502013e18779517d7f1a2052ab9a4ad71` | `38a5689a0aa0a38be45db8890141c199` |
| `supabase/migrations/20261212130000_employer_review_hardening.sql` | `6382cd3fa05822e74e1f517806a10e8269c3fce9ac88e0352e2d0f0f0b32a579` | `0cab315f1a1812f231d81c3b854ac858` |
| `supabase/rollback/20261212120000_employer_review.down.sql` (R-01 fix) | `46393f699a9e499ec912104c41740fd237a8dde71ddcf1a7f7edc84c55de8ff1` | |
| `supabase/rollback/20261212130000_employer_review_hardening.down.sql` | `4e123dd9d12c909407e1a5f7a2fd52527e705a096782a9c17086a92f0b3d5847` | |

Before applying, recompute the hashes from the approved commit. Abort if any differs.

## Pre-apply snapshot (taken 2026-12-12 21:29:34 UTC, read-only)

| Item | Value |
|---|---|
| Users | 3 |
| Profiles | 3 |
| Listings | 0 |
| Job details | 0 |
| Institution domains | 1 |
| Platform admins | 1 |
| Moderators | 1 |
| `public.export_my_data()` | `702ce4f9502446c471ca3d3422a5efbb`, security definer. Identical to the repository, so the rollback restores this exact definition. |
| `private.employer_requests`, `private.ticketmaster_slots` | absent |
| Last history entry | `20261212061710 cover_foreign_keys` |
| Database size | 135 MB |

## Steps (each needs the approval below)

1. Re-run the pre-apply snapshot query. Abort if the history has gained any entry, or if any employer object already exists.
2. Apply `employer_review` with `apply_migration`, using name `employer_review` and the file content verbatim.
3. Apply `employer_review_hardening` with `apply_migration`, using name `employer_review_hardening` and the file content verbatim.
4. Read-only verification:
   - the 3 tables and 13 new functions exist (the old `export_my_data` is moved to `private` and wrapped);
   - triggers `employer_address_changed` (on `auth.users`), `a_employer_domain`, `z_employer_withdraw`, `z_employer_reclassified` and `employer_publication_check` exist;
   - `private.employer_window` is empty;
   - an authenticated caller gets `42501` from every employer RPC, tested inside a transaction that is rolled back;
   - the export still runs for one QA account;
   - the security advisors show no new findings.
5. **Rollback rehearsal under staging ownership:**
   - run both rollback files, with their `begin`/`commit` removed, in one transaction ended by `ROLLBACK`;
   - success proves R-01 on the real `supabase_auth_admin` ownership, and nothing persists;
   - then re-run step 4 to show that state is unchanged.
6. Re-run the schema fingerprint against the repo built through `20261212130000`, excluding Ticketmaster. Record it in the evidence register.

Not included, and needing a separate approval because it means opening the employer window:
- the live two-session concurrency test (approval against reclassification);
- live employer onboarding with QA accounts.

## Data-preserving rollback (if ever needed for real)

- Run `20261212130000_employer_review_hardening.down.sql` first. It drops only checks; revoked grants stay revoked, withdrawn vacancies stay pending, and no row is changed.
- Then run `20261212120000_employer_review.down.sql`.
  - It refuses (`Employer data exists`) if any employer request exists, so data is never destroyed. Deal with real data through a forward fix instead.
  - It leaves `employer_address_changed` on `auth.users` with a no-op function, because only `supabase_auth_admin` may drop it.
- Local evidence:
  - `Audit E-03: rollback … keeps revoked grants and withdrawn vacancies`;
  - `Audit R-01`;
  - the full reverse rollback chain test;
  - `scripts/auth-owner-probe.mjs`.

## Backups

- Staging is on the Free plan, so it has no point-in-time recovery. Whether the dashboard offers a downloadable daily backup cannot be read through the tools here. The owner must check Database → Backups.
- The package changes no existing rows. Rollback restores the only modified existing object, `export_my_data`, byte-identically.
