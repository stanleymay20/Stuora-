# GISMATE GA register: Round 4 (14 Dec 2026)

Supersedes the release tracker in #59 and the readiness lines of `GISMATE_GA_BLOCKERS_20261213.md` where they disagree.
Evidence classes: **M** = mocked or local CI, **S-DB** = staging database, **S-App** = live staging app, **D** = physical device, **P** = production. A class is never upgraded: mocked passes are not acceptance.

## Verdicts per release stage

| Stage | Verdict | Why (evidence) |
|---|---|---|
| Review candidate #81 (code quality) | **GO for review** | #81 @ `64f9b4e`: CI 8/8 success ([run 49300017529](https://github.com/stanleymay20/Stuora-/actions/runs/49300017529)). 44 open PRs contained; every CI job and both concurrency checks kept (superset of every tip); no tests deleted; no unexplained skips (§ Security) |
| Integration into `qa/employer-e04` → `release/gismate-ga` (steps 1–6) | **GO, conditional on owner approval** | Checkpoints CP1, CP2, CP3 and CP6 green on CI; CP4 and CP5 failed only on the since-fixed ExternalFeed test defect. #67 must first take #64 (13 commits) |
| Staging deployment of #76 | **NO-GO until approved** | Preconditions verified read-only (live v16, ezbr `6d40b9e9…`, stuora-staging). Authorisation missing (owner only) |
| Staging acceptance (Phase 3, S-App) | **NO-GO: not executed** | 0 live journeys run this round. Blocked on: QA-account creation approval, host access (sandbox cannot reach staging), SMTP sending domain |
| Web GA (`main`) | **NO-GO** | Needs: integration done; Phase 3 S-App passed in DE and EN; deletion live-tested on synthetic accounts; SMTP domain; legal review; #58 and branch protection |
| iOS GA | **NO-GO** | No D evidence for current code (TestFlight 0.1.7 (2) predates it); EU trader declaration pending; renewal unverified |
| Android GA | **NO-GO** | No D evidence; Play setup 0/12; 0 of 12 closed testers × 14 days |
| Production backend | **NO-GO / untouched** | `mljmifovcthvtuquvyzf` paused; no production change made or proposed |

## Blockers (open)

| # | Blocker | Owner | Evidence needed |
|---|---|---|---|
| B1 | Approve integration steps 1–7 (merges) | Stanley | merge commits plus CI on each base |
| B2 | Approve #76 staging deploy | Stanley | `PREDEPLOY_20261214.md` steps; S-App rows 1, 2, 6, 8, 9 |
| B3 | Approve QA-account creation and give host access for Phase 3 | Stanley | `preflight.mjs` PASS → `run-staging.sh` |
| B4 | SMTP sending domain (auth emails are bilingual but not installed) | Stanley | DNS (SPF/DKIM/DMARC); then the email journey S-App |
| B5 | Qualified legal review of the DE/EN legal pages (DE is a draft only) | Stanley and a lawyer | signed-off text |
| B6 | FES: ask FES whether 2-semester master's programmes are funded (EN and DE pages conflict) | Stanley / FES | written answer → source register |
| B7 | Device acceptance on iOS and Android with new builds | Stanley + testers | `store/GISMATE_DEVICE_ACCEPTANCE_R4.md` §2 |
| B8 | Apple: membership renewal, EU trader declaration (publishes contact data) | Stanley | ASC status |
| B9 | Play: 12 testers × 14 days; setup tasks | Stanley | Play Console |
| B10 | Product: the assistant and some database functions require "a confirmed GISMA student account" (`STUDENT_REQUIRED`). Under open registration, decide whether non-GISMA members should get the assistant | Stanley | decision → code change if needed |
| B11 | Native-language review of German copy | Stanley / reviewer | sign-off |

## Staging acceptance evidence (this round)

None new. **No S-DB or S-App test was executed in Round 4.** The only staging contact was read-only (`get_project`, `get_edge_function`). Phase 3 multi-user acceptance and in-app deletion remain **UNTESTED**. Scenarios 3–5 of the deletion matrix (partial storage, uncertain storage, Auth failure) can only be class M without fault injection, which we deliberately do not add to staging.

## Security regression report (`main` 839f8ca → #81 `64f9b4e`)

| Check | Result |
|---|---|
| Test files deleted | 0 |
| `test.only` / `fixme` added | 0 |
| Skips added | 8 env-gated (build features) + 9 project-scoped (desktop- or mobile-only layouts) + 2 staging-write gated (need approval and credentials). None hides a failing test |
| CI jobs and steps vs `main` | none removed; candidate is a superset of every PR tip |
| RLS | no `disable row level security` added. 29 dropped policies are all rename-and-tighten replacements (e.g. groups: public → students → signed-in members) |
| Anonymous access | `grant select on student_groups to anon` (Oct) remains, but no policy admits anon; CI pins anon → 0 rows (`tests/database.test.mjs`). Optional hardening: revoke the grant (migration, owner) |
| New code this round | i18n lookups are exact-match on catalogue text only (cannot alter user content); notice renderer keeps titles and reasons byte-identical (unit-tested); no new network calls, secrets or permissions |
| Concurrency | `ai-budget-concurrency`, `quota-deletion-concurrency` green on #81 |
| Secrets | GitGuardian green; no secrets in commits |
| Review item | iOS `enableFileSharing: true` exposes the app's Documents folder in Files; check before group files are enabled |

## Localisation completeness (DE/EN)

- **Done (M):** all student screens, staff screens, arrival guide, funding, external feeds, gate, error screen and link notice; 159 server sentences (Edge and DB) translated at display; assistant answers rebuilt in the app language; moderation notices rendered in German with user content unchanged; 13 auth emails bilingual (not installed); German compound words wrap at 320 px (tests); language persists across reload (3 specs).
- **Remaining English:** a server sentence that is not in the catalogue (shown as sent; new ones need a catalogue entry); `legal/operator.ts` facts; the in-app legal pages (the DE draft is not published, pending B5); the server-side assistant answer text (no longer shown by the app). A structured notice format (template + params) needs a migration (owner).
- Not yet done: native-speaker review (B11).

## Scholarship facts

See `docs/GISMATE_SOURCE_REGISTER.md` (#79). FES corrected on 14 Dec: €992; +€255 with a child; up to €633 gross earnings (the old "€400 deducted" came from FES's undated English page); deadlines 30 Nov / 31 May; the 3-semester rule is shown as "confirm with FES" (B6). The domestic €300 allowance is not shown.

## Rollback index

- Merges: `GISMATE_INTEGRATION_ORDER_20261214.md` § Rollback (revert merge commits; no force push).
- #76: `deploy/delete-codes-20261214/README.md` (deploy `baseline/` = live v16).
- Earlier origin-only Edge deploys: `deploy/edge-origin-20261213/` (baseline packages).
- Migrations: none applied this round.

## Owner decisions (essential)

B1–B4 and B8–B10 above; plus: close #29–#31 (after checking the one messaging test gap) and #59; land #58 with branch protection after the release merge.
