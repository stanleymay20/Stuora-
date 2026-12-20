# GISMATE GA readiness register

**The only register.** It replaces `GA_REGISTER_20261219.md` and all earlier ones. Last change: 20 December 2026.

**Decision: NO-GO for public launch, on every platform.** No percentage is given: most launch conditions have not been tested at all.

**Evidence classes:** CI = GitHub Actions on the exact commit, test backend. LOCAL = this workspace, synthetic data. LIVE = the real staging system. DEVICE = a physical phone. Only LIVE and DEVICE count as acceptance.

## Integrated state

| | |
|---|---|
| QA branch | `qa/employer-e04` = `126f3945429bcf4503d4037bd6512572cca7cc56`, tree `2a846d6c83d33ec104dd1ce03272e6df3bf02722`. CI 9/9 on that commit ([run](https://github.com/stanleymay20/Stuora-/actions/runs/50643406523)), GitGuardian green. State on 20 December, 18:24 UTC |
| Merged into it | #117 (#114, #115, #116), then #121 (#118, #119, #120). Open: #122 and the R-09 fix |
| Rollback | `5b4e4c1239736e435b8153e630239a47e8f9e379` (before #121), then `9b2259bd24186789ea33f03746b66959d8b4e658` (before #117) |
| Staging web app | Serves the QA branch (opened live on 20 December) |
| Staging backend | **Old:** 63 migrations, latest `20261213162715`; `external-data` v31, `stuora-assistant` v23, `delete-account` v17, all identical to their rollback packages |
| `main`, production | Untouched |

## Gates before any staging change

The prior handover recommended conditional staging approval for migrations six and seven and the new `delete-account`. Before deployment, confirm explicit owner authorisation (not merely an AI recommendation) and that all five gates have passed. Order of work: `STAGING_DEPLOYMENT_PLAN.md`.

| Gate | State | Passes when | Who |
|---|---|---|---|
| G1 GitGuardian incident 43599150 closed | Classified as a false positive by ChatGPT in the dashboard; Claude has not seen the dashboard. The scan of QA commit `126f3945` is green. The scan of the older QA commit stays red and is not relabelled | Incident closed; scan of the exact candidate green | Reviewer |
| G2 Backup | **Open.** No staging backup has ever been made | Proof file: encrypted, restored, every table compared | Owner |
| G3 `private` not exposed | **Proven live on 20 December, 15:03 UTC:** the API itself answers `Only the following schemas are exposed: public, graphql_public`. Looking at the dashboard setting is still outstanding | Both agree | Owner sign-in |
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
| 9 | Accessibility and performance | axe, keyboard, structure. Local database p95 348 to 430 ms at 20 readers | NVDA and VoiceOver run; p95 under 500 ms at 20 readers through the real API (**proposal, not agreed**) | Network; owner agrees the target |
| 10 | Monitoring, alerts, recovery | Workflow, runbook, restore drill on synthetic data | Alert received after a forced failure; restore from a real staging backup | G2; schedules run only from `main` |
| 11 | Signed iOS and Android builds | JavaScript bundles only | Current signed builds on real phones, test script passed | Store account status; build approval |

**Seen live on 20 December, signed out only:** start page in both languages, language switch, title and headings, Housing closed to visitors, Imprint with draft warning.

## Open findings

| # | Finding | Severity | State |
|---|---|---|---|
| R-01 | Imprint without operator name, address, representative and email | Launch blocker | Owner facts needed. Production builds refuse to run without them |
| R-02 | Legal pages and links English only in the German app | Launch blocker | German draft built in; needs a lawyer |
| R-03 | "Draft" warning disappeared once operator details were entered, even without legal review | Medium | Fixed with R-02 |
| R-04 | Live `external-data` v31 has no hourly VBB limit, and VBB is **still on** (live status on 20 December: `transit: test`) | Medium | Owner approved removing `VBB_ACCESS_ID`; needs his Supabase sign-in. Back only after migration 7 and the function with the budget |
| R-05 | Monitoring and backup have never run | High | Open |
| R-06 | AI fallback model withdrawn by Cloudflare | Medium | Fallback off; keyword search remains |
| R-07 | QA and `main` can be merged with red checks | Medium | `BRANCH_PROTECTION_PROPOSAL.md`, owner decision |
| R-08 | No external penetration test | Owner decision | Open |
| R-09 | **After a suspension, the owner keeps control of his group.** Proven locally: he can rewrite the name and description every member sees, and open a verified-only group, after which any member can join and read the **past** messages. Not affected: listings (a moderator's removal holds, the owner cannot reopen them), name and bio (not shown to others). First reported as low; that was too low | **Medium** | Fix prepared: `20261220030000_suspended_group_owner` (two triggers, rollback tested), **not approved**. Until then a moderator must also delete or watch the groups of a suspended account. Staging: one group, no suspended account |
| R-12 | Any **active** owner can also open a verified-only group, and past messages become readable to everyone who joins. Members are not told | Product decision | Open: keep, warn, or forbid widening |
| R-13 | The content security policy is sent as report-only: it blocks nothing. Signed out, ten pages and the Bot cause no violation | Medium | Enforce it after the signed-in pages, photo upload and realtime messages have also shown none in the acceptance run |
| R-14 | **Lost taps on slow phones.** While the start page loaded, the category tiles jumped (up to 826 px in the phone layout), so a tap could hit nothing. Found through one failed CI run; reproduced in 12 of 40 starts on a slowed processor | Medium | Fixed: the tiles appear once everything above them has settled, after 4 seconds at the latest. `tests/web/home-taps.spec.ts` fails on the old app |
| R-10 | The note inside the Bot still promised "never your name, email or messages" after the privacy notice had been corrected | Medium | Fixed here, both languages |
| R-11 | Leaked-password check is off in Supabase Auth | Low | Only in the Pro plan; staging is on Free. No purchase |

## Owner decisions and facts

1. Operator's legal name, postal address for service, representative, contact and privacy email.
2. Lawyer for the legal pack. No text is approved today.
3. Performance target for area 9.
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
- PR #119 exact commit `b99ba171dd8ad26804cab5397502a5db803a482d` passed 9/9 GitHub Actions jobs plus GitGuardian, Cloudflare Pages and Vercel checks. Remains unmerged; independent review and deployment gates remain open.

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

- **37 `SECURITY DEFINER` functions members may call:** all intended. Each fixes its search path and takes the caller from the session. `tests/rpc-authorization.test.mjs` (LOCAL and CI, not LIVE) holds the complete matrix of 37 functions and 8 roles, 296 results. A refusal counts only with its exact SQLSTATE and an unchanged database; a success only if a proof query turns from false to true. Ten functions that name an owned object are also tried on someone else's record by six roles. Six deliberate security bugs were each caught. **Not covered:** every combination of arguments, timing between sessions (see `tests/concurrency`), and the other, non-privileged functions. Live on staging: four refusals only.
- **18 tables without a policy:** deliberately closed. On staging neither visitors nor members have any right on them. No policy added.

## Verdicts, 20 December 2026

| # | Area | Verdict | What is missing | Next action | Who |
|---|---|---|---|---|---|
| 1 | Web | NO-GO | Areas 1, 7, 8, 9 live; legal approval | Gates, then the acceptance run | Claude after G2 |
| 2 | Backend | NO-GO | G2; seven migrations and three functions not on staging | Backup | Owner |
| 3 | Community and marketplace | NO-GO | Area 4 live; R-09 | Review of the R-09 fix; acceptance run | Reviewer, Claude |
| 4 | Employer platform | NO-GO | Area 3 live | Acceptance run with the owner as administrator | Claude, owner |
| 5 | AI assistant | NO-GO | Budget migrations live; answer quality in both languages; a qualified fallback model | Gates, then the question set | Claude after G2 |
| 6 | VBB and other services | NO-GO | Limits of our ID unknown; budget not live; `VBB_ACCESS_ID` still set on staging | Remove the key; ask VBB | Owner |
| 7 | Privacy and security | NO-GO | R-09; legal approval; external test or a decision to do without | As above | Owner, lawyer |
| 8 | Email and domain | NO-GO | `gismate.de` paid, activation not confirmed; nothing configured | Wait for netcup | Owner |
| 9 | iOS | NO-GO | Account status, signed build, real phones | Account status | Owner |
| 10 | Android | NO-GO | Account status, signed build, real phones | Account status | Owner |
| 11 | **Public GA** | **NO-GO** | All of the above | | |
