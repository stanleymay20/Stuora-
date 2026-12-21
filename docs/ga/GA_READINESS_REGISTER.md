# GISMATE GA readiness register

**The only register.** It replaces `GA_REGISTER_20261219.md` and all earlier ones. Last change: 21 December 2026 (release-record reconciliation; no deployment).

**Decision: NO-GO for public launch, on every platform.** No percentage is given: most launch conditions have not been tested at all.

**Evidence classes:** CI = GitHub Actions on the exact commit, test backend. LOCAL = this workspace, synthetic data. LIVE = the real staging system. DEVICE = a physical phone. Only LIVE and DEVICE count as acceptance.

## Integrated state

| | |
|---|---|
| QA branch | `qa/employer-e04` = `f79af700c17b72144a7d3019daf59663e7176efa`, tree `27b0df027b58a512e0e313654b80e41e56793bc6` (identical to independently reviewed #125 head `3c0a84622d942a37aee2928742b76ed9de65b6aa`). [#125](https://github.com/stanleymay20/Stuora-/pull/125) merged on 21 December. The release handover records all 12 checks green; recheck every required check on the exact candidate before deployment. |
| Merged into it | #117 (#114, #115, #116); #121 (#118, #119, #120); #124 (#122, #123, start page); #125 (account-switch regression and R-12 group-history guard/concurrency evidence) |
| Rollback | `c4913215fe6d2691cb385f2f4da813602d129f64` (before #125), `126f3945429bcf4503d4037bd6512572cca7cc56` (before #124), `5b4e4c1239736e435b8153e630239a47e8f9e379` (before #121), `9b2259bd24186789ea33f03746b66959d8b4e658` (before #117) |
| Staging web app | Serves the QA branch (opened live on 20 December) |
| Staging backend | **Old:** 63 migrations, latest `20261213162715`; `external-data` v31, `stuora-assistant` v23, `delete-account` v17, all identical to their rollback packages |
| `main`, production | Untouched |

## Staging changes and approvals

Everything here is for `stuora-staging` only and waits for G1 to G5. Order: `STAGING_DEPLOYMENT_PLAN.md`. Nothing of it is applied (63 migrations live, latest `20261213162715`).

| Change | Reviewed | Owner approval |
|---|---|---|
| `20261212121000_ticketmaster_budget`, `20261213190000_ai_provider_budget`, new `external-data` and `stuora-assistant` | Yes | Yes, 19 December, conditional |
| `20261219050000_vbb_cache`, `20261219060000_fast_visibility_rules` | Yes | Yes, 19 December, conditional |
| `20261219070000_ai_budget_lock_order` | Yes | Yes, 19 December, conditional |
| `20261220010000_conversation_owner_eligibility`, `20261220020000_vbb_budget`, new `delete-account`, removing `VBB_ACCESS_ID` | Yes (#114 to #116) | Yes, 20 December, as stated in the owner's handover |
| `20261220030000_suspended_group_owner` (R-09) | Yes (#124) | Yes, 21 December, conditional on independent review and all five gates |
| `20261220040000_keep_verified_group_history` (R-12) | Yes (reviewed #125 head `3c0a84622d942a37aee2928742b76ed9de65b6aa`) | Yes, 21 December, conditional on independent review and all five gates |

## Gates before any staging change

Who approved what is in **Staging changes and approvals** below. Nothing is applied before all five gates have passed. Order of work: `STAGING_DEPLOYMENT_PLAN.md`.

| Gate | State | Passes when | Who |
|---|---|---|---|
| G1 GitGuardian incident 43599150 closed | Classified as a false positive by ChatGPT in the dashboard; Claude has not seen the dashboard. The scan of QA commit `126f3945` is green. The scan of the older QA commit stays red and is not relabelled | Incident closed; scan of the exact candidate green | Reviewer |
| G2 Backup | **Open.** No staging backup has ever been made | Proof file: encrypted, restored, every table compared | Owner |
| G3 `private` not exposed | **Proven live on 20 December, 15:03 UTC:** the API itself answers `Only the following schemas are exposed: public, graphql_public`. Dashboard also checked 21 December: public and graphql_public selected; private not selected. Reconfirm if settings change | Both agree | Reviewer |
| G4 Authenticated probe | **Passed on 20 December, 15:03 UTC:** 96 of 96 checks, `STAGING_PHASE=before`, one synthetic member. The evidence is valid for 24 hours: repeat on the day of deployment | `exposed-schema-probe.mjs` passes with `STAGING_PHASE=before` | Claude |
| G5 Live functions match the rollback packages | Passed on 20 December; repeated directly before each deployment | SHA-256 of every file identical | Claude |

## Staging acceptance

Nothing in this table is accepted yet. "Ready" says what exists today.

| # | Area | Ready (CI or LOCAL) | Accepted when (LIVE) | Blocked by |
|---|---|---|---|---|
| 1 | Registration, sign-in, password recovery | Form and link tests | A new account is confirmed by a received email, signs in, resets the password; the old password fails | Network, email delivery |
| 2 | Member and university verification | Domain rules, code limits | Code received and accepted; wrong, late and reused codes refused; status gone after removal | Email delivery |
| 3 | Employers | 42 database tests; run written (`EMPLOYER_ACCEPTANCE.md`) | Request, approval by the owner as admin, vacancy, revocation; vacancy hidden after revocation | G1 to G5 |
| 4 | Housing, marketplace, messaging, moderation | Isolation, race and block tests | Other members never see what they must not; block and suspension take effect at once | G1 to G5 |
| 5 | AI assistant | Grounding, quota and failure tests | Agreed question set in both languages; quota stops at the limit; provider failure falls back to keyword search | Migrations 2 and 3; a qualified fallback model |
| 6 | VBB | B1 to B18, rollback steps | Never above our limits; limits of our own ID confirmed; planner link on refusal | Migration 7; VBB's answer. Until then VBB off |
| 7 | Account deletion and data protection | Lost-answer and shared-device tests (simulated) | DATA-3, DATA-3-lost, DATA-3-shared; export complete; no session survives | G1 to G5 |
| 8 | German and English | About 1,250 strings in each language; legal pages in both (draft) | Every screen walked in both languages | Signed-in part needs accounts; lawyer must approve both legal texts |
| 9 | Accessibility and performance | axe, keyboard, structure. Local database p95 348 to 430 ms at 20 readers | NVDA and VoiceOver run; p95 under 500 ms at 20 concurrent staging readers through the real search API (owner-approved 21 December); no load against VBB or AI providers | Verified backup, reviewed staging changes and controlled live test |
| 10 | Monitoring, alerts, recovery | Workflow, runbook, restore drill on synthetic data | Alert received after a forced failure; restore from a real staging backup | G2; schedules run only from `main` |
| 11 | Signed iOS and Android builds | JavaScript bundles only | Current signed builds on real phones, test script passed | Store account status; build approval |

**Seen live on 20 December, signed out only:** start page in both languages, language switch, title and headings, Housing closed to visitors, Imprint with draft warning.

## Open findings

| # | Finding | Severity | State |
|---|---|---|---|
| R-01 | Imprint without operator name, address, representative and email | Launch blocker | Owner facts needed. Production builds refuse to run without them |
| R-02 | Legal pages and links English only in the German app | Launch blocker | German draft built in; needs a lawyer |
| R-03 | "Draft" warning disappeared once operator details were entered, even without legal review | Medium | Fixed with R-02 |
| R-04 | Live `external-data` v31 has no hourly VBB limit | Medium | `VBB_ACCESS_ID` removed from staging 21 December, dashboard absence confirmed. **Runtime disablement not yet proven**; warm instances may retain the prior key. No live VBB requests until the documented restart/status check and budget-aware function. Keep key absent until limits are confirmed and reactivation is separately authorized. |
| R-05 | Monitoring and backup have never run | High | Open |
| R-06 | AI fallback model withdrawn by Cloudflare | Medium | Fallback off; keyword search remains |
| R-07 | QA and `main` can be merged with red checks | Medium | `BRANCH_PROTECTION_PROPOSAL.md`, owner decision |
| R-08 | No external penetration test | Owner decision | Open |
| R-09 | **After a suspension, the owner keeps control of his group.** Proven locally: he can rewrite the name and description every member sees, and open a verified-only group, after which any member can join and read the **past** messages. Not affected: listings (a moderator's removal holds, the owner cannot reopen them), name and bio (not shown to others). First reported as low; that was too low | **Medium** | Fix prepared: `20261220030000_suspended_group_owner` (two triggers, rollback tested), reviewed, owner approved conditionally on 21 December, **not deployed**. Until then a moderator must also delete or watch the groups of a suspended account. Staging: one group, no suspended account |
| R-12 | A verified-only group could be opened to all members, exposing its past messages, files and member list | Medium | Decided (privacy by design): a group with any history stays verified-only; an empty group may be opened; narrowing stays possible. Migration `20261220040000_keep_verified_group_history` prepared. Concurrency checked on real PostgreSQL with independent sessions (`tests/concurrency/group-history-sessions.sh`, CI step): message, join and file admission against opening, both orders, plus 120 random races. The existing group-row lock (FOR SHARE in the message, join and file paths against the row lock of the audience update) already serialises them, so the migration needed no change; a control run without that lock shows the leak. Independently reviewed at #125 head `3c0a84622d942a37aee2928742b76ed9de65b6aa`; owner approved conditionally on 21 December; **not deployed** |
| R-13 | The content security policy is sent as report-only: it blocks nothing. Signed out, ten pages and the Bot cause no violation | Medium | Enforce it after the signed-in pages, photo upload and realtime messages have also shown none in the acceptance run |
| R-14 | **Lost taps on slow phones.** While the start page loaded, the category tiles jumped (up to 826 px), so a tap could hit nothing; after the 4-second fallback they still moved up to 172 px when the previews answered late | Medium | Fixed in two steps (#124 and follow-up): tiles appear once the page has settled; afterwards the previews keep their city, and one still loading gives way to a fixed one-line note. `tests/web/home-taps.spec.ts` fails on both older versions <br>Review of the follow-up found that this held state outlived an account change (App stays mounted). Now held per account and started afresh for guest, each member and after deletion; updates meant for a previous account are dropped. `tests/web/home-accounts.spec.ts` (guest→member, A→B with different saved cities, A→B profile cities, deletion then another account, late previews of A after the switch; tiles stay put and work): 5 of 5 fail on the previous follow-up version, pass on desktop and mobile web |
| R-10 | The note inside the Bot still promised "never your name, email or messages" after the privacy notice had been corrected | Medium | Fixed here, both languages |
| R-11 | Leaked-password check is off in Supabase Auth | Low | Only in the Pro plan; staging is on Free. No purchase |

## Owner decisions and facts

1. Operator's legal name, postal address for service, representative, contact and privacy email.
2. Lawyer for the legal pack. No text is approved today.
3. Performance target for area 9: decided on 21 December (p95 under 500 ms, 20 concurrent staging search readers; no provider load).
4. Dedicated `gismate.de` ordered and paid; registrar activation and DNS not confirmed. Proposed `notify.gismate.de` sender and branded contact aliases; qualification pending (`EMAIL_BREVO_SETUP.md`).
5. Private storage for backups (`BACKUP_LOCAL_AND_REMOTE.md`).
6. Status of the Apple and Google developer accounts.
7. Production approval: **not given**.

## Follow-up legal draft corrections (20 December)

- AI: free-text questions may contain personal data; account fields and message history are not automatically appended. Do not enter personal or sensitive information.
- VBB: cached data is limited to eligible stop and station-to-station results; addresses are not stored in the shared cache. Expired entries may remain until cleanup.
- Tests cover all four combinations of operator-details completeness and legal-review status in both languages. Optional-feature CI also runs the bilingual legal-page tests.
- These are code/documentation changes, not legal approval or live acceptance. Keep the public launch blocked until the owner and counsel verify the release evidence.

## Dedicated-domain preparation (20 December)

- Domain registration initiated and payment sent; operator still needs registrar activation confirmation. No DNS, mailbox, SMTP or app-origin changes made.
- `EMAIL_BREVO_SETUP.md` now governs the proposed dedicated domain, delegation, inbound aliases, transactional sender, staging qualification and public-domain release separately.
- PR #119 (`b99ba171dd8ad26804cab5397502a5db803a482d`) was reviewed and merged into QA through #121 on 20 December. Deployment gates remain open.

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

## Verdicts, 21 December 2026

| # | Area | Verdict | What is missing | Next action | Who |
|---|---|---|---|---|---|
| 1 | Web | NO-GO | Areas 1, 7, 8, 9 live; legal approval | Gates, then the acceptance run | Claude after G2 |
| 2 | Backend | NO-GO | G2; nine migrations and three functions not on staging | Backup | Owner |
| 3 | Community and marketplace | NO-GO | Area 4 live; R-09 | All gates, then apply reviewed R-09/R-12 and run acceptance | Reviewer, Claude |
| 4 | Employer platform | NO-GO | Area 3 live | Acceptance run with the owner as administrator | Claude, owner |
| 5 | AI assistant | NO-GO | Budget migrations live; answer quality in both languages; a qualified fallback model | Gates, then the question set | Claude after G2 |
| 6 | VBB and other services | NO-GO | Limits of our ID unknown; budget not live; secret absent, runtime-off check outstanding | Verify runtime off; keep VBB disabled; request limit clarification (draft only until owner authorizes sending) | Owner |
| 7 | Privacy and security | NO-GO | R-09; legal approval; external test or a decision to do without | As above | Owner, lawyer |
| 8 | Email and domain | NO-GO | `gismate.de` paid, activation not confirmed; nothing configured | Wait for netcup | Owner |
| 9 | iOS | NO-GO | Account status, signed build, real phones | Account status | Owner |
| 10 | Android | NO-GO | Account status, signed build, real phones | Account status | Owner |
| 11 | **Public GA** | **NO-GO** | All of the above | | |

## Browser tests skipped in the main run

51 skips in the main web run of `51938df8` ([run](https://github.com/stanleymay20/Stuora-/actions/runs/50668164057)): 44 need a feature build and run in the later CI steps of the same job (AI assistant, employers, external feeds, city lookup, journeys, listing photos: 80 + 2 passed); 7 cover one screen size only by design (desktop or phone). None is disabled. **Open:** none of them is live acceptance.

## Content security policy (R-13)

Report-only until the signed-in acceptance run has shown no violation on: sign-in, profile, listing with photo upload, messages with realtime, groups with files, employer pages, administrator pages, account export and deletion. Then switch to enforcing in one small reviewed change.

## 21 December owner approvals and execution hold

Both R-09 and R-12 are owner-approved for **stuora-staging only**, conditional on the independent review and all five deployment gates. Performance acceptance uses p95 < 500 ms for 20 concurrent staging search readers; no load is sent to VBB or AI providers. VBB clarification remains draft-only. Domain order and payment are recorded; activation remains unconfirmed. No production authorization. The backup proof remains mandatory; repeat G4 on deployment day and G5 before each function. Do not equate QA CI with live acceptance or remove the launch hold.
