# GISMATE release evidence register

Each row is one release requirement. Dates are UTC.

**Evidence class codes:**
- **L**: local isolated test (PGlite, Node, tsc).
- **M**: mocked browser test (Playwright against `dist`, mocked backend).
- **S**: live staging verification (`uptjcspizukpjcoayhtn`).
- **D**: signed build on a physical device.
- **P**: production verification.
- **R**: read-only inspection, with no behaviour exercised.
- **—**: no evidence yet.

A requirement is evidenced only at the class named in its gate.

## Readiness verdicts (2026-12-13, evidence-based; no percentages)

| Gate | Verdict | Blocking evidence still missing |
|---|---|---|
| Private beta (15 voluntary testers) | **Not ready** | Transactional email (sender-domain decision); real multi-user acceptance on staging; E-04 applied before any employer use; legal pack reviewed (privacy notice, terms, imprint with real operator details); a production project restored and configured (currently paused; needs your authorisation); ops monitoring and backups running from `main` |
| Public beta | **Not ready** | Everything above, plus: genuine university verification (`real-two-student.spec.ts` needs two independently verified students); recovery tested with real mail; accessibility audit (WCAG 2.2 AA) and DE/EN localisation pass; leaked-password protection decision; incident and disaster-recovery runbook rehearsed |
| Web GA | **Not ready** | Everything above, plus: VBB production authorisation and live journeys; Ticketmaster commercial permission (or removal); a production domain and email identity; CSP enforcement (F-18); load and performance evidence; legal review completed by a qualified person |
| Android GA | **Not ready** | Web GA prerequisites, plus: signed build on physical devices; Google Play closed test with 12 opted-in testers for 14 consecutive days (new personal account rule); store listing and data-safety form; version bump (versionCode 8, app 0.1.7) |
| iOS GA | **Not ready** | Web GA prerequisites, plus: signed build on physical devices; Apple Developer Program membership (paid, needs your approval); TestFlight review; App Store privacy labels; version and build bump (build 2) |

All five gates are currently blocked chiefly by owner decisions, sign-ins or paid items, not by open code defects. Every known code defect found so far is fixed or has a fix awaiting approval (E-04).
 For example, L does not satisfy a gate that needs S.

