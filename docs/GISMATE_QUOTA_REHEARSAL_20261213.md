# Rollback-only staging rehearsal: 20261213150000_forget_deleted_rate_windows (2026-12-13)

**Approval:** Stanley, 16:19 CET. A rollback-only rehearsal from commit `9f69a43`, exclusively on staging `uptjcspizukpjcoayhtn`. Permanent application needs separate approval.

**Result:** **passed.** Staging is byte-for-byte unchanged by every snapshot measure. The migration is **not applied.**

## Inputs (revalidated immediately before execution)

| File | SHA-256 at `9f69a43` (local = GitHub = approved) |
|---|---|
| migration | `cc9ee4b6d40dd8ef01e4df54c7868009c2f1fab2ab8f18a65bd89a645f943ca9` |
| rollback | `61f199ea59c468fd6dc8a77566f4edf1efbe8b64c2f0fc59328457732c9f9219` |
| `tests/concurrency/rate-windows-sessions.sh` | `b9d5e74dbf16b2d9ba64cc32513f6ba43ac3ce7beefc5106e7eab3ef98703295` |
| `tests/concurrency/cluster.sh` | `02b29c4b20bfb1bb3b8b1132fabcc6b805b3b3f7f582795f6d9ae482b910e8a8` (at `9f69a43`; later commits add only an optional skip-one-migration switch) |

**Generated rehearsal:** `scripts/quota-rehearsal-gen.py`, 17,635 bytes, SHA-256 `8b9e1a620108d22792e65bda1b31c0bedf4046406a78d69f4a7cc924422e5d72`.
- The generator refuses to build if either input's checksum differs.
- It removes the migration's own `begin;`/`commit;` and refuses to build if any other transaction statement remains.
- Everything runs in **one `DO` block** that always ends in an exception, so PostgreSQL must roll back; a commit is impossible.
- Its preconditions abort if the migration objects already exist, if `auth.users` carries any trigger other than `employer_address_changed`, or if the employer window is open.
- Lock timeout: 5 s.

**Local dry run first:** the same SQL ran against a PostgreSQL 16 cluster set up like Supabase (non-superuser `postgres`, all migrations except this one). The output was identical to staging, and the before and after snapshots were identical. The dry run also caught a defect in the rehearsal script itself (the session user was set during the listing seed), which was fixed before staging.

## Rehearsal output (staging, `REHEARSAL-OK`, rolled back)

| Check | Result |
|---|---|
| Install | ok; +7 catalogue rows, 0 removed |
| Triggers enabled | `auth.users.account_rate_windows_forgotten`, `listings.listing_rate_windows_forgotten`, `service_request_windows.service_window_parent_required`, `listing_photo_attempt_windows.photo_window_parent_required` |
| Client EXECUTE grants on the 3 new functions (anon, authenticated, service_role) | **0** |
| SECURITY DEFINER with empty `search_path` | 3/3 |
| Legitimate AI quota, 6 requests | `tttttf`: 5 allowed, the 6th refused |
| External data, deletion attempt, photo attempt (account A); AI and photo (account B) | all allowed |
| Rows before deletion | A: 7 account rows + 1 listing row |
| Delete account A (via `auth.users`, as GoTrue does) | A's rows **0**; B's 5 kept; platform rows unchanged by the deletion |
| Late writes for deleted A | deletion attempt **42501**, AI false, external false, photo false, export **42501**, listing bump **42501**; rows written: **0** |
| Delete B's listing | that listing's row **0**; B's 4 account rows kept |
| Rollback | Only `F private.forget_account_rate_windows()` (now a no-op) and `T auth.users:account_rate_windows_forgotten` remain, by design: Supabase lets the migration role add a trigger on `auth.users` but not drop it. Nothing missing. Guard off |
| Reinstall over the retained trigger | catalogue **identical** to the first install |
| Re-apply (idempotency) | ok; 4 triggers, one of each |
| Cleanup after reinstall | 0 rows |
| Migration history inside the transaction | 62 (no history row written) |

## Snapshots (`scripts/quota-rehearsal-snapshot.sql`, read-only)

| Field | Before | After |
|---|---|---|
| migrations / latest / md5 | 62 / 20261213031403 / `11e90ba2…` | identical |
| catalogue rows / md5 (functions + ACLs, policies, triggers incl. auth and storage, indexes, RLS + table ACLs) | 491 / `2672b8831732fd6665b69ca931d41b7a` | identical |
| `auth.users` triggers | `employer_address_changed` | identical |
| accounts / md5 | 3 / `bd0326e1…` | identical |
| profiles, listings, admins, moderators, employer windows | 3, 0, 1, 1, 0 | identical |
| service windows / content md5 | 14 / `b04f0e877de575517eba1e8f414641a3` | identical |
| photo windows / md5 | 0 / empty | identical |
| suspended identities | 0 | identical |
| migration functions present | false / false | identical |

## Not covered on staging (by design)

- **Concurrency** needs separate sessions, which one rolled-back transaction cannot provide. It is covered by `tests/concurrency/rate-windows-sessions.sh` (17/17, and in CI as the `quota-deletion-concurrency` job).
- **Deletion through the real Supabase Auth service** (`supabase_auth_admin`) was not exercised on staging. Locally, deletion as that role passed (R0).

## Next step (needs approval)

Permanent application of `20261213150000` to staging, from the same commit and checksums. Afterwards, a read-only verification and an orphan count.
