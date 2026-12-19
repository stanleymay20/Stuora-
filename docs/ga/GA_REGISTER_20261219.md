# GISMATE GA register (2026-12-19)

**Decision: NO-GO on every platform.** Replaces the status lines of `GISMATE_GA_REGISTER_R4_20261214.md`. No percentage is given, because most launch conditions have not been tested at all.

**Evidence:** CI = GitHub Actions on the exact commit, test backend. LOCAL = this workspace. STAGING = live staging. DEVICE = physical phone.

## Mandatory conditions

| Condition | Status | Evidence or reason |
|---|---|---|
| No open critical or high security finding | **Partly verified** | None known. Staging permissions pattern-checked read only. No external penetration test |
| No release-blocking defect | **Failed until merged** | Listing search took 26 s at 20,000 listings (fix: #97) |
| No known cross-account leak | **Partly verified** | CI database tests; STAGING 17 Dec with six accounts on an older build (PR #85) |
| CI green on the exact release candidate | **Blocked** | No release candidate yet; per-pull-request results are in the review package |
| Independent review | **Blocked** | Codex limit reached; ChatGPT review pending |
| Staging acceptance | **Blocked** | Needs merge, backup and network access |
| Recovery exercise | **Partly verified** | CI, synthetic data. No backup of staging has ever been made. Files not covered |
| Performance against an agreed workload | **Not met** | LOCAL database only. No workload agreed |
| Legal documents approved | **Blocked** | Needs a lawyer and owner facts |
| Monitoring and incident procedures | **Not met** | Runbook written; monitoring does not run |
| Deployment and rollback verified | **Partly verified** | LOCAL rehearsal of two migrations; live functions match their rollback copies |
| Signed apps and device tests | **Untested** | Earlier builds (0.1.5 to 0.1.7) exist; none contains the current code |
| Owner approval for production | **Not given** | |

## By area

| Area | Decision | Completed | Still missing |
|---|---|---|---|
| Web / PWA | NO-GO | Build, offline shell, DE/EN, axe, keyboard test | merge, staging run, email, legal, real screen reader |
| iOS | NO-GO | JavaScript bundle | membership status, new build, device test |
| Android | NO-GO | JavaScript bundle, older signed build | new build, device test, Play setup |
| Backend | NO-GO | Authorization and concurrency tests | two approved migrations, two new ones, backup, monitoring |
| Employer platform | NO-GO (stays off) | 42 database tests in its suite pass | live approval, vacancy and revocation run with the owner as admin |
| AI assistant | NO-GO | Grounding, fallback and budget tests | shared budget is **not active** on staging; provider agreement |

## Defects found on 19 December

| # | Defect | Severity | State |
|---|---|---|---|
| 1 | Listing browse and search collapse as data grows | High | Fixed in #97, unreviewed |
| 2 | VBB answers never cached | Medium | Fixed in #96, unreviewed |
| 3 | Backup and monitoring never ran | High | Open: needs `main` and secrets |
| 4 | Vague words treated as items | Medium | Fixed in #92, unreviewed |
| 5 | No page titles, headings, landmarks | Medium | Fixed in #98, unreviewed |
| 6 | University code email English only | Low | Fixed with this change |
| 7 | Four unpinned workflow actions | Low | Fixed in #96 |
| 8 | Anyone can merge over red CI | Medium | Proposal written |
| 9 | Legal pages English only | Owner decision | Open |

## Load test (LOCAL, 2 cores, database only, 20 concurrent readers, 5,000 members, 20,000 listings)

| Query | Before p50 | After p50 | After p95 | After req/s |
|---|---|---|---|---|
| Browse marketplace | 26,528 ms | 92 ms | 110 ms | 216 |
| Search, no match | 26,237 ms | 56 ms | 64 ms | 360 |
| Conversations | 8 ms | 9 ms | 15 ms | 2,209 |
| Messages | 1 ms | 1 ms | 1 ms | 19,790 |
| People search | 3,740 ms | 15 ms | 22 ms | 1,358 |

Proposed target to agree: p95 under 500 ms at 20 concurrent readers through the real API. Not measured: API, sign-in, functions, uploads, web vitals.

## Corrections to earlier statements

- Apple: project records show build 0.1.7 (2) in TestFlight, so a developer membership existed. Whether it is still active is unknown.
- "iOS bundle passes" means JavaScript only, not an installable app.
