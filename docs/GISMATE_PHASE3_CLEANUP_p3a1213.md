# Phase 3 run p3a1213: UUID-scoped cleanup (prepared for approval, not executed)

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