| # | Requirement | Gate needs | Status | Evidence (class, date, ref) | Remaining risk / dependency | Next action |
|---|---|---|---|---|---|---|
| 0e | Branch-scoped employer QA preview | M + deploy | **Deployed** 2026-12-13 | PR #63 `6806298`: 7/7 CI green; Cloudflare deployment `3b1eed71.gismate-staging.pages.dev` for that commit; enabling conditions proven by a successful build | App-level tests blocked (network, owner session) | See `GISMATE_PHASE3_READINESS.md` |
| 0d | Emergency shutdown hides employer vacancies (E-04) | S | **Applied to staging** 2026-12-13 03:14 UTC (history 62); rehearsal passed | S: rehearsal 21/21 as expected, nothing persisted; post-apply checks pass; advisors unchanged. See `GISMATE_E04_STAGING_EVIDENCE_20261213.md` | Phase 3 blocked: no owner browser session, sandbox cannot reach staging, preview env | Owner session (Chrome) or allow-listing; preview variable |
| 0c | **Phase B: employer migrations applied to staging** | S | **Done** 2026-12-12 23:20–23:23 UTC | S: history 59 → 61 with exact file MD5s; all 12 post-checks pass; schema identical to the repository (except the documented `geo_fold`); advisors changed only as predicted; data unchanged. See `GISMATE_PHASE_B_EVIDENCE_20261213.md` | Window closed; features off | Activation request (separate approval) |
| 0b | Phase A staging rehearsal of `ac34576` (script `37e39ce4…bca4b0`) | S | **Passed** 2026-12-12 ~22:59 UTC; rolled back | S: all 26 results as expected, incl. reinstall; before (22:43:54 and 22:57:34) and after (23:00:54 UTC) snapshots identical in 10 catalogue classes, history and all data hashes; no residue | — | Phase B awaits approval |
| 0 | Phase A staging rehearsal of `a7972ce` | S | Run 2026-12-12 22:17 UTC, rolled back | S: install, disabled state, isolation, revocation, reclassification and rollback all passed; reinstall failed (R-03). Before and after snapshots identical (22:16:51 vs 22:19:06 UTC) | Re-run on the revised commit needs approval | — |
| 1 | Employer domain policy (E-01, E-03) | S | **Deployed to staging**; behaviour verified in rehearsal; live use awaits activation | L 2026-12-12: 8 audit tests, `a85a692`; they fail without the migration | Not applied on staging | Apply the staging package (needs approval) |
| 2 | Revocation withdraws vacancies (E-02) | S | L done | L 2026-12-12: `Audit E-02` ×2 | As 1 | As 1 |
| 3 | Employer rollback runs without Auth ownership (R-01) | S | L done | L 2026-12-12: `Audit R-01`; `tests/auth-owner-lifecycle.test.mjs` (non-owner, TRIGGER only) | Trigger persists after rollback as a no-op by design | Phase A rehearsal on staging (needs approval) |
| 3a | Reinstall after rollback, then revocation (R-02, R-03, R-04) | S | **S passed** on `ac34576` (rolled-back rehearsal 0b) | L 2026-12-12: `Audit R-02` ×2; recovery proof shows zero catalogue drift apart from the intended residue; second cycle identical | Staging pg 17.11 trigger-definition text is checked by the Phase A rehearsal | Phase A |
| 3b | Disabled state: badge `false`, protected RPCs `42501`, no `anon` execute | S | **S passed** (rehearsal 0b) | L 2026-12-12: `Audit R-02` (window closed), default-privilege simulation | — | Phase B step 5 |
| 4 | Concurrent approval vs reclassification | S | Reasoned only | — (PGlite is single-connection) | Interleaving not executed | Two-session staging test (package step 6) |
| 5 | Employer off by default (DB and app) | L+S | L done; S implied | L: window table empty means every RPC refuses. App: `features.employerReview` needs env `test`/`staging` **and** `EXPO_PUBLIC_GISMATE_EMPLOYERS=enabled`, which is set only in the mocked CI step | — | Re-check after apply: `select count(*) from private.employer_window` = 0 |
| 6 | Staging schema matches repo | R | Done | R 2026-12-12 21:2x: 115 indexes, 85 policies, 50 RLS flags and 73 triggers identical; 125 functions identical except a cosmetic `geo_fold` escape | Never use `db push` (history uses apply timestamps) | — |
| 7 | `cover_foreign_keys` version discrepancy | R | Resolved | R 2026-12-12: SQL MD5 `bf1fafce…` identical in repo and staging history | — | — |
| 8 | SMTP reply bounded (S-01) | L | Withdrawn, not a defect | L: core.ts line 181 pre-read cap; index.ts 20 s deadline | Non-streaming UTF-8 decode fails closed | Optional `{stream:true}` |
| 9 | GitHub access: berkehanyercizen read-only | R | Done | R 2026-12-12: permission API returns `read`; 2 owner rulesets | Webhooks, deploy keys, secrets, environments and apps not readable via this proxy | Owner checks in GitHub settings |
| 10 | CI on the revised commit | CI | See PR #62 | `a85a692`: dependency-audit, rls-authorization, trusted-media-edge, Cloudflare, Vercel and GitGuardian green; `verify` result in PR #62 | — | — |
| 11 | Transactional email (SMTP, sender identity) | S | Blocked | R 2026-12-13: Brevo, Resend and Mailtrap free tiers qualified (`GISMATE_SMTP_QUALIFICATION.md`) | No GISMATE-controlled sending domain; purchases not authorised | Owner decision (a/b/c in that doc) |
| 12 | Auth flows (confirm, recover, resend, 8-digit, expiry, replay) | S | L/M only | L: institution-email tests. M: web account specs | No live email delivery | After 11 |
| 13 | Real multi-user acceptance | S | Not started live | M: role-isolation and two-student specs exist | Needs real email or owner-created QA accounts | After 11, or owner approval of QA accounts |
| 14 | VBB journeys (Berlin, Potsdam, Brandenburg an der Havel) | S | Blocked | S 2026-12-11: journey returns 503 `FEATURE_DISABLED` (no key); production request sent by Stanley 2026-12-12 11:29 UTC, no reply as of 21:3x | `VBB_ACCESS_ID` not set | Owner sets the secret in the dashboard |
| 15 | Ticketmaster commercial permission | Legal | Not obtained | — | Migration excluded from the staging package | Draft enquiry (unsent) |
| 16 | Expo owner 2FA, credential protection | R | Unverified by Claude | Reported by ChatGPT 2026-12-12 | Needs owner sign-in | Owner screenshot or confirmation |
| 17 | Backups / disaster recovery | S | Partial (package recovery verified L) | R 2026-12-12: pre-apply snapshot (3 users, 0 listings, `export_my_data` `702ce4f9…`). The ops-monitor weekly dump is not on main, so it doesn't run | Free plan: no PITR; downloadable backups unverified | Owner checks Database → Backups; merge ops-monitor to main (owner) |
| 18 | Mobile: Android/iOS signed builds | D | — | Bundle exports reported passing (CI) | No paid builds/submissions; Play requires 12 testers × 14 days | Owner decisions |
| 19 | Legal and privacy pack | Legal | Drafted, not reviewed | — | Must not be marked complete without real review | Owner/legal |
| 20 | Accessibility (WCAG 2.2 AA), responsive, performance | M+D | Partial M | M: desktop and mobile viewport specs | No audit tool run yet | Axe pass in CI (next) |
