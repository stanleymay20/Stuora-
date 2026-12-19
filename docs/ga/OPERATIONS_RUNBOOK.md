# Operations runbook (2026-12-19)

**Monitoring is not running today.** `ops-monitor.yml` must reach `main` and have its secrets set. Until then nobody is told when something breaks.

| Signal | Where | Act when |
|---|---|---|
| Auth and API up | `ops-monitor`, every 6 h (a failure emails the owner) | any failure |
| Backup | By hand: `scripts/backup/staging-backup-and-verify.sh`. The scheduled job refuses while the repository is public | older than 7 days |
| Function errors | Supabase logs: `request_refused`, `provider_failed`, `cache_write_failed` | repeated `UNAVAILABLE` or `QUOTA`; any `cache_write_failed` |
| AI budget | `private.ai_provider_budget` against `ai_provider_limits` | day tokens over 80% |
| Slow queries | Supabase query performance | p95 over 500 ms |

A 6-hourly check means up to 6 hours before an outage is noticed. Proposed target for a beta: 99% monthly availability, RPO 7 days, RTO 8 hours. These are proposals; the owner decides. RPO 7 days follows from weekly backups.

## First ten minutes, any incident

1. Write down the time and what is seen. 2. Decide: data exposed? If yes, go to "Personal data". 3. Stop the harm with a switch below. 4. Then look for the cause.

| Problem | Stop the harm | Recover |
|---|---|---|
| AI fallback silent | Logs show `provider_disabled`: set `CLOUDFLARE_AI_MODEL` to a listed model | test one question |
| AI assistant wrong or costly | Edge secret `STUORA_AI_ASSISTANT` off; the app falls back to keyword search | redeploy the last good version |
| Event or VBB provider failing | remove that provider's secret; the app shows a notice | restore the secret |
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
