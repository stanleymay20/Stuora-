# Interim staging monitoring without main (21 Dec 2026)

Status: **prepared, not active.** Staging only. No merge to main, no production, no new service, no cost.

## Why an interim solution
`ops-monitor.yml` is scheduled, and GitHub runs scheduled workflows only from the default branch.
Merging to main to switch it on is not authorized, so the GitHub schedule cannot run yet.

## Recommended: a Claude scheduled task (owner's existing account)
A scheduled task in the owner's Claude account runs `scripts/ops/staging-health.mjs` from the
QA branch every 6 hours and notifies the owner's phone (Claude app push) only when a check fails.
- Checks: Auth health, anonymous Data API (`listings` HEAD), static web shell. Read-only; only the public
  publishable key; no accounts, no member data, no provider calls (VBB/AI never touched).
- Verified from the Claude workspace on 21 Dec 21:40 CET: 3/3 PASS (auth 1046 ms, data API 862 ms,
  web 304 ms); failure drill (`--simulate-failure`) exits 1 without network requests.
- Cost: none beyond the owner's existing Claude plan usage (a few seconds per run).
- Limits: depends on Claude's scheduler, the workspace's network allowlist and the push setting in the
  Claude app; it is liveness, not functional acceptance; it does not cover production.
- Off switch: delete the scheduled task. Nothing to roll back in GitHub, Supabase or Cloudflare.

Qualification (after the owner approves creating it):
1. Create the task (prompt below), run it once manually: expect PASS and no notification.
2. Notification drill: run once with `--simulate-failure`; expect a push on the owner's phone.
3. Record both results in the register as LIVE monitoring evidence for staging only.

Prompt for the task:
> Clone https://github.com/stanleymay20/Stuora- at branch qa/employer-e04 (read only). Run
> `GISMATE_STAGING_URL=https://uptjcspizukpjcoayhtn.supabase.co GISMATE_STAGING_PUBLISHABLE_KEY=<public staging
> publishable key> node scripts/ops/staging-health.mjs`. If it prints "liveness passed", stop and send nothing.
> Otherwise send the owner one short message with the failing check names and HTTP status. Never call any
> other endpoint, sign in, write anything, or touch production.

## Alternatives considered
| Option | Why not now |
|---|---|
| Merge `ops-monitor.yml` to main | Needs separate owner approval (main) |
| Supabase `pg_cron` + `pg_net` on staging | Needs a migration; no alert delivery without email |
| Cloudflare Worker cron (free tier) | New infrastructure on the account: material change needing approval |
| UptimeRobot or similar | New external service/account |

## Production
Not covered. Production monitoring is decided together with the launch approval.
