# Operations runbook (updated 2026-12-21)

**Monitoring is not running today.** `ops-monitor.yml` must reach the default branch through a separately approved operations change, then be explicitly enabled by the owner. Missing/invalid monitoring configuration is not healthy. A skipped job is not evidence; notifications must be verified by a controlled failure drill. No production monitoring is authorized.

| Signal | Where | Act when |
|---|---|---|
| Staging Auth, anonymous Data API, static web shell | `ops-monitor`, every 6 h after approval/configuration; owner confirms receipt of failure notification | any failure, missing check, or no recent successful run |
| Backup | By hand: `scripts/backup/staging-backup-and-verify.sh`. The scheduled job refuses while the repository is public | older than 7 days |
| Function errors | Supabase logs: `request_refused`, `provider_failed`, `cache_write_failed` | repeated `UNAVAILABLE` or `QUOTA`; any `cache_write_failed` |
| AI budget | `private.ai_provider_budget` against `ai_provider_limits` | day tokens over 80% |
| Slow queries | Supabase query performance | p95 over 500 ms |

A 6-hourly check can miss short outages; schedules can also be delayed. It is not a continuous availability measurement. Proposed target for a beta: 99% monthly availability, RPO 7 days, RTO 8 hours. These are proposals; the owner decides. RPO 7 days follows from weekly backups.

## First ten minutes, any incident

1. Write down the time and what is seen. 2. Decide: data exposed? If yes, go to "Personal data". 3. Stop the harm with a switch below. 4. Then look for the cause.

| Problem | Stop the harm | Recover |
|---|---|---|
| AI fallback silent | Keep fallback off until a replacement is independently qualified and approved | verify keyword fallback, then qualify a replacement separately |
| AI assistant wrong or costly | Edge secret `STUORA_AI_ASSISTANT` off; the app falls back to keyword search | redeploy the last good version |
| Event or VBB provider failing | remove the relevant secret; for VBB restart the function and confirm runtime is disabled, following the staging deployment plan | VBB stays disabled until the reviewed budget/function, confirmed limits and separately authorized reactivation; other providers only after qualification |
| Employer platform abused | delete the row in `private.employer_window`; vacancies disappear at once | reopen deliberately |
| Abusive member | suspend in the moderation queue | lift with a reason |
| Bad function deploy | redeploy the recorded previous package | fix, review, redeploy |
| Failed migration | almost all run in one transaction, so nothing is half applied (exceptions: `enable_pg_net`, `cover_foreign_keys`) | fix and retry; use the paired `supabase/rollback` file only after the functions are rolled back |
| Bad web release | roll back to the previous deployment in Cloudflare Pages | fix forward |
| Database lost or damaged | stop writes; do not restore over it | restore the backup into a new empty project, verify, then switch |
| Sign-in email not arriving | check Brevo status and daily limit; do not raise limits in a hurry | resend after recovery |
| Account deletion fails | the app says what was and was not deleted; keep the request | retry, then delete by hand using the account id only |

## Personal data

1. Contain: disable the feature or revoke the key. Keep the logs.
2. Record what data, how many people, from when to when.
3. The GDPR allows 72 hours from becoming aware to notify the supervisory authority, unless risk to people is unlikely. If risk is high, tell the people affected too. Get legal advice early.
4. Rotate any exposed key. Write up the cause within a week.

**Never tested:** every procedure above except backup restore, which is drilled in CI on synthetic data.

## Staging health check: qualification before enabling

1. Review the exact code and full CI. The monitor requires the exact `stuora-staging` URL and a publishable key. It checks Auth health (200), a bodyless HEAD on the existing RLS-protected listings API (200/206), and the static QA web shell (200 and expected GISMATE startup marker). 401, 403, 429, 5xx, redirects, timeouts, missing configuration or the wrong website fail. The QA host and project are fixed; no provider calls, user accounts, listing contents, API response bodies, or production endpoints are involved. A SQL catalogue read confirmed anon SELECT on listings with RLS enabled on 21 December; **live HTTP behavior of this new monitor remains to be demonstrated**.
2. From an approved network with Node 22.13+ and a checkout, the owner can set `GISMATE_STAGING_URL` to the exact staging URL and enter the publishable key in their environment, then run `node scripts/ops/staging-health.mjs`. Do not use a secret/service-role/JWT key, or share keys/logged private data. A successful result proves liveness only, not auth delivery, signed-in privacy, provider quotas, or full acceptance.
3. With owner approval, after landing the workflow on the default branch, configure the two staging-only GitHub Actions secrets and set `GISMATE_STAGING_MONITOR_ENABLED=true`. No production credentials should be configured. Check Actions allowance before enabling. Verify a successful real run, record time and exact revision, and record the next expected check. No action was taken on any setting here.
4. Run the manual `simulate_health_failure` input once with owner authorization; it makes no network requests and cannot run a backup. Verify the owner actually receives a failure notification and records the incident timestamp. If no alert arrives, treat alerting as unqualified and correct notification delivery. Do not intentionally degrade the live service.
5. Keep `GISMATE_REMOTE_BACKUP_APPROVED` unset until private backup storage is separately selected/approved. The existing remote backup job refuses public repositories and is not qualified by this check. Local encrypted backup and restore remain the non-negotiable deployment gate.

**Evidence status:** tests use mocked HTTP fixtures only; the CI web export is separately checked for the exact shell marker. No monitoring schedule, live failure drill, remote backup, or production change is authorized by this document.
