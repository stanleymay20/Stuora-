# Phase 3 readiness: controlled employer and multi-user testing on staging (2026-12-13)

## Ready

| Resource | State | Evidence |
|---|---|---|
| Branch-scoped employer preview | **Deployed** | PR #63, branch `qa/employer-e04` @ `6806298`. All 7 CI checks green. Cloudflare deployed that exact commit to `https://3b1eed71.gismate-staging.pages.dev` (alias `https://qa-employer-e04.gismate-staging.pages.dev`) |
| Effective configuration | Proven by construction | The build refuses unless the URL matches `<hash>.<GISMATE_PAGES_PROJECT>.pages.dev`, the environment is `staging` and the backend is `uptjcspizukpjcoayhtn`. The successful deploy at `*.gismate-staging.pages.dev` on `qa/employer-e04` therefore satisfies all five enabling conditions. Cloudflare's build log ("View logs" on PR #63) shows the line `GISMATE employer review UI: ENABLED (QA preview qa/employer-e04)` |
| Feature off elsewhere | Tested | Every other Cloudflare build removes `EXPO_PUBLIC_GISMATE_EMPLOYERS` (tests/cloudflare-build.test.mjs). The release branch preview is unaffected |
| Database gating | Live on staging | Employer window closed; E-04 hides employer vacancies when closed |
| QA accounts | Generator ready, **not created** | `scripts/qa-accounts.mjs` creates 6 labelled accounts: two members, an ordinary member, a moderator, an employer applicant and an employer to be approved. Passwords live only in the run manifest `.local/qa-accounts-<run>.json`. The SQL carries bcrypt hashes only. All files are created exclusively (never overwritten) with mode 0600, in `.local/` forced to 0700 (symlinks refused). Creation aborts if any account would be an administrator or a verified student |
| `.local/` ignored | **Corrected 2026-12-13** | Earlier this document said `.local/` was ignored. It was ignored only by one clone's private `.git/info/exclude`, not by the repository (reported by Codex). `/.local/` is now in `.gitignore`, tested with `git check-ignore --no-index`. No `.local` file, QA manifest or bcrypt hash has ever been in Git history (checked across all branches) |
| Cleanup | Ready; zero-residue check added 2026-12-13 (`qa-accounts.mjs residue <run>`) | **Preferred:** the `delete-account` Edge Function, signed in as each account (also tests deletion). **Fallback:** `scripts/qa-accounts.mjs cleanup <run>`. It deletes only the exact UUIDs in the run manifest, never by email pattern. It locks those rows, then aborts without deleting anything if any remaining account's `qa_run`/`qa_role` metadata differs or any is a platform administrator. Already-deleted accounts are skipped and changed emails don't matter. Tests: `tests/qa-accounts.test.mjs` (9) and Codex's `tests/qa-cleanup.test.mjs`, both in CI's database step |
| Test runner | Available | Playwright 1.56.1 with the system Google Chrome (`channel: 'chrome'`); no browser download needed |

## Blocked: needs Stanley

### 1. Network (for tests run from this session)

Allow exactly these hostnames:
- `uptjcspizukpjcoayhtn.supabase.co` (staging Auth, REST, Storage and Edge Functions, all on this one host);
- `qa-employer-e04.gismate-staging.pages.dev` (QA preview);
- Optionally `*.gismate-staging.pages.dev` instead, if wildcards are accepted. Immutable deployment hostnames change with every commit (`3b1eed71` for `6806298`, `0983d80c` for `b64d39a`), so the stable alias above is the one to allow.

**How:** in Claude on the web (not the mobile app), go to Settings → Capabilities and add those domains to the allowed list. On a Team or Enterprise plan this is set by an admin under Organization settings → Capabilities. Nothing else is needed. Playwright uses the installed Chrome.

### 2. Owner-controlled admin session (employer approval, concurrency)

1. On a computer, open Chrome with the Claude in Chrome extension signed in.
2. Sign in yourself at `https://qa-employer-e04.gismate-staging.pages.dev` with your staging admin account. I never see or type the password.
3. Tell me in chat that the session is ready. I then drive the admin steps in that tab: approving the QA employer request, moderation views, and the concurrency runs.

**The concurrency test** (20 parallel approve-versus-reclassify runs) needs two near-simultaneous admin calls. In the browser that means two tabs firing together under your session. If the browser cannot make the calls close enough together, the honest result is "inconclusive", recorded as such, not a pass.

## Sequence once unblocked

**Superseded 2026-12-13** by `GISMATE_PHASE3_ACCEPTANCE_RUN.md`, which has the full test matrix, approvals, stop conditions and the zero-residue check. Correction: group-file privacy cannot be tested while the tier 3 file functions are compiled off, although the list below names it. The original outline is kept for history.

### Original outline (window ≤ 4 h, closed immediately after)

1. Create the QA accounts. Record their count and confirm none is verified and none is an administrator.
2. Pre-checks with the window closed:
   - sign-in for all 6 accounts;
   - listings, applications, messaging, reporting, blocking, group-file privacy and export between members;
   - suspension and reinstatement by the QA moderator;
   - employer screens visible on the QA preview but refusing.
3. **Open the window** (owner command, ≤ 4 h). Then:
   1. the applicant requests employer status;
   2. you approve the second employer in your session;
   3. the employer submits a vacancy;
   4. the QA moderator approves it;
   5. members see the badge and apply.
4. **Emergency shutdown through the app:** close the window. The vacancy disappears for members, new applications are refused, and existing applications are retained. Then test whether suspending the employer stops further messages in an already-open conversation.
5. **Revocation:** an email change by the employer, and your revocation; the vacancy is withdrawn.
6. **Close the window** (even if time remains). Delete the QA accounts via `delete-account` (fallback SQL). Verify account counts, permissions, the window (0 rows) and the before-and-after snapshots, as in Phases A and B.

**Outstanding by design:** `real-two-student.spec.ts` (needs two genuinely verified students), email confirmation and password recovery (need SMTP), and university verification.
