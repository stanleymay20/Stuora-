# Phase 3 run p3a1213: UUID-scoped cleanup (approved 19:29, EXECUTED on staging)

**Why:** Phase 3 cannot continue while this sandbox cannot reach the two staging hosts (`uptjcspizukpjcoayhtn.supabase.co`, `qa-employer-e04.gismate-staging.pages.dev`). Stanley's instruction (19:11): rather than leave the QA accounts indefinitely, prepare the exact cleanup for approval.

**Use only if Phase 3 is abandoned.** If network access is granted first, the accounts are deleted through the app (`delete-account`) instead, which also tests deletion.

## What runs

| Step | Statement | SHA-256 | Effect |
|---|---|---|---|
| 1 | `scripts/quota-rehearsal-snapshot.sql` + ledger pre-check (read-only) | — | Baseline; confirm the 6 accounts and the 3 ledger records exist and carry the run's labels |
| 2 | `.local/qa-cleanup-p3a1213.sql`, verbatim | `1813dcadf1dc163d7f8e643c6e9a78aa827864faf6e0943f869ee7af7ffd3a86` | One transaction (below) |
| 3 | `.local/qa-residue-p3a1213.sql` (read-only) | `a9e5d8fc6ae8109ffccae4d254c5e70bfaec888e097f510fe078eb57ca933db4` | Zero-residue check over the run's UUIDs and email fingerprints |
| 4 | Ledger check (read-only) | — | `761b533d…`, `2c473379…`, `89bd9d53…` absent; existing student group fingerprint `62339472…` unchanged; 3 pre-existing accounts unchanged |

**What step 2 does, in one transaction:**
1. Locks the six manifest accounts.
2. Aborts without deleting anything if any remaining account lacks this run's QA metadata for its exact role, or is a platform administrator.
3. Removes the QA moderator's moderator row (only that one).
4. Deletes the six accounts by exact UUID. Never by email pattern.
5. Removes any remaining per-account rate-limit rows. The staging trigger normally does this already.
6. Reports removed, already absent, remaining and rate rows.

Everything else follows the cascades verified on staging's live foreign keys: profiles, listings, listing details, groups, memberships, identities and sessions.

## Local rehearsal (byte-identical package, PostgreSQL 16, Supabase role split)

**Script:** `scripts/qa-cleanup-rehearsal.sh`.
- The package's account SQL is applied, then member A's same three records and the same quota usage (an AI request and an export) are recreated.
- An unrelated "real" account is added to prove it survives.

| Check | Before | After |
|---|---|---|
| QA accounts | 6 | **0** (removed 6, already absent 0, remaining 0) |
| Listings / groups / memberships | 2 / 1 / 1 | **0 / 0 / 0** |
| Member A's rate-limit rows | 3 | **0** (removed by the deletion trigger; the cleanup's own step found 0) |
| Auth identities | 6 | **0** |
| Unrelated account | 1 | **1** (untouched) |
| Residue check | — | **223 columns, 0 unchecked, 0 references** |

## Expected on staging, and how retention is classified

- **Ledger:** all three records gone; the original group untouched.
- **Residue check:** 0 references in public, private and storage. In `auth`, Supabase's own audit log (`auth.audit_log_entries`) records the sign-ins and logout by user id.
  - That is **platform retention**, reported with its counts as a qualified result, not zero residue.
  - It was not present in the local rehearsal (no GoTrue).
- **Moderation evidence:** none was created in this run (0 reports, 0 suspensions, 0 activity reviews), so nothing of that kind is retained or deleted.

## Not done by this cleanup

The real-Auth deletion path (`delete-account` through Supabase Auth) stays **untested** if this fallback is used. It remains a Phase 3 item for the next run.

## Executed (2026-12-13, ~19:35 Berlin, staging `uptjcspizukpjcoayhtn` only)

**Approval:** Stanley 19:29, Option 2, file SHA-256 `1813dcadf1dc163d7f8e643c6e9a78aa827864faf6e0943f869ee7af7ffd3a86`.

**Pre-checks (read-only), all as expected:**
- **Checksums:** cleanup `1813dcad…3a86` and residue `a9e5d8fc…db4` match.
- **Project:** `stuora-staging`, ACTIVE_HEALTHY, 63 migrations.
- **The six accounts:** present, with `qa_run=p3a1213` and the exact `qa_role`. All `account_kind=student` and `student_status=unverified`. None is a platform administrator; only the QA moderator is a moderator.
- **Every foreign key** into `auth.users`, `profiles`, `listings` and `student_groups` was counted for the run's 9 UUIDs:
  - identities 6, profiles 6, listings 2, job/marketplace details 1+1, moderator 1, group 1, memberships 1+1;
  - `private.action_limits` 1 and `private.student_group_action_limits` 1, both member A's own rate rows from A2 (cascade).
  - **0 rows through any SET NULL link** (reports, suspensions, reviews, employer/institution reviewers), so no moderation evidence was involved.
  - The two `*_action_limits` rows were not named in this package beforehand. They were judged expected (the run's own cascade children, owned only by member A).
- **Survivor baseline (full-row md5):**

| What | md5 |
|---|---|
| Original users (3) | `72f03d4b…` |
| Profiles | `1cb8af04…` |
| Identities | `496e1f74…` |
| Original group (1) | `d40309b1…` |
| Its members | `74299e73…` |
| Moderators (excluding QA) | `3faa37db…` |
| Admins (1) | `52bd99eb…` |

- **Counts:** service windows 17 (14 baseline + 3 QA); 0 reports, suspensions, conversations and messages; 0 QA storage objects.

**Execution:**
- The file was executed as one transaction. The statements were copied verbatim from the checksummed file into the SQL tool; the tool sends text, so the hash applies to the file, not the transmitted bytes.
- Result: `qa_accounts_removed 6, already_absent 0, remaining 0, rate_windows_removed 0`. The last figure is 0 because the deletion trigger of migration `20261213150000` had already removed member A's 3 windows.

**Post-checks (read-only):**

| Check | Result |
|---|---|
| Residue script (verbatim) | **416 columns checked, 0 unchecked, 0 cells with references** (public, private, auth, storage; UUIDs and email fingerprints) |
| Survivors | users, profiles, identities, group, members, moderators, admins: **all md5 identical** to the pre-check |
| Ledger | 2 listings and 1 group absent; 0 listings remain on staging |
| Rate rows | service windows 14 (= original baseline); `action_limits` 0; `student_group_action_limits` 1, owned by an original account (not QA) |
| Other | reports 0, suspensions 0, migrations 63 |

**Legitimate platform retention, outside the database:**
- **Supabase Auth audit events.** `auth.audit_log_entries` holds 0 rows project-wide, so this project's Auth events (sign-ins, logout, deletions) live in Supabase's log service. They expire under the plan's log retention and are not user data in the application.
- **Edge Function, API and Cloudflare Pages request logs** of the run, on the same basis.
- **Groq.** One AI-0 request ("Jobs in Berlin", QA content only, no personal data) was processed under Groq's API data policy.

**Untested:** the real `delete-account` path and every multi-account test. See `GISMATE_PHASE3_RESULTS_p3a1213.md`.
