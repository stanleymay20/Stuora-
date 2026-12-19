# Secure execution environment for staging acceptance runs

Prepared 2026-12-13 after run p3a1213 could not finish: this cloud sandbox is not allowed to reach staging. Nothing here is activated. A new run still needs Stanley's approval to create QA accounts.

## Requirements

1. Both staging hosts are reachable: `uptjcspizukpjcoayhtn.supabase.co` and `qa-employer-e04.gismate-staging.pages.dev`.
2. QA passwords are generated and used on one machine. They are never printed, logged, committed or sent through chat.
3. Stanley's administrator account is never used or automated.
4. The cost is €0, nothing touches production, and the platform's security controls are unchanged.

## Shared tooling, whichever environment is chosen

| Piece | What it guarantees |
|---|---|
| `scripts/qa-accounts.mjs create <run>` | Generates passwords locally into `.local/qa-accounts-<run>.json` (0600, git-ignored, never overwritten). The SQL holds bcrypt hashes only. |
| `tests/staging/phase3-acceptance.spec.ts` (`QA_RUN=<run>`) | Uses one isolated browser context per account; sign-in and deletion go through the app's forms; sessions stay in the page. Empty results count only when the request returned 2xx and a positive control succeeded on the same endpoint (`tests/staging/evidence.ts`, unit-tested). After deletion it checks that sign-in is refused for all six accounts. |
| `playwright.staging.config.ts` | No traces, screenshots or videos; one worker. |
| `scripts/acceptance/run-staging.sh <run>` | Refuses unless the manifest and ledger are 0600 and git-ignored and both hosts answer. Raw output goes to a 0600 file. Output and all artefacts are then scanned for every password, bearer header and JWT (`leak-scan.mjs`, unit-tested). On any hit it destroys them and fails with exit 4. Otherwise it prints only the sanitised summary. |
| `.local/qa-cleanup-<run>.sql`, `qa-residue-<run>.sql` | The UUID-scoped fallback cleanup and the read-only zero-residue check, as executed for p3a1213. |

## Options

| | A. Allow the two hosts in this environment | B. Stanley's own computer through the Claude desktop app | C. GitHub Actions, protected environment |
|---|---|---|---|
| How | claude.ai on the web → Settings → Capabilities → add both hosts | Open the chat in the desktop app → "Add folder" (a clone of the repo). The runner runs there via the device shell. | `workflow_dispatch` job in an environment restricted to `main`, with Stanley as required reviewer |
| Where passwords live | `.local/` of this sandbox (0600), shredded after the run | Stanley's disk only (0600) | Generated inside the job, kept in memory, masked |
| Privileged secret needed | None (the account SQL is applied through the existing Supabase connection, with approval) | None (same) | **Yes:** a staging database URL or service-role key stored as an environment secret |
| Exposure risk | Low; same controls as the p3a1213 attempt, plus the leak scan | Lowest; nothing leaves Stanley's machine except sanitised results | **Highest:** the repository is **public**, so workflow logs are world-readable, and any workflow change on `main` could reach the secret |
| Cost | €0 | €0 | €0 (public-repo minutes) |
| Setup | Two allowlist entries | Desktop app plus a local clone with `npm ci` and Chrome | New workflow plus a secret; needs a merge to `main` (approval) |
| Status | Ready | Ready (needs the desktop app online) | **Not recommended; not prepared as a workflow** |

**Recommendation:** A, the smallest change. Use B if Stanley prefers that credentials never exist outside his machine. C is not recommended while the repository is public.

## Procedure for the next run (after approval to create accounts)

1. **Choose the run and environment.**
   - Choose a new run id (never reuse `p3a1213`).
   - Confirm that both hosts answer. `run-staging.sh` stops with exit 3 otherwise, before anything runs.
2. **Create the accounts.**
   - `node scripts/qa-accounts.mjs create <run>`, then apply `.local/qa-accounts-<run>.sql` to staging (approved step).
   - Write the account UUIDs into `.local/<run>-ledger.json` (0600).
3. **Create member A's records and add them to the ledger** (`.local/<run>-ledger.json`):
   - the marketplace listing, with `kind: "marketplace"` and a `query` from its title;
   - the pending job, with `kind: "job"`;
   - the group.
4. **Run the tests:** `scripts/acceptance/run-staging.sh <run>`.
5. **Check for residue.** `DATA-3` deletes all six accounts through the app.
   - Then `node scripts/qa-accounts.mjs residue <run>` and run its SQL; it is read-only.
   - Anything left over is removed only with the UUID-scoped fallback, which needs separate approval.
6. **Shred the credentials.**
   - `shred -u .local/qa-accounts-<run>.json`.
   - Record the results in `GISMATE_PHASE3_RESULTS_<run>.md` and the evidence register.

## What this does not cover

- Moderation reports, suspensions, the employer flow and administrator actions. Each still needs its own approval and retention plan.
- Native iOS and Android runs. These need device builds, which are not approved.
