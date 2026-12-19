# Staging deployment plan: budget migrations, then functions (2026-12-19)

**Target:** `stuora-staging`, project `uptjcspizukpjcoayhtn`, eu-central-1, PostgreSQL 17. Nothing else.
**State:** rehearsed locally, **not executed**. It starts only after independent review and QA integration of #91–#95.

## Blocker: there is no backup yet

The approval requires a recoverable backup first. None exists:

- `ops-monitor.yml` (weekly backup, six-hourly health check) is not on `main`. GitHub runs schedules only from the default branch, so it has never run; there are no backup artifacts.
- The connected Supabase tools cannot run `pg_dump`.

**Owner step, once,** on a computer with `pg_dump` 17 and `age`:

1. `age-keygen -o gismate-backup.key` and store the key outside GitHub and chat.
2. `DB_URL='<session pooler string from the Supabase dashboard>' RECIPIENT='age1…' scripts/backup/gismate-backup.sh staging.tar.age` from a checkout that includes #91.
3. Restore it into an empty local PostgreSQL with `scripts/backup/gismate-restore.sh` (`TARGET_URL`, `IDENTITY`). It verifies row counts and hashes itself.

Storage files are not in this backup. `docs/GISMATE_BACKUP_RESTORE.md` covers them.

## Order

| Step | Action | Check | Rollback |
|---|---|---|---|
| 0 | Confirm project id and name; backup restored and verified | `get_project`; restore output | n/a |
| 1 | `20261212121000_ticketmaster_budget` | function exists; `service_role` only; table RLS on | see note |
| 2 | `20261213190000_ai_provider_budget` | as above; 3 tables, 2 limit rows | `supabase/rollback/…ai_provider_budget.down.sql` |
| 3 | Deploy `external-data` (live: v31) | signed-in event search; 401 without token; logs show no `QUOTA` | redeploy `deploy/edge-origin-20261213/patched/external-data` |
| 4 | Deploy `stuora-assistant` (live: v23) | local query uses no provider; complex query reserves and settles | redeploy `deploy/edge-origin-20261213/patched/stuora-assistant` |

On 19 December both live functions were compared file by file with those `patched/` directories: **identical**. They are the rollback packages.

**Rollback notes**
- Functions first, database second. The other way round breaks the running function.
- The Ticketmaster down script refuses while any slot is under 24 hours old (it protects the provider quota). Within that window, roll back the function only; the unused table is harmless.

## Rehearsal (isolated PostgreSQL 16, synthetic data)

Both migrations are older than one already applied on staging, so they were applied on top of every later migration, as they will be there.

- Applied in 53–57 ms. Catalogue change: 4 functions and 4 tables, nothing else.
- All four functions pin `search_path`. `anon` and `authenticated` can execute none of them. All four tables have RLS and no API-role access, including `service_role`.
- Fail-safe: second slot within 510 ms refused; slot at the 4,500/day cap refused; unknown provider, missing token count and over-limit reservation refused; unknown settlement changes nothing.
- Parallel sessions never overshoot: CI job `ai-budget-concurrency`.
- Rollback and reinstall, twice: catalogue identical to the start (421 entries).

**If the database refuses or errors:** no AI provider is called and keyword search answers; Ticketmaster reports unavailable.

## Not covered by the current approval

`20261219050000_vbb_cache` (#96) and `20261219060000_fast_visibility_rules` (#97) are new. Each needs its own approval.

## Acceptance afterwards

`docs/GISMATE_PHASE3_ACCEPTANCE_RUN.md`, six synthetic accounts, cleanup verified by the residue scan. Needs network access from the test environment to the two staging hosts.
