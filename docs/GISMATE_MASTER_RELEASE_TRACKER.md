# GISMATE master release tracker

Updated 12 Dec 2026, 08:00 Berlin. Release branch `release/gismate-ga` at `beac250`
(+ this tracker). Detail per integration: [GISMATE_INTEGRATION_STATUS.md](GISMATE_INTEGRATION_STATUS.md).
Security: [GISMATE_SECURITY_REVIEW.md](GISMATE_SECURITY_REVIEW.md). Infrastructure:
[GISMATE_PRODUCTION_INFRASTRUCTURE.md](GISMATE_PRODUCTION_INFRASTRUCTURE.md).
Additional expenditure to date: **€0**.

## Readiness verdicts

| Stage | Verdict | Deciding gaps |
|---|---|---|
| Professor demonstration | **Ready with a guided script** on `gismate-staging.pages.dev` using an existing account | No real listings or messages yet; emails do not send; demonstrate sign-in, Ticketmaster events, city lookup, assistant, posting flow |
| Internal testing | **Not ready** | Transactional email; live member journeys not yet run end to end |
| Private beta | **Not ready** | Email; live end-to-end acceptance; VBB key |
| Public beta | **Not ready** | Production backend, backups and restore drill, legal review, monitoring on `main` |
| Production web release | **Not ready** | Domain, production migration, legal operator details |
| Android public release | **Not ready** | Play closed test (12 testers, 14 days) not started; account type unverified |
| iOS public release | **Not ready** | Apple membership unverified; no TestFlight build of this release |
| Unrestricted GA | **Not ready** | All of the above |

## Verified at this checkpoint (12 Dec, independently re-checked)

| Item | Evidence |
|---|---|
| Codex commits a585f69, 459f974, beac250 | CI green on all three |
| `beac250` indexes on staging | All four present; migration `20261212061710 cover_foreign_keys` recorded |
| Edge Function versions | external-data 29, stuora-assistant 21, institution-email 3, delete-account 14 (as reported) |
| Listing photos private | `listing-media` public = false; isolation check 5/5 (11 Dec) |
| 30 skipped browser tests | All conditional: 22 need the external-feeds build (CI runs them), 2 need the photo build (passed separately), 6 are single-viewport by design (PWA desktop-only, mobile hero, desktop layout checks). None are disabled to hide failures |

## Outstanding items

| Feature | Status | Env | Evidence | Root cause | Remediation | Remaining dependency | Cost | Commit | Next action |
|---|---|---|---|---|---|---|---|---|---|
| VBB journeys | Blocked | staging | Function deployed (now v29); answers FEATURE_DISABLED | Access-ID not stored | Server-side integration, tests, UI done | Owner stores `VBB_ACCESS_ID` | €0 | 1e63a14, 459f974 | Owner: Supabase → Edge Functions → Secrets (link in status doc); then real journeys Berlin, Potsdam, Brandenburg an der Havel |
| Transactional email | Blocked | staging | Auth requires confirmation; no SMTP | No sender domain or provider account | Sender options documented | Owner decides sender identity; Brevo account | €0 (Brevo Free) or domain purchase | — | Owner decision |
| Live member journeys (post, apply, join, message, report, block, suspend, export, delete) | Unverified | staging | Database rules verified in rolled-back tests | Never exercised with real sessions | Plan: three disposable QA accounts driving the deployed API | Owner must approve the database tool's confirmation prompt (timed out 12 Dec 07:4x) | €0 | — | Re-run when the owner is present |
| Supabase dashboard identity | Unverified | — | GISMATE org `olnrnjxahvkhjkmjhavf` ("Stanley Osei-Wusu", Free). Production project is named "stanleymay20@yahoo.com's Project", which Supabase uses for an account's first project | Login never confirmed | — | Owner signs in at supabase.com/dashboard, most likely with stanleymay20@yahoo.com | €0 | — | Owner confirms |
| Separate org "stanleymay20's Org" (Gmail login) | Owner attention | — | Downgraded and paused 29 Sep 2026 for an unpaid invoice of US$3.91 (WLDUHS-00027); Supabase says unpaid charges go to collections | Failed card payment | None (not GISMATE; no payment made) | Owner decides whether to settle | US$3.91 if settled | — | Owner: supabase.com/dashboard/org/pkypvduicdrzjcrbexcy/billing |
| GitGuardian incident, commit 293c72a | Resolved in code | repo | Fake SMTP password in a test fixture (`.test` host) | Literal in test | Fixture built at run time | Owner marks the incident as a false positive in GitGuardian | €0 | dbf3c07 | Owner action |
| Group files after account deletion | Blocked (feature off) | staging | Cleanup worker unscheduled | No scheduler; worker gated | pg_net enabled for scheduling | Worker token secret and a schedule | €0 | 1e63a14 | Schedule via pg_cron or Actions after the owner sets the token |
| Monitoring and backups | Partial | repo | `ops-monitor.yml` exists only on the release branch | Scheduled workflows run from the default branch only | — | Workflow must reach `main`; secrets | €0 | df86f0f | One-file pull request to `main` (owner merges) |
| External jobs | Blocked | — | Adzuna needs a paid commercial licence; BA declined | Provider terms | Member-posted jobs work | Legitimate free feed or employer submissions | €0 | — | Evaluate employer-submitted vacancies (already supported) and public-sector feeds with explicit reuse licences |
| Play closed test | Not started | Play | Internal-testing build only | — | — | 12 testers, owner sign-in | €0 | — | Owner recruits testers |
| Apple membership | Unverified | App Store | — | — | — | Owner sign-in | possibly US$99/year renewal | — | Owner checks developer.apple.com/account |
