# Phase 3 readiness check (14 Dec 2026)

**Status:** multi-user acceptance and in-app account deletion on staging remain **UNTESTED**. Nothing was provisioned, written or deployed for this check.

## New: credential-safe preflight (run first, before any QA account exists)

`node scripts/acceptance/preflight.mjs <run-id>`
- Contacts only `uptjcspizukpjcoayhtn.supabase.co` and `qa-employer-e04.gismate-staging.pages.dev`, with unauthenticated GET requests (no key, no Authorization header, no cookies). Any HTTP status means "reachable".
- Refuses production (`mljmifovcthvtuquvyzf`), Scroll University (`wkovydojjpjncyjxkail`) and any host not on the list.
- Checks that `.local/` is git-ignored and that the run's manifest and ledger either do not exist yet or are mode 0600. It never reads them.
- Tests: `tests/acceptance-preflight.test.mjs` (4 tests in `npm run test:staging-evidence`, which runs in CI).

**Result from this sandbox (14 Dec):** both staging hosts are **unreachable** (the network allowlist blocks them) and local hygiene passes. So the run must happen where both hosts are reachable (Stanley's computer, or this sandbox once those two hosts are allowed).

## Order once Stanley approves (unchanged gates)

1. `preflight.mjs <run>` passes, with nothing provisioned.
2. ✋ Approval to create the 6 labelled QA accounts (`scripts/qa-accounts.mjs`; passwords only in the 0600 manifest, never printed).
3. ✋ Owner's own signed-in admin session for employer steps (`GISMATE_PHASE3_READINESS.md` §2).
4. `scripts/acceptance/run-staging.sh <run>` (leak scan on all output), following `GISMATE_PHASE3_ACCEPTANCE_RUN.md`.
5. Deletion through `delete-account` signed in as each account, then `qa-accounts.mjs residue <run>` = 0. If #76 is deployed first (`deploy/delete-codes-20261214`, on the i18n branch), this also gives the first S-App evidence for its codes on the success path.

**SMTP** stays internal-only until a sending domain is approved, so email confirmation, recovery and university verification stay untested here.
