# Staging deployment plan — current handoff (21 December 2026)

**Target:** `stuora-staging`, project `uptjcspizukpjcoayhtn`, eu-central-1, PostgreSQL 17. No production authorization.

**STOP — the first nine-migration and three-function rollout was completed on 21 December, 17:36–17:50 CET. Do not replay those SQL files or deploy their older function packages.** The authoritative live results and approvals are in [GA_READINESS_REGISTER.md](GA_READINESS_REGISTER.md). The historical order and rollback cautions below are retained for incident reference only.

## Current baseline (previous live run and read-only recheck on 21 December)

- 72 recorded migrations; `external-data` v34, `delete-account` v20, `stuora-assistant` v26. Live function version counters can change when re-deployed: verify bundle content, not numbering alone.
- Three existing accounts, zero listings, reports, storage objects and employer-window rows on last read-only recheck. Do not assume those counts stay fixed; reconcile any differences before executing.
- R-15 migration absent. VBB disabled at runtime in the first acceptance run; keep `VBB_ACCESS_ID` absent (no live provider load, no reactivation without limits confirmed).
- Backup of the **pre-first-rollout** baseline passed at 17:31 CET (58 tables, 3 accounts). This does **not** substitute for a fresh verified backup of the current baseline before subsequent mutations. The live register documents its own recorded counts and evidence.
- QA base before the combined candidate: `8d3c4cf4c64d8a9389aaceba257ffe8d2f62d43a`. Combined candidate [#137](https://github.com/stanleymay20/Stuora-/pull/137), reviewed head `f94427a0b7070bd107efa5a5d194ca39f26c3f08`, tree `bd03afaf8134fa17ea0f7b8590fa14c452ec69e0`. Merged into QA-only commit `845ba9394615d8682d8fb5a982b0e6e06317029b` after 12/12 candidate checks and completed independent review; GitHub confirmed the identical tree. Merged-commit CI rerun was pending at last check. Verify updated CI, actual QA head/tree and owner authorization at action time. This runbook is not authorization for new staging changes.

## Next staging changes: separate owner authorizations required

| Item | Exact action | Approval | Post-change evidence |
|---|---|---|---|
| R-15 / #132 | Apply `supabase/migrations/20261221090000_republish_after_suspension.sql` once | Not assumed; get explicit staging-only approval | Owner can deliberately republish only listings closed by a suspension after lift; explicit moderator removal cannot be republished, employer vacancies excluded; job/trip/event review restored; no cross-account access. Confirm three race cases from CI and live synthetic acceptance. |
| R-16 / #133 | Deploy only reviewed `supabase/functions/stuora-assistant` bundle to staging | Separate explicit approval | Grounded German/English matching including `Leselampe`, TV/PC, quoted literal and injection refusal; local/simple branch and provider budget reserve/settle, no expanded access. |
| R-12 / #134 | Named, short synthetic verified-student test | Explicit authorization for a named run with scope and cleanup | [R12_LIVE_TEST_PLAN.md](R12_LIVE_TEST_PLAN.md) — no real university mailbox, expiry and mandatory cleanup residue checks. |
| Employer / #136 | Bounded staging-only employer window | Separate explicit approval; administrator participates | [EMPLOYER_OWNER_WALKTHROUGH.md](EMPLOYER_OWNER_WALKTHROUGH.md) — approve, reject, publish and revoke; close window, delete fixtures, verify cleanup. |

## Gates before any new staging deployment

1. **G1:** Confirm independently reviewed exact QA release candidate, all required CI and external security checks green (including GitGuardian). Record actual QA rollback SHA/tree. Stop if code differs from reviewed tree.
2. **G2:** Take fresh encrypted staging backup **after** confirming target and before writing; local restore/complete proof must pass. Keep the key separately from the backup. Confirm no material baseline changes since recovery point, otherwise repeat. No database URL, password, encrypted archive or private key in chat or public repo. Only the proof file is shared.
3. **G3:** Confirm current Supabase Data API dashboard exposes only `public` and `graphql_public`, and the live refusal checks still pass for restricted schemas.
4. **G4:** Repeat the actual signed-in security probe only within separately authorized synthetic test scope; exact identity, 96/96, no restricted function or unrelated data access, cleanup and evidence. Prior 24-hour-limited evidence is not indefinite.
5. **G5:** Read staged functions back and compare the exact live bundled bytes against the previous known-good QA bundle and separately prepared rollback package. Baseline v34/v20/v26, do not infer equality from version numbers. Test rollback locally. Recheck all three database function hashes below. Stop on mismatch.

### Local backup

From a checkout of the reviewed QA candidate with PostgreSQL 17 client/server, `age`, Python and Git:

```bash
mkdir -p ~/gismate-backup ~/gismate-key
scripts/backup/staging-backup-and-verify.sh ~/gismate-backup ~/gismate-key
```

Prefer a separate key medium; the script prompts privately for the staging session-pooler connection string and refuses another project. It restores to a throwaway local database and checks row content, catalogue and links. Send only the proof file. If files are present, also follow [STORAGE_OBJECT_RECOVERY.md](STORAGE_OBJECT_RECOVERY.md). Secrets and settings are not in the database archive; capture approved non-secret configuration and maintain secrets privately. Scheduled backups are not qualified and must not be stored as public-repository artifacts.

### R-15 preflight guards

Check migration absence (not just migration-history naming), target, and exact three function bodies. The reviewed SQL is transactional, has a 3-second lock timeout and refuses unexpected body hashes:

| Function | Expected baseline MD5 |
|---|---|
| `private.enforce_listing_integrity()` | `cebb5e1181b149faab2149cb09111797` |
| `public.lift_suspension(uuid,text)` | `4a1e447bd73ef185cb4b506426e6d5b9` |
| `public.moderate_report(uuid,text,text)` | `3907d80573f7a3c69b637d14a4446422` |

After reviewed SQL is applied once, confirm private ledger RLS, no grants, RPC execute rights, exact body hashes for the new version, and migration history. Run acceptance under synthetic accounts only. Rollback: reviewed `supabase/rollback/20261221090000_republish_after_suspension.down.sql` restores prior function bodies and drops the eligibility ledger. **It does not reverse already republished listings.** Inspect affected synthetic or actual rows, require scoped approval for any data remediation, and reconcile migration history; never blindly drop or restore data. Revert/disable the UI depending on the new RPCs before removing the RPCs. No production rollback.

### R-16 function rollout

Capture current v26 content, compare every deployed file with known-good reviewed QA baseline and preserve exact rollback bundle securely. Verify assistant budget schema and provider configurations; no new model, key, provider mode or limit. Deploy only the independent-reviewed assistant bundle, read it back, then rerun the German lamp/short-item and English search examples with controlled staging data. If a failure, stop and redeploy verified v26-equivalent content, then repeat baseline checks. No change to other Edge Functions.

### Follow-up tests

Use [R12_LIVE_TEST_PLAN.md](R12_LIVE_TEST_PLAN.md) and [EMPLOYER_OWNER_WALKTHROUGH.md](EMPLOYER_OWNER_WALKTHROUGH.md) only under separate approvals. Run `docs/GISMATE_PHASE3_ACCEPTANCE_RUN.md` where applicable, record test IDs with LIVE vs CI vs LOCAL classes, and prove account/fixture/ledger residue is zero or explain any legitimate retained records. Live API performance target remains p95 below 500 ms with 20 readers; realistic-volume local results cannot prove hosted performance. No load on VBB or AI providers.

After each approved change, record evidence, before/after hashes and versions, restore point, rollback status and unresolved failures in the single [GA_READINESS_REGISTER.md](GA_READINESS_REGISTER.md). Keep CSP report-only until signed-in workflows pass, employer window closed outside a named test, VBB disabled, and public GA NO-GO while email, legal, real-device and recovery/monitoring gates remain open.

---

## Historical rollout order (executed — do not repeat)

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
| 5b | `20261220020000_vbb_budget` (VBB-01) | yes, conditional | Budget functions and caps; fail closed; usage counters retained | Down script only after VBB disabled and rollback gate below |
| 5c | `20261220030000_suspended_group_owner` (R-09) | yes, conditional (21 Dec) | Suspended QA owner cannot change group; 403 | Down script |
| 5d | `20261220040000_keep_verified_group_history` (R-12) | yes, conditional (21 Dec; after R-09) | Opening a verified-only group with history is refused; verify race cases and outsider isolation | Down script |
| 6 | Owner sets dedicated `VBB_CACHE_HMAC_SECRET` only if needed; deploy budget-aware `external-data` (live: v31) **with VBB_ACCESS_ID absent** | yes, after 1, 4 and 5b | status and logs confirm transit null; journey request returns feature disabled; event flow and 401 without token; test VBB limits offline until separately authorized reactivation | **VBB off first**, see "Going back from the VBB budget"; then redeploy `patched/external-data` |
| 6a | `delete-account` (live: **v17**) | yes, 20 December, after the gates | [package](../../deploy/delete-outcomes-20261220/README.md); the new app also works with v17 | deploy its `baseline/` |
| 7 | Deploy `stuora-assistant` (live: v23) | yes, after 2 and 3 | local query uses no provider; complex query reserves and settles | redeploy `patched/stuora-assistant` |

Steps 2 and 3 belong together: without step 3 the budget has the deadlock found in review (AI-01).

On 19 December both live functions were compared file by file with those `patched/` directories: **identical**. They are the rollback packages.

**Rollback notes**
- `20261220040000_keep_verified_group_history` (R-12): independently reviewed at #125 head `3c0a84622d942a37aee2928742b76ed9de65b6aa` and owner-approved 21 December, conditionally. After R-09. Check: a verified-only QA group with one message cannot be opened (403, message in both languages). Going back: down script; no data changes.
- `20261220030000_suspended_group_owner` (R-09): reviewed and conditionally owner-approved 21 December. Apply before R-12. Check afterwards with a suspended QA account: changing the group answers 403. Going back: the down script, any time; no data changes.
- `20261220020000_vbb_budget` (VBB-01): reviewed and approved on 20 December. It goes after step 5 and **before step 6**: the release candidate's `external-data` contains the budget and sends nothing to VBB without it.
- Functions first, database second. The other way round breaks the running function.
- The Ticketmaster down script refuses while any slot is under 24 hours old (it protects the provider quota). Within that window, roll back the function only; the unused table is harmless.

### Going back from the VBB budget

v31 and every other `external-data` without `take_vbb_request` can call VBB without an hourly limit. So VBB goes off before such a version comes back, and stays off with it.

1. **Switch VBB off:** owner removes the secret `VBB_ACCESS_ID` on staging (Edge Functions, Secrets). Keep it in the password manager. Its absence was confirmed in the dashboard on 21 December; v34 runtime disablement was later demonstrated in the live acceptance run. Secret removal alone is not proof. Repeat confirmation before function deployment or any rollback; avoid journey calls while old instances may retain the key.
2. **Restart:** redeploy the current `external-data` unchanged. The function reads secrets only when it starts, so running copies may still hold the key.
3. **Confirm:** the action `status` answers `"transit": null`, the log line `external_config` says `"transit":null`, and a journey search answers 503 `FEATURE_DISABLED`. If not, stop here; do not go on.
4. **Only now** redeploy the older function (`patched/external-data`, v31 content), read it back and repeat the check of step 3.
5. Down script `20261220020000_vbb_budget.down.sql`, only if the migration itself must go. `private.vbb_usage` and `private.vbb_limits` stay: never empty or drop them, VBB goes on counting.
6. VBB comes back in this order only: reviewed migration, verified budget-aware function, confirmed access-ID limits and separately authorized reactivation, then the secret. No live provider load testing.

The same steps are the emergency stop if VBB complains about the number of requests; steps 1 to 3 are enough.

### Historical pre-rollout function baselines (not current)

Read all live files back and compare their SHA-256 with the package baseline, and note the live version. Any difference: **stop**, no deployment, rebuild the package.

| Function | Expected live version | Baseline |
|---|---|---|
| `external-data` | v31 | `deploy/edge-origin-20261213/MANIFEST.tsv`, `patched` |
| `stuora-assistant` | v23 | `deploy/edge-origin-20261213/MANIFEST.tsv`, `patched` |
| `delete-account` | v17 | `deploy/delete-outcomes-20261220/MANIFEST.tsv`, `baseline` |


