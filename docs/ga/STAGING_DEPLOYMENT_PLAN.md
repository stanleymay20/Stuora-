# Staging deployment plan: five migrations, then two functions (2026-12-19)

**Target:** `stuora-staging`, project `uptjcspizukpjcoayhtn`, eu-central-1, PostgreSQL 17. Nothing else.
**State:** rehearsed locally, **not executed**. It starts only after independent review and QA integration of #91–#95.

## Blocker: there is no backup yet

The approval requires a recoverable backup first. None exists:

- `ops-monitor.yml` (weekly backup, six-hourly health check) is not on `main`. GitHub runs schedules only from the default branch, so it has never run; there are no backup artifacts.
- The connected Supabase tools cannot run `pg_dump`.

**Owner step, once** (PostgreSQL 17 and `age` installed; macOS: `brew install postgresql@17 age`), from a checkout of the reviewed release candidate:

```
mkdir -p ~/gismate-backup ~/gismate-key   # better: the key folder on a USB drive
scripts/backup/staging-backup-and-verify.sh ~/gismate-backup ~/gismate-key
```

It asks for the session-pooler connection string without showing it, accepts only project `uptjcspizukpjcoayhtn`, makes one consistent encrypted backup, restores it into a throwaway local database, compares every table and writes a proof file without personal data: recovery point, SHA-256, row counts, broken links. **Send only the proof file.** Keep the key apart from the backup.

Staging holds no stored files today (checked 19 December), so the database backup covers everything there except settings, secrets and function code. Auth sessions are not included: everyone signs in again after a restore.

## Order

| Step | Action | Approved? | Check | Rollback |
|---|---|---|---|---|
| 0 | Project id and name; proof file reviewed | yes | `get_project`; proof | n/a |
| 1 | `20261212121000_ticketmaster_budget` | yes | function and grants | refuses within 24 h of use |
| 2 | `20261213190000_ai_provider_budget` | yes | 3 tables, 2 limit rows | refuses within 24 h of use |
| 3 | `20261219070000_ai_budget_lock_order` (#100) | conditionally | two functions replaced | assistant off, wait 5 minutes, down script |
| 4 | `20261219050000_vbb_cache` (#96) | conditionally | typed text refused | down script, any time |
| 4a | **Gate:** `exposed-schema-probe.mjs` with `STAGING_PHASE=before` | required | PASS, or step 5 does not happen | n/a |
| 5 | `20261219060000_fast_visibility_rules` (#97) | conditionally | probe again with `STAGING_PHASE=after`; five policies, one foreign key; private schema not reachable by API | down script, any time |
| 5a | `20261220010000_conversation_owner_eligibility` (F-01) | yes, 20 December, after the gates | [package](../../deploy/delete-outcomes-20261220/README.md) | down script, any time |
| 6 | Owner sets `VBB_CACHE_HMAC_SECRET`; deploy `external-data` (live: v31) | yes, after 1 and 4 | log says `transitCache: on`; `vbb_points` confirms the station rules; event and journey search; 401 without token | **VBB off first**, see "Going back from the VBB budget"; then redeploy `patched/external-data` |
| 6a | `delete-account` (live: **v17**) | yes, 20 December, after the gates | [package](../../deploy/delete-outcomes-20261220/README.md); the new app also works with v17 | deploy its `baseline/` |
| 7 | Deploy `stuora-assistant` (live: v23) | yes, after 2 and 3 | local query uses no provider; complex query reserves and settles | redeploy `patched/stuora-assistant` |

Steps 2 and 3 belong together: without step 3 the budget has the deadlock found in review (AI-01).

On 19 December both live functions were compared file by file with those `patched/` directories: **identical**. They are the rollback packages.

**Rollback notes**
- `20261220040000_keep_verified_group_history` (R-12): **not reviewed, not approved**. After R-09. Check: a verified-only QA group with one message cannot be opened (403, message in both languages). Going back: down script; no data changes.
- `20261220030000_suspended_group_owner` (R-09): reviewed, **owner approval outstanding**. It depends on nothing else and can go last. Check afterwards with a suspended QA account: changing the group answers 403. Going back: the down script, any time; no data changes.
- `20261220020000_vbb_budget` (VBB-01): reviewed and approved on 20 December. It goes after step 5 and **before step 6**: the release candidate's `external-data` contains the budget and sends nothing to VBB without it.
- Functions first, database second. The other way round breaks the running function.
- The Ticketmaster down script refuses while any slot is under 24 hours old (it protects the provider quota). Within that window, roll back the function only; the unused table is harmless.

### Going back from the VBB budget

v31 and every other `external-data` without `take_vbb_request` can call VBB without an hourly limit. So VBB goes off before such a version comes back, and stays off with it.

1. **Switch VBB off:** owner removes the secret `VBB_ACCESS_ID` on staging (Edge Functions, Secrets). Keep it in the password manager.
2. **Restart:** redeploy the current `external-data` unchanged. The function reads secrets only when it starts, so running copies may still hold the key.
3. **Confirm:** the action `status` answers `"transit": null`, the log line `external_config` says `"transit":null`, and a journey search answers 503 `FEATURE_DISABLED`. If not, stop here; do not go on.
4. **Only now** redeploy the older function (`patched/external-data`, v31 content), read it back and repeat the check of step 3.
5. Down script `20261220020000_vbb_budget.down.sql`, only if the migration itself must go. `private.vbb_usage` and `private.vbb_limits` stay: never empty or drop them, VBB goes on counting.
6. VBB comes back in this order only: migration, function with the budget, then the secret.

The same steps are the emergency stop if VBB complains about the number of requests; steps 1 to 3 are enough.

### Directly before each function is deployed

Read all live files back and compare their SHA-256 with the package baseline, and note the live version. Any difference: **stop**, no deployment, rebuild the package.

| Function | Expected live version | Baseline |
|---|---|---|
| `external-data` | v31 | `deploy/edge-origin-20261213/MANIFEST.tsv`, `patched` |
| `stuora-assistant` | v23 | `deploy/edge-origin-20261213/MANIFEST.tsv`, `patched` |
| `delete-account` | v17 | `deploy/delete-outcomes-20261220/MANIFEST.tsv`, `baseline` |

## Rehearsal (isolated PostgreSQL 16, staging's table shapes, synthetic data)

All five were applied in this order on top of every migration staging already has, rolled back in reverse, and applied again.

- 35 to 56 ms each. Full rollback: catalogue identical to the start (421 entries). Reinstall: identical.
- Budget functions: `service_role` only. Visibility functions: `authenticated` only. Every one pins `search_path`.
- Steps 3 to 5 set `lock_timeout` to 3 seconds, so a busy table makes them fail cleanly.

**If the database refuses or errors:** no AI provider is called and keyword search answers; Ticketmaster reports unavailable.

## Acceptance afterwards

`docs/GISMATE_PHASE3_ACCEPTANCE_RUN.md`, six synthetic accounts, cleanup verified by the residue scan. Needs network access from the test environment to the two staging hosts.
