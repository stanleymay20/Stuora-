# GISMATE GA readiness register

**The only register.** It replaces `GA_REGISTER_20261219.md` and all earlier ones. Last change: 22 December 2026, 10:00 CET (#147 merged into QA; status of #145, #148–#151 after the 08:27 reviews; metadata corrections from the #146 re-review).

**Decision: NO-GO for public launch, on every platform.** Staging acceptance has advanced (see 22 December). Email, legal, privacy approval, alert delivery to the owner's phone, real-device and screen-reader accessibility, signed mobile builds and recovery on a second machine remain open. No readiness percentage is inferred.

**Evidence classes:** CI = GitHub Actions on the exact commit, test backend. LOCAL = this workspace, synthetic data. LIVE = the real staging system. DEVICE = a physical phone. Only LIVE and DEVICE count as acceptance.

## Integrated state

| | |
|---|---|
| QA branch | **22 Dec, 09:40:** `qa/employer-e04` = `54806ce34e19a8c986899d4e46519e60efe81dbc` = #147 merged at its reviewed head `92a3a5fc` (12/12 on that exact SHA incl. GitGuardian and Cloudflare; tree `d63c36ff` identical to the PR tree). Before that `b535e61f73d2b41b48997ca941d7ce756f8ae80b` (merge of #142 at its reviewed head `8c4b4311`, 12/12; tree `818ac2e4` identical to the PR tree). Before that `845ba939` (#137 combined candidate, merged by the reviewer). 21 Dec state: `8d3c4cf4c64d8a9389aaceba257ffe8d2f62d43a`, tree `a56130842dac8c5e0a81a6ee2be7e2c52e2e19b7` (identical to the independently reviewed #130 head `8aa04a3a`). Merged on 21 December, each at its exact reviewed commit with 12/12 checks: #125 (`3c0a846`), #126 (`4173af8`), #127 (`7af6010`), #128 (`557d2e8`), #129 (`7240250`), #130 (`8aa04a3`) |
| Rollback | `b535e61f` (before #147), `845ba939` (before #142), `8d3c4cf4` (before #137), `cee2ecdd` (before #130), `5daa17f7` (before #129), `f79af700` (before #126–#128), `c4913215` (before #125), `126f3945`, `5b4e4c12`, `9b2259bd` |
| Staging web app | `https://qa-employer-e04.gismate-staging.pages.dev`, serves the QA branch |
| Staging backend | **22 December:** 73 migrations (+ `20261221090000_republish_after_suspension`); `stuora-assistant` v27 from `845ba939` (read back identical; v26 kept as rollback package); `external-data` v34, `delete-account` v20 unchanged |
| `main`, production | Untouched |

## Staging changes and approvals

All for `stuora-staging` only. **Applied 21 December 2026, 17:36–17:50 CET** (LIVE), after all five gates, in the order of `STAGING_DEPLOYMENT_PLAN.md`; each step verified before the next.

| Step | Change | Reviewed / approved | Live check |
|---|---|---|---|
| 1 | `20261212121000_ticketmaster_budget` | Yes / 19 Dec | Table with row security; only `service_role` may call the function |
| 2+3 | `20261213190000_ai_provider_budget`, `20261219070000_ai_budget_lock_order` | Yes / 19 Dec | 3 tables with row security, 2 limit rows; both functions take the budget row first |
| 4 | `20261219050000_vbb_cache` | Yes / 19 Dec | Typed address refused as key and as content; hashed stop accepted (rolled back) |
| 5 | `20261219060000_fast_visibility_rules` | Yes / 19 Dec | Probe `after` 96/96 |
| 5a | `20261220010000_conversation_owner_eligibility` | Yes / 20 Dec | Version guard passed; function replaced |
| 5b | `20261220020000_vbb_budget` | Yes / 20 Dec | Production refused for both services (no limit row); test 60/hour |
| 5c | `20261220030000_suspended_group_owner` (R-09) | Yes (#124) / 21 Dec | Triggers present; live R-09 test passed |
| 5d | `20261220040000_keep_verified_group_history` (R-12) | Yes (#125) / 21 Dec | Trigger present. **LIVE 22 Dec: 15/15** with an owner-authorized synthetic verified fixture (removed afterwards) |
| 6 | `external-data` v31 → v34 | Yes / 20 Dec | `status` transit null; journey 503 FEATURE_DISABLED; 401 without token; 403 foreign origin; city lookup works; log `external_config` transit null |
| 6a | `delete-account` v17 → v20 (live numbering: v19 → v20, see G5) | Yes / 20 Dec | Refusals with new `reason` field; six real deletions in the acceptance run |
| 7 | `stuora-assistant` v23 → v26 | Yes / 19 Dec | Simple query local; ambiguous query reserved 1,761 tokens and settled 497; only `groq` active |
| 8 (22 Dec) | `20261221090000_republish_after_suspension` (R-15) | Yes (#132–#136 via #137) / 21 Dec 21:35 | Five function bodies match the reviewed build; ledger table with row security, no grants; R-15 LIVE 24/24 |
| 9 (22 Dec) | `stuora-assistant` v26 → v27 from `845ba939` | Yes / 21 Dec 21:35 | Read back identical (deno.json formatting only); v26 kept as rollback package; R-16 LIVE 1/4 (see 22 December) |

`VBB_ACCESS_ID` removed by the owner (dashboard check by ChatGPT, 21 Dec). **Runtime off proven LIVE:** all functions were restarted after the removal and v34 reports transit null.

## Gates (all passed before the deployments on 21 and 22 December)

Before the 22 December deployment (rows 8 and 9 above), all five were run again: G1 green on `845ba939`; **G2 fresh backup passed** (recovery point `20261222T003030Z`, details under 22 December); G3 unchanged; G4 probe 96/96 before; G5 live functions matched their baselines. The table below is the 21 December run.

| Gate | Result | Evidence | Class |
|---|---|---|---|
| G1 GitGuardian | Passed | GitGuardian green on every merged head incl. #130. Incident 43599150 classified as false positive by ChatGPT in the dashboard; Claude has not seen the dashboard | CI + reviewer |
| G2 Backup | **Passed, 21 Dec 17:31 CET** | Owner's laptop (WSL Ubuntu 24.04, PostgreSQL 17.12), tool commit `8d3c4cf`: encrypted with age, restored into a fresh local cluster, 58 tables identical in rows and content, 3 accounts with password, 86 rules, 143 functions, 0 broken links, 0 tables without row security in `public`. Cross-checked against live staging. Two earlier runs failed on tool defects fixed by #129 (`supabase_admin` default privileges, which on staging exist in `public` only; tests cover both schemas) and #130 (time-zone and collation dependent hashes). Encrypted file on a second medium; key with the owner | LIVE |
| G3 Exposed schemas | Passed | Live API: `public` and `graphql_public` served; `private`, `auth`, `storage` answer PGRST106. Dashboard checked by ChatGPT | LIVE (+ reviewer for dashboard) |
| G4 Authenticated probe | Passed | 96/96 `before` (synthetic member, run `g4d1221`), 96/96 `after` the visibility migration; no token in output | LIVE |
| G5 Function baseline | Passed | 17/17 live files byte-identical to the rollback packages. Version counters had moved v31→v33, v23→v25, v17→v19 for all nine functions with unchanged bundle hashes: a platform redeploy caused by the owner's database-password reset (16:45), not a code change | LIVE |

## Staging acceptance

First LIVE run 21 December (run `g4d1221`, six labelled synthetic accounts, created by SQL with bcrypt hashes only, deleted through the app). Raw output leak-scanned: 0 credentials.

| # | Area | CI / LOCAL | LIVE 21 Dec | Still open |
|---|---|---|---|---|
| 1 | Registration, sign-in, recovery | Form and link tests | AUTH-3: six accounts sign in through the form | Registration and recovery need real email delivery (domain/email) |
| 2 | Member and university verification | Domain rules, code limits | **22 Dec:** a synthetic verified member (verification row inserted by SQL for the R-12 test, owner-authorized) behaved correctly in groups | **Real institution email delivery and the code flow end to end** (needs domain/email); the synthetic fixture does not prove delivery |
| 3 | Employers | 42 database tests | **22 Dec:** full approve/reject, vacancy, moderation, badge, revocation (see 22 December) | List-card badge in UI (#145); employer email domain verification by real email |
| 4 | Housing, marketplace, messaging, moderation | Isolation, race, block tests | ISO-1, MSG-1/2/3, GROUP-1 pass with positive controls; R-09 passed (suspended owner 403 on edit and post, unchanged after; works again after lift); search correct | Listing photos; R-12 and R-15 passed LIVE on 22 Dec (15/15, 24/24) |
| 5 | AI assistant | Grounding, quota, failure | AI-1 (no leak of pending job); English and German; injection ignored; budget reserve/settle; Cloudflare off | R-16 recall; quota limit and provider failure not forced live |
| 6 | VBB | B1–B18 | Off at runtime (journey 503) | VBB limits; reactivation decision |
| 7 | Deletion and data protection | Simulated lost-answer and shared-device | DATA-1/2 exports clean; DATA-3, DATA-3-lost, DATA-3-shared pass; sign-in refused for all six; residue 0 in 426 columns (0 unchecked); ledger resources gone; one detached test report removed with owner approval | Storage cleanup with real files |
| 8 | German and English | ~1,250 strings each | Assistant answers rebuilt in the app language | Every signed-in screen in both languages |
| 9 | Accessibility and performance | axe; local p95 348–430 ms (one worst-case query > 500 ms at 20,000 listings) | **p95 352 ms**, p50 160, p99 458, max 3,262; 6,241 requests, 0 errors, 104/s; 20 readers, 60 s, real search API, QA sessions; results correct | Same at realistic data volume (staging has almost no listings) (R-17); NVDA and VoiceOver |
| 10 | Monitoring, recovery | Monitor 18 tests; restore drill | Monitor 3/3 live before and after deployment; real backup restored 21 and 22 Dec. **22 Dec:** a Claude scheduled task (outside GitHub) runs the monitor every 6 h, pinned to `845ba939`, publishable key only; manual run and failure drill ran | **Unqualified:** delivery of the failure alert to the owner's phone (not confirmed), connectors attached to the task that its prompt forbids (owner to remove), custody of the age key on a second medium confirmed only by the owner, restore on a second machine. GitHub scheduled workflow still inactive (only from `main`, which stays untouched) |
| 11 | Signed iOS and Android | JS bundles; EAS guard (#127) | — | Accounts, signed builds, phones |

## Open findings

| # | Finding | Severity | State |
|---|---|---|---|
| R-01 | Imprint without operator name, address, representative and email | Launch blocker | Owner facts needed. Production builds refuse to run without them |
| R-02 | Legal pages and links English only in the German app | Launch blocker | German draft built in; needs a lawyer |
| R-03 | "Draft" warning disappeared once operator details were entered, even without legal review | Medium | Fixed with R-02 |
| R-04 | ~~Live `external-data` v31 has no hourly VBB limit~~ **Closed 21 Dec:** v34 with database budget deployed, VBB off at runtime | Medium | `VBB_ACCESS_ID` absent; after restart, v34 reports transit null and journey requests return 503 FEATURE_DISABLED. Keep key absent until limits are confirmed and reactivation is separately authorized. |
| R-05 | Operational recovery and alerting qualification | High | Partially resolved: verified real staging backup and restore, and LIVE monitor 3/3 before/after deployment. Still open: real alert delivery, scheduled monitoring, separate key custody confirmation and recovery rehearsal on a second machine. |
| R-06 | AI fallback model withdrawn by Cloudflare | Medium | Fallback off; keyword search remains |
| R-07 | QA and `main` can be merged with red checks | Medium | `BRANCH_PROTECTION_PROPOSAL.md`, owner decision |
| R-08 | No external penetration test | Owner decision | Open |
| R-09 | **After a suspension, the owner keeps control of his group.** Proven locally: he can rewrite the name and description every member sees, and open a verified-only group, after which any member can join and read the **past** messages. Not affected: listings (a moderator's removal holds, the owner cannot reopen them), name and bio (not shown to others). First reported as low; that was too low | **Medium** | Fix prepared: `20261220030000_suspended_group_owner` (two triggers, rollback tested), reviewed, owner approved conditionally on 21 December, deployed to stuora-staging on 21 December; LIVE R-09 passed (suspended owner edit and post refused; editing restored after lift). Production unchanged |
| R-12 | A verified-only group could be opened to all members, exposing its past messages, files and member list | Medium | Decided (privacy by design): a group with any history stays verified-only; an empty group may be opened; narrowing stays possible. Migration `20261220040000_keep_verified_group_history` prepared. Concurrency checked on real PostgreSQL with independent sessions (`tests/concurrency/group-history-sessions.sh`, CI step): message, join and file admission against opening, both orders, plus 120 random races. The existing group-row lock (FOR SHARE in the message, join and file paths against the row lock of the audience update) already serialises them, so the migration needed no change; a control run without that lock shows the leak. Independently reviewed at #125 head `3c0a84622d942a37aee2928742b76ed9de65b6aa`; owner approved conditionally on 21 December; deployed to stuora-staging that day. Trigger confirmed; **LIVE 22 Dec: 15/15** with an authorized synthetic verified fixture (fixture removed, residue 0) |
| R-13 | The content security policy is sent as report-only: it blocks nothing. Signed out, ten pages and the Bot cause no violation | Medium | Enforce it after the signed-in pages, photo upload and realtime messages have also shown none in the acceptance run |
| R-14 | **Lost taps on slow phones.** While the start page loaded, the category tiles jumped (up to 826 px), so a tap could hit nothing; after the 4-second fallback they still moved up to 172 px when the previews answered late | Medium | Fixed in two steps (#124 and follow-up): tiles appear once the page has settled; afterwards the previews keep their city, and one still loading gives way to a fixed one-line note. `tests/web/home-taps.spec.ts` fails on both older versions <br>Review of the follow-up found that this held state outlived an account change (App stays mounted). Now held per account and started afresh for guest, each member and after deletion; updates meant for a previous account are dropped. `tests/web/home-accounts.spec.ts` (guest→member, A→B with different saved cities, A→B profile cities, deletion then another account, late previews of A after the switch; tiles stay put and work): 5 of 5 fail on the previous follow-up version, pass on desktop and mobile web |
| R-10 | The note inside the Bot still promised "never your name, email or messages" after the privacy notice had been corrected | Medium | Fixed here, both languages |
| R-15 | Suspending a user closes his listings; lifting the suspension does not reopen them (seen LIVE in the R-09 test) | Low | Owner decision 21 Dec: keep them closed; add a bilingual explanation and a safe manual republish flow. **Deployed to staging 22 Dec; LIVE 24/24** |
| R-16 | AI recall: for descriptive German requests the model's keywords must all occur in the title, so matching items are missed (LIVE: "etwas Helles zum Lesen…" missed "Leselampe"). Nothing invented | Low | LIVE 22 Dec on v27: 1/4. Fix in PR #140 (CI green, awaiting review); live retest after an approved deployment |
| R-17 | Search p95 proven LIVE only on near-empty staging; a 3.3 s outlier seen | Medium | Keep open for realistic-volume end-to-end API qualification without external providers. Local-only load evidence from #135 (merged into QA via #137 on 21 Dec) does not replace LIVE acceptance. |
| R-18 | Catalogue reads scale with active listing count and repeat owner eligibility checks for embedded details | Medium | #135 is **merged into QA via #137** (21 Dec). Its evidence is LOCAL only (PostgreSQL 16, 20 clients; browse p95 124 ms at 4,000 listings, 408 ms at 20,000; mixed 131/488 ms). Still open: hosted-API qualification at realistic volume (with R-17) |
| R-11 | Leaked-password check is off in Supabase Auth | Low | Only in the Pro plan; staging is on Free. No purchase |

## Owner decisions and facts

1. Operator's legal name, postal address for service, representative, contact and privacy email.
2. Lawyer for the legal pack. No text is approved today.
3. Performance target for area 9: decided on 21 December (p95 under 500 ms, 20 concurrent staging search readers; no provider load).
4. Dedicated `gismate.de`: **registered 21 December 08:28 CET** (netcup); netcup default zone, no MX/SPF/DMARC/DNSSEC, no www. DNS proposal (free Cloudflare zone, anti-spoofing records first, no app records) awaits the owner's decision. Proposed `notify.gismate.de` sender and branded contact aliases; qualification pending (`EMAIL_BREVO_SETUP.md`).
5. Private storage for backups (`BACKUP_LOCAL_AND_REMOTE.md`).
6. Status of the Apple and Google developer accounts.
7. Production approval: **not given**.

## Follow-up legal draft corrections (20 December)

- AI: free-text questions may contain personal data; account fields and message history are not automatically appended. Do not enter personal or sensitive information.
- VBB: cached data is limited to eligible stop and station-to-station results; addresses are not stored in the shared cache. Expired entries may remain until cleanup.
- Tests cover all four combinations of operator-details completeness and legal-review status in both languages. Optional-feature CI also runs the bilingual legal-page tests.
- These are code/documentation changes, not legal approval or live acceptance. Keep the public launch blocked until the owner and counsel verify the release evidence.

## Dedicated-domain preparation (20 December)

- Historical 20 December state: registration initiated and payment sent. Updated 21 December: registrar confirmed `gismate.de` registered at 08:28 CET. No DNS, mailbox, SMTP or app-origin changes are recorded.
- `EMAIL_BREVO_SETUP.md` now governs the proposed dedicated domain, delegation, inbound aliases, transactional sender, staging qualification and public-domain release separately.
- PR #119 (`b99ba171dd8ad26804cab5397502a5db803a482d`) was reviewed and merged into QA through #121 on 20 December. At that point deployment gates remained open; see the separately recorded 21 December gate results above.

## Live evidence, 20 December, old staging backend (63 migrations, `delete-account` v17)

One synthetic member, created for this and deleted through the app. This is evidence for the **old** backend; every item is repeated after the migrations.

| Check | Result |
|---|---|
| Sign-in through the app | 200, the right member |
| Member calls moderator and admin functions | 403 `42501`, four of four |
| Account deletion with the server's answer lost | Sent once, confirmed by the server, the app found out by itself; no session and no local entry left |
| Old token after deletion | Sign-in service 403; data API returns no rows |
| Sign-in after deletion | Refused, 400 |
| Leftovers in the database | 0 in 416 columns, 0 unchecked; the three existing accounts unchanged |

**Signed out, new web app (`126f3945`), 20 December, about 18:50 UTC**

| Check | Result |
|---|---|
| Automated accessibility (axe, WCAG 2.2 AA rules), page width, language, one main heading, 24 px targets | 48 page views: 8 addresses, both languages, 1280, 390 and 320 px (400 % zoom). No violation. Signed-in pages and screen readers **not** covered |
| Headers | HSTS, no framing, no sniffing, no indexing: present. Content policy: R-13 |
| Function call from a foreign website | 403, no permission header |

## Privileged functions (Supabase advisor, 20 December)

- **37 `SECURITY DEFINER` functions members may call:** all intended. Each fixes its search path and takes the caller from the session. `tests/rpc-authorization.test.mjs` (LOCAL and CI, not LIVE) holds the complete matrix of 37 functions and 9 roles, 333 results after #125 (including a verified-student test identity; none of the original 296 outcomes changed). A refusal counts only with its exact SQLSTATE and an unchanged database; a success only if a proof query turns from false to true. Ten functions that name an owned object are also tried on someone else's record by six roles. Six deliberate security bugs were each caught. **Not covered:** every combination of arguments, timing between sessions (see `tests/concurrency`), and the other, non-privileged functions. Live on staging: four refusals only.
- **18 tables without a policy:** deliberately closed. On staging neither visitors nor members have any right on them. No policy added.

## Verdicts, 22 December 2026

No readiness percentage is given. "Pass criterion" is what turns a row to GO; LIVE or DEVICE evidence only.

| # | Area | Verdict | Remaining blockers | Pass criterion | Owner of next step |
|---|---|---|---|---|---|
| 1 | Registration, sign-in, recovery | NO-GO | No real email delivery | Sign-up, confirmation and recovery emails delivered from the production sender to two providers; links work in EN and DE | Owner (DNS/sender), then Claude |
| 2 | Member and university verification | NO-GO | Institution email code flow not run with real delivery | One synthetic institution mailbox receives the code; verify, expiry and rate limit LIVE | Owner, Claude |
| 3 | Employer platform | NO-GO | #145 re-review; UI revocation LIVE; employer terms | #145 merged after review; LIVE: badge shown for an approved employer and gone after revocation; terms approved | Reviewer, owner, lawyer |
| 4 | Community, housing, marketplace, messaging, moderation | NO-GO | Listing photos (disabled); U-01/U-02 on integrated preview | Photos qualified or kept off for launch by owner decision; 320/390 px LIVE/DEVICE check of #147 | Claude, owner |
| 5 | AI assistant | NO-GO | R-16 LIVE retest after approved #140 deployment; forced quota/provider failure LIVE | Repeated EN/DE runs with successes, misses and 429s reported separately; no invented or hidden results | Owner (approval), Claude |
| 6 | VBB | NO-GO (off) | Limits of our ID unknown | Written limits from VBB; staging acceptance with budgets; owner reactivation decision. Launch without VBB is possible | Owner |
| 7 | Deletion and data protection | NO-GO | Storage cleanup with real files; legal texts | Deletion with stored files leaves 0 objects; privacy notice approved | Claude, lawyer |
| 8 | German and English | NO-GO | Signed-in screens not all walked in both languages | Every signed-in screen walked in EN and DE on the integrated build | Claude |
| 9 | Accessibility and performance | NO-GO | Manual keyboard and screen-reader passes; realistic-volume API test (R-17) | NVDA or VoiceOver plus keyboard-only pass of the core journeys; p95 < 500 ms at 20 readers on realistic synthetic volume | Claude (owner approves synthetic volume) |
| 10 | Monitoring and recovery | NO-GO | Phone alert unconfirmed; connectors on tasks; restore on second machine | Owner confirms drill alert on phone; connectors removed; restore rehearsal on a second machine | Owner |
| 11 | Signed iOS and Android | NO-GO | Developer accounts, signed builds, real phones | Signed builds installed on one iPhone and one Android phone; core journeys pass | Owner (accounts, costs) |
| — | Legal | NO-GO | R-01 operator facts, R-02 lawyer | Imprint complete; legal pack approved by a lawyer | Owner, lawyer |
| — | Security posture | NO-GO | CSP report-only (R-13); no external test (R-08); branch protection (R-07) | CSP enforcing after a clean signed-in run; owner decisions on R-07 and R-08 | Claude, owner |

**Per platform:**

| Platform | Decision | Depends on |
|---|---|---|
| Web (controlled beta) | NO-GO | Rows 1, 2, 4, 7 (legal), 8, 10, legal, CSP; the applicable manual accessibility (keyboard, screen reader), security and performance checks; the owner's explicit beta release approval. A feature that is switched off is not a pass for that feature |
| Web (public) | NO-GO | Web beta plus rows 3, 5, 9 and the owner's launch authorization |
| Backend (production) | NO-GO | Production untouched by design; migrations and functions only after release authorization, a verified production backup and the gates |
| Employer platform | NO-GO | Row 3 |
| iOS | NO-GO | Row 11 and web public |
| Android | NO-GO | Row 11 and web public |
| **Public GA** | **NO-GO** | All of the above |

## 22 December 2026

**Gates before the second deployment (LIVE):** G2 backup passed (recovery point `20261222T003030Z`, encrypted file 6,176,424 bytes, restored and compared: 64 tables, 3 accounts, 87 triggers, 152 functions; cross-checked live); probe 96/96 before; function baselines matched. Migration applied and five function bodies matched the reviewed build; `stuora-assistant` v27 deployed and read back.

| Item | Class | Result |
|---|---|---|
| R-15 republish after suspension | LIVE | 24/24 checks: closed listings stay closed after lift, bilingual notice, owner republishes one at a time, others cannot |
| R-16 German AI recall | LIVE | 1/4 found (model dropped "Lesen"; two answers were provider 429). Fix in PR #140 (`194ca9f6`, CI 12/12, local Deno 110/110, mutations fail). **Live retest needs a new assistant deployment, which needs approval** |
| R-12 verified group history | LIVE | 15/15 with a synthetic verified fixture; one race sample allowed (group-creation limit) |
| Employer platform (area 3) | LIVE | Owner approved/rejected synthetic applications in the app; vacancy via employer route, moderation approval, badge true; non-employer refusals 403. After revocation: state revoked, members see no vacancy, badge false, posting refused 403, re-request 403 |
| Cleanup | LIVE | Six `g5d1221` accounts deleted through the app (sign-in refused); fixture removed; residue 0 in 428 columns (0 unchecked, 0 references); manifest shredded |
| Final probe (owner-approved, one account) | LIVE | One synthetic account, probe **96/96**, deleted (200), sign-in refused (`invalid_credentials`), residue 0 in 428 columns; credentials shredded |
| Detached test reports (owner-approved) | LIVE | Only `a5a8f960…` and `211a75eb…`: reports 2 → 0; other reports 0 → 0; notices 0 → 0 |
| Monitoring (R-05) | LIVE (partly) | Scheduled task every 6 h pinned to `845ba939`, publishable key only; manual run and failure drill both ran. **Not qualified:** phone delivery and key custody can only be confirmed by the owner (owner evidence, not yet given); connectors still attached; a second recovery rehearsal on another machine is still open |
| UI/UX audit | LIVE (staging web build of `845ba939`, 22 Dec 01:50–02:30 CET, synthetic accounts) | 32 screens at 320, 390 and 1280 px, EN and DE, signed out, member, verified fixture, moderator; axe WCAG 2.2 A/AA 0 violations (automated only, not a sign-off), 0 console errors; U-01/U-02 positions measured live; findings U-01…U-15. The #141 before/after geometry is LOCAL (staging-equivalent flags). Not covered: real devices, screen readers, keyboard-only, admin and employer screens |

**Pull requests (22 Dec, 10:00):** QA = `54806ce3` with **#147 merged** (#140 R-16 recall, #141 narrow layout, #143 notice punctuation, #144 navigation, plus a reviewed test-only wait). Verdicts were **QA integration only, not acceptance**: #140 not accepted live (recall incomplete by design: 40 newest fragment matches; item codes such as PS5 lose digits); #141 needs LIVE/DEVICE geometry at 320/390 px on the integrated preview and real Tab/tap tests; #144 German labels Hochschule / Campusleben / Karriere & Marktplatz await owner confirmation.

| PR | Head | Review 08:27 | State |
|---|---|---|---|
| #146 register (this document) | `3645b8d5` + these metadata edits | PASS docs; factual edits need no new full review | Integrating with combined CI |
| #149 notice whitespace (U-03) | `368667e8` | PASS for QA | Retargeted to QA; integrating with combined CI |
| #150 launcher (U-04) | `55132fe1` | PASS for QA; not proof of no overlap on phones, not WCAG conformance | Retargeted to QA; integrating with combined CI. Real tap, Tab/Shift-Tab, visible focus and devices still open |
| #145 employer label (U-15) | `5acf5e79` | **HOLD**: lifecycle (batches while inactive, stale badges on resume) and real account-switch tests | Being corrected |
| #148 R-16 live recall plan | `3d512c0f` | **HOLD**: exact host pin, fixture validation, quota (5/min, 40/day per student), unknown ids as integrity failures, acceptance criteria | Being corrected; **not run**; needs deployment and synthetic-test authorization |
| #151 job provenance migration | `26e87d79` | **HOLD**: provenance lost on rollback/reapply; rollout race before the trigger | Being corrected; **not applied** |

#139 interim monitoring doc open. Merged 22 Dec: #142, #147.

**Still open from the UI/UX audit:** U-04 assistant launcher covering controls; U-06 "Needs your attention" and a separate staff dashboard; U-07…U-14; unified create flow; Home/Explore differentiation; manual keyboard, NVDA/VoiceOver and real-device checks.

## Browser tests skipped in the main run

51 skips in the main web run of `51938df8` ([run](https://github.com/stanleymay20/Stuora-/actions/runs/50668164057)): 44 need a feature build and run in the later CI steps of the same job (AI assistant, employers, external feeds, city lookup, journeys, listing photos: 80 + 2 passed); 7 cover one screen size only by design (desktop or phone). None is disabled. **Open:** none of them is live acceptance.

## Content security policy (R-13)

Report-only until the signed-in acceptance run has shown no violation on: sign-in, profile, listing with photo upload, messages with realtime, groups with files, employer pages, administrator pages, account export and deletion. Then switch to enforcing in one small reviewed change.

## 21 December owner approvals (executed)

Both R-09 and R-12 and the other seven migrations were applied to **stuora-staging only** after all five gates. Performance target p95 < 500 ms at 20 concurrent staging search readers; no load sent to VBB or AI providers. VBB clarification remains draft-only. No production authorization. QA CI is never live acceptance; the launch hold stays.
