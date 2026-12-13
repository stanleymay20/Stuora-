# 20261213150000_forget_deleted_rate_windows: applied to staging (2026-12-13)

**Approval:** Stanley, 17:26 CET. Permanent application from commit `9f69a43`, exclusively to staging, under conditions 1–7. Rehearsal evidence: `GISMATE_QUOTA_REHEARSAL_20261213.md`.

**Result:** applied and verified. No unexpected difference.

## 1. Revalidation immediately before execution

| Check | Result |
|---|---|
| Project | `uptjcspizukpjcoayhtn`, name `stuora-staging`, eu-central-1, PostgreSQL 17.11, `ACTIVE_HEALTHY` (not production `mljmifovcthvtuquvyzf`) |
| Migration SHA-256 (at `9f69a43` = working tree = GitHub) | `cc9ee4b6d40dd8ef01e4df54c7868009c2f1fab2ab8f18a65bd89a645f943ca9` |
| Rollback SHA-256 (same three sources) | `61f199ea59c468fd6dc8a77566f4edf1efbe8b64c2f0fc59328457732c9f9219` |
| Baseline (`scripts/quota-rehearsal-snapshot.sql`) | All 20 fields identical to the rehearsal baseline: 62 migrations, catalogue 491 entries `2672b883…`, 3 accounts `bd0326e1…`, 0 listings, 1 admin, 1 moderator, 0 employer windows, 14 rate-limit rows `b04f0e87…`, 0 photo rows, 0 suspended identities |

## 2. Application

- **Mechanism:** Supabase `apply_migration`, name `forget_deleted_rate_windows`, file sent verbatim (one transaction), the same mechanism as Phase B and E-04.
- No bulk synchronisation and no other statement.
- **Recorded version:** `20261213162715` (Supabase assigns the version at application time; the repository file keeps `20261213150000`).

## 3. Verification after application

| Condition | Result |
|---|---|
| Migration history | **62 → 63**; latest `20261213162715 forget_deleted_rate_windows`, previous `20261213031403 employer_shutdown` |
| Four triggers, all enabled (`O`) | `auth.users.account_rate_windows_forgotten`, `public.listings.listing_rate_windows_forgotten`, `private.service_request_windows.service_window_parent_required`, `private.listing_photo_attempt_windows.photo_window_parent_required` |
| `auth.users` triggers | `account_rate_windows_forgotten`, `employer_address_changed` |
| Three functions: SECURITY DEFINER, `search_path=""` | `forget_account_rate_windows` `b9dfc955…`, `forget_listing_rate_windows` `305c7a8a…`, `require_rate_window_parent` `89072cce…`: **identical** to a local install of the approved file |
| EXECUTE for anon, authenticated, service_role | **0** of 9 |
| Catalogue | 498 entries = 491 + exactly the 7 new objects; with those removed, the hash is **identical** to the baseline (`2672b8831732fd6665b69ca931d41b7a`). No unrelated function, policy, trigger, index, RLS or table ACL changed |
| Data | 3 accounts (same hash), 3 profiles, 0 listings, 1 admin, 1 moderator, 0 employer windows, 14 rate-limit rows (same content hash), 0 photo rows, 0 suspended identities |
| Orphaned rate-limit rows | **0** (account rows and listing rows) |
| Behaviour (temporary accounts inside a transaction forced to roll back; data verified unchanged afterwards) | AI `tttttf` (6th refused); external, deletion attempt and photo allowed; account A 8 rows → **0** on deletion; account B keeps 5; platform rows unchanged; late writes: deletion attempt **42501**, AI false, external false, photo false, export **42501**, 0 rows written; listing deletion removes its row |

## 4. Rollback procedure (needs approval; not executed)

1. Revalidate the rollback checksum (`61f199ea…`) and take a snapshot.
2. Apply `supabase/rollback/20261213150000_forget_deleted_rate_windows.down.sql` verbatim via `apply_migration` (name `rollback_forget_deleted_rate_windows`).
3. Expected result:
   - The two guard triggers, the listing trigger, `require_rate_window_parent` and `forget_listing_rate_windows` are dropped.
   - `forget_account_rate_windows` becomes a no-op. Its `auth.users` trigger **remains**, because Supabase lets the migration role add a trigger on `auth.users` but not drop it. Account deletion keeps working.
   - History gains a rollback entry; the forward entry stays (history is append-only).
4. Verify the catalogue equals the baseline plus exactly those two retained objects, as in the rehearsal.
5. Reinstalling later re-applies the same file. Its guard accepts the retained trigger only if it is exactly this one and enabled (rehearsed: identical to the first install).
6. Data impact: none. Rows already deleted by the triggers were orphaned rate-limit rows with no purpose.

## 5. Still open

- **Real deletion through the deployed Supabase Auth service** (GoTrue as `supabase_auth_admin`): Phase 3, with a QA account (Codex's stated limitation). Locally the same role passed (R0).
- **Concurrency:** CI job `quota-deletion-concurrency` (17/17); it cannot be exercised in one staging transaction.
