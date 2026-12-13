# Phase 3 results: run p3a1213 (staging, 2026-12-13)

**Approval:** Stanley, 18:29: A1 and A2 only. Moderation reports, suspensions, employer activation, administrator actions and fallback SQL are excluded.

**Status: paused, partially complete.** Multi-account steps are blocked (see "Blocked").

## Pre-checks

| Check | Result |
|---|---|
| Package checksums | `qa-accounts` `88c1783b…6592`, `qa-cleanup` `1813dcad…3a86`, `qa-residue` `a9e5d8fc…db4`: match |
| Project | `stuora-staging` `uptjcspizukpjcoayhtn`, healthy (not production) |
| Baseline | 63 migrations, 3 accounts, 0 QA accounts, 1 student group (fingerprint `62339472…`, 1 member), 0 listings, conversations, messages and reports; 1 moderator, 1 admin, employer window closed, 14 rate-limit rows |
| Retention by design (live foreign keys) | Every account foreign key cascades on deletion, except `reports.reporter_id`, `reported_user_id` and `decided_by`; `account_suspensions.suspended_by`; `activity_reviews.reviewed_by`; `institution_requests.reviewed_by`; `employer_requests.reviewer`. These are SET NULL. This run creates none of those records |

## Results

| ID | Test | Result | Evidence |
|---|---|---|---|
| A1 | Create 6 labelled QA accounts | **PASS** | 6 created; all members; 0 verified students; 0 administrators; only the QA moderator holds the moderator role; pre-existing accounts and group unchanged |
| AUTH-1 | Sign-in through the real form (QA preview), member A | **PASS** | Profile shown as "QA Member A (test account), Berlin, Member": Supabase Auth accepted the generated bcrypt hash |
| AUTH-2 | Wrong password refused | **PASS** | HTTP 400, no session |
| A2-1 | Marketplace listing by A | **PASS** | `761b533d-…9a`, active, `review_status` not_required, labelled |
| A2-2 | Job by A (stays pending) | **PASS** | `2c473379-…85`, active, pending review |
| A2-3 | QA group by A | **PASS** (after a first refusal) | First attempt refused by the server's topic check (`22023`; allowed topics: Study, University, Housing, Career, Travel, Culture, Hobbies, Other), so no row was written. `89bd9d53-…33` was created with topic "Other" |
| ISO-0 | Owner sees own pending job; signed-out visitor sees neither listing | **PASS** | Owner 2 rows; anonymous 0 rows |
| AI-0 | Assistant (real Groq) for owner A: "Jobs in Berlin" | **PASS** | Source groq, intent jobs/Berlin, result = A's own pending job only |
| DATA-1a | Export, member A | **PASS** | Exactly A's 2 listings and group membership; no identifier of any other QA account |
| — | Session hygiene | **PASS** | A signed out with global revocation (204); browser tabs closed |

## Run closed (2026-12-13, ~19:35): approved UUID-scoped cleanup executed

Stanley approved Option 2 at 19:29. The run is closed. Everything that needed a second account was **NOT TESTED** and moves to the next run (new accounts need new approval):

| ID | Test | Result |
|---|---|---|
| AUTH-3 | Sign-in of accounts B, C, moderator, both employer accounts | **UNTESTED** |
| ISO-1 | B/C cannot read A's pending job (direct read), with positive control on A's marketplace item | **UNTESTED** |
| AI-1 | Assistant never returns A's pending job to B | **UNTESTED** |
| MSG-1–3 | Messaging; third party cannot read; block refuses, unblock restores | **UNTESTED** |
| GROUP-1 | Membership and non-member privacy | **UNTESTED** |
| DATA-2 | Export of B (no other account's data) | **UNTESTED** |
| DATA-3 | Deletion through the app's `delete-account` (real Supabase Auth path) and sign-in refused afterwards, all six accounts | **UNTESTED** (accounts were removed by the fallback SQL instead) |

Cleanup evidence: `GISMATE_PHASE3_CLEANUP_p3a1213.md`, section *Executed*.

### History: why the multi-user steps were blocked

Everything requiring a second account:
- isolation of A's pending job from B, by direct read and by the assistant (ISO-1);
- B seeing A's marketplace item (positive control);
- messaging, blocking and unblocking;
- group membership and privacy;
- B's export;
- all six account deletions through the app;
- the residue check.

**Cause:**
1. Typing each password via Claude-in-Chrome was blocked by auto mode (writing all six passwords to a file and displaying them).
2. Stanley's Option D (a local Playwright runner reading the protected manifest) cannot reach staging: this sandbox's network allowlist rejects `uptjcspizukpjcoayhtn.supabase.co` and `qa-employer-e04.gismate-staging.pages.dev`.

## Ready to resume (prepared 2026-12-13, 19:xx)

- **Runner:** prepared as `tests/staging/phase3-p3a1213.spec.ts`; superseded by the run-independent `tests/staging/phase3-acceptance.spec.ts` (see `GISMATE_ACCEPTANCE_ENVIRONMENT.md`). Seven serial tests: AUTH-3, ISO-1, AI-1, MSG-1–3, GROUP-1, DATA-1/2, DATA-3.
- **How it runs:**
  - It uses only the existing manifest and ledger; it creates no accounts.
  - One isolated browser context per account; sign-in and deletion go through the app's own forms.
  - Tokens stay inside each page; `page.evaluate` returns only ids, counts and statuses.
  - No trace, screenshot or video; failures rethrow sanitised messages.
- **Leak check:** the runner was run on its failure path (staging unreachable here). Its full output and every artefact were scanned: **0** password occurrences, **0** access tokens.
- **Start it with:** `PW_CHROME=/usr/bin/google-chrome npx playwright test -c playwright.staging.config.ts`, once the two hosts are allowed.
- **If access is not granted:** the UUID-scoped cleanup `GISMATE_PHASE3_CLEANUP_p3a1213.md` (approval needed).

## Not tested (by decision)

Moderation reports, suspensions, activity review by the moderator, employer flow, administrator actions, fallback SQL.

## Current staging state (after cleanup)

- 0 QA accounts; 3 original accounts, 1 original student group, moderators and the single administrator byte-identical to the pre-cleanup snapshot.
- Ledger records `761b533d…`, `2c473379…`, `89bd9d53…` absent.
- Employer window closed; 63 migrations; no production change.
