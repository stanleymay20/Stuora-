# Phase B evidence: employer migrations applied to staging (2026-12-12 23:20–23:23 UTC)

**Approval:** Stanley, 2026-12-13 00:19 Berlin. Staging only.

| Item | Value |
|---|---|
| Source commit | `ac3457615cb23b06b8541cc8b32f96a5c4b35ad3` |
| Evidence commit | `46683f9d0b97f60c52244d9bcc6485667019351c` (documents only; migration files identical to `ac34576`) |
| Project | `uptjcspizukpjcoayhtn` "stuora-staging", organisation `olnrnjxahvkhjkmjhavf`, eu-central-1, PostgreSQL 17.11.0.003, ACTIVE_HEALTHY |
| Applied | 1. `employer_review` → version `20261212232035`; 2. `employer_review_hardening` → version `20261212232100` |
| Not applied | `20261212121000_ticketmaster_budget` (`private.ticketmaster_slots` absent) |
| Mechanism | Supabase `apply_migration`, one transaction per file, files sent verbatim |
| Employer window | **closed** (0 rows); no feature activated |

## Checksums

| File | SHA-256 (repository) | MD5 recorded in staging history |
|---|---|---|
| `20261212120000_employer_review.sql` | `b136cfc5106e3463e74d1c543526603217754241b081b53c613d71890c856555` | `8d4c176339fa038c5e0373fe2c275b59` (= MD5 of the repository file) |
| `20261212130000_employer_review_hardening.sql` | `6382cd3fa05822e74e1f517806a10e8269c3fce9ac88e0352e2d0f0f0b32a579` | `0cab315f1a1812f231d81c3b854ac858` (= MD5 of the repository file) |

## Pre-migration snapshot (23:19:56 UTC; preserved, identical to the rehearsal baseline)

| Class | Rows | MD5 |
|---|---|---|
| Functions | 125 | `79ab5639…` |
| Function grants to clients | 51 | `eede736a…` |
| Indexes | 115 | `6b85f261…` |
| Policies | 85 | `f8e3f06c…` |
| RLS flags | 50 | `88544912…` |
| Triggers (public/private) | 73 | `9056073f…` |
| Table grants to clients | 54 | `c2daba12…` |
| Role memberships | 24 | `584e19cb…` |
| Default privileges | 24 | `668e8530…` |
| Schema privileges | 4 | `55de7376…` |

- **History:** 59 rows, max `20261212061710`, md5 `55084ad883697aee6fbb62eca61e85ba`.
- **Data:** 3 users, 3 identities, 3 profiles, 0 listings, 0 job details, 1 institution, 1 domain, 1 admin, 1 moderator, 0 reports, 0 affiliations.
- **Data hashes:** users `3638d658…`, profiles `31491e65…`, moderators `c3323d23…`, domains `af244059…`.
- **Absent:** `export_my_data` was `702ce4f9…`; there were no employer objects and no triggers on `auth.users`.

**Recovery evidence:** the passed Phase A rehearsals (see the staging package) and `scripts/employer-recovery-proof.mjs`.

## Post-migration verification (23:21–23:23 UTC)

| # | Check | Result |
|---|---|---|
| 1 | Migration history 59 → 61 | **61**; the two new entries are exactly the approved files (MD5 above); the earlier 59 entries are unchanged (md5 `55084ad8…`) |
| 2 | Expected objects | Tables: `employer_jobs`, `employer_requests`, `employer_window`. Functions (14 names, 13 new): private `check_employer_domain`, `check_employer_publication`, `employer_domain_allowed`, `employer_enabled`, `end_employer_access`, `export_my_data` (moved original, `702ce4f9…`), `revoke_reclassified_employers`, `withdraw_employer_jobs`; public `decide_employer`, `employer_requests`, `export_my_data` (wrapper), `is_employer_job`, `request_employer_review`, `submit_employer_job`. Triggers, all enabled (`O`): `users.employer_address_changed`, `listings.employer_publication_check`, `institution_email_domains.z_employer_reclassified`, `employer_requests.a_employer_domain`, `employer_requests.z_employer_withdraw` |
| 3 | Exactly one enabled employer Auth trigger | 1 enabled, with function `private.end_employer_access()`; 1 trigger on `auth.users` in total |
| 4 | Activation disabled | `employer_window` 0 rows; `private.employer_enabled()` = false |
| 5 | Anonymous access denied | `anon`: 0 executable employer functions; 0 table privileges on employer tables; calls to badge, request and export each `42501` |
| 6 | Protected actions while disabled | request, own list, review list, decide and submit each `42501`; direct table read `42501` (as an existing signed-in account) |
| 7 | Badge while disabled | `false` |
| 8 | Existing accounts, profiles, listings and permissions intact | All data counts and hashes identical; policies, table grants, role memberships, default and schema privileges identical |
| 9 | Data export | Works for an existing account: 26 keys including `employer_request` = null and `employer_jobs` = []. Run inside a block that always raised, so the rate-limit counter was not consumed |
| 10 | Security advisors | Only the predicted changes: `rls_enabled_no_policy` 15 → 18 (the 3 employer tables; intended, since no client may read them); `authenticated_security_definer_function_executable` 32 → 37 (the 5 public employer RPCs; intended, each refuses unless the owner opens the window). `auth_leaked_password_protection` unchanged (pre-existing). No new finding types |
| 11 | Schema matches the approved repository | PGlite built from `ac34576` through `20261212130000`, without Ticketmaster: indexes `de3d2e1a…` (121), policies `f8e3f06c…` (85), RLS `06ed9e0c…` (53) and triggers `767bdb6b…` (77) are **identical** to staging; functions excluding `geo_fold` `b4bda024…` (137) **identical**. `geo_fold` is the pre-existing, behaviour-equivalent escape difference documented 2026-12-12 |
| 12 | No unintended data changes | As in check 8; employer tables are all empty |

**Post-migration catalogue:**

| Class | Rows | MD5 |
|---|---|---|
| Functions | 138 | `cc99ce31…` |
| Function grants | 56 | `4c61d532…` |
| Indexes | 121 | `de3d2e1a…` |
| Policies | 85 | unchanged |
| RLS flags | 53 | `06ed9e0c…` |
| Triggers | 77 | `767bdb6b…` |
| `auth.users` triggers | 1 | `13822299…` |
| Table grants | 54 | unchanged |
| Role memberships, default and schema privileges | — | unchanged |

## Rollback (not executed; documented and rehearsed)

If ever needed, with approval:
1. Run `supabase/rollback/20261212130000_employer_review_hardening.down.sql`.
2. Then run `supabase/rollback/20261212120000_employer_review.down.sql`. It refuses while any employer request exists, restores `export_my_data` byte-identically, and leaves the inert `auth.users` trigger.
