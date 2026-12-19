# #76 delete-account: pre-deployment verification (14 Dec 2026, read-only)

**Status: READY TO ASK FOR APPROVAL. NOT DEPLOYED.** Every check below was read-only (Supabase MCP `get_project` and `get_edge_function`). Nothing was written.

| Precondition | Result | Evidence |
|---|---|---|
| Target project identity | ✅ `uptjcspizukpjcoayhtn` = **stuora-staging**, eu-central-1, `ACTIVE_HEALTHY`, Postgres 17 | `get_project`, 14 Dec 13:4x UTC |
| Not production / not Scroll University | ✅ ref differs from `mljmifovcthvtuquvyzf` and `wkovydojjpjncyjxkail` | same |
| Live baseline = package `baseline/` | ✅ delete-account **version 16**, `verify_jwt=true`, entry `delete-account/index.ts`, import map `deno.json`, **ezbr `6d40b9e9233f…e422`**, updated 13 Dec 10:29:56 UTC. The bundle hash and timestamp equal the v16 row in `deploy/edge-origin-20261213/DEPLOYMENT_LOG.md`, and the four files read back match `baseline/` | `get_edge_function`, 14 Dec |
| Rollback package | ✅ `baseline/` (v16 content). Guard test in CI: manifest and blob ids | `package-guard.test.mjs` |
| Change scope | ✅ 2 files (`core.ts`, `index.ts`); no schema, secret, origin or JWT change | `change.diff` |
| Backups | ⚠️ **Not verifiable with the available tools.** The change has no schema or data migration, so a backup is not needed to roll it back. The deletion tests delete only synthetic QA accounts. The local restore drill passes in CI (`backup-restore-drill`) | Owner: confirm the staging plan's backup setting if wanted |
| Authorisation | ❌ **Pending: Stanley's explicit approval.** A ChatGPT/Codex round cannot grant it | — |

## Synthetic-account acceptance matrix (after approval; QA accounts only, never real students)

Accounts: labelled QA accounts from `scripts/qa-accounts.mjs` (run id, passwords only in the 0600 manifest), created after `scripts/acceptance/preflight.mjs <run>` passes and **creation is separately approved**. Evidence class **S-App** (live staging) only where marked.

| # | Scenario | How on staging | Achievable live? | Expected |
|---|---|---|---|---|
| 1 | Successful deletion | QA account with 1 avatar and 2 listing photos → delete with the correct password | ✅ S-App | 200 `{ok, removedObjects: 3}`; storage prefix empty; `auth.users` row gone; `qa-accounts.mjs residue` = 0 |
| 2 | Wrong password | wrong password, then the correct one | ✅ S-App | 401 `REAUTH_REQUIRED` `reason:"wrong"`; nothing removed; the account still signs in |
| 3 | Partial storage deletion | needs Storage to fail mid-run | ❌ **only with fault injection**; stays class **M** (`core.test.ts`) | — |
| 4 | Uncertain storage outcome | same | ❌ class **M** | — |
| 5 | Account deletion failure (Auth) | needs the Auth admin API to fail | ❌ class **M** | — |
| 6 | Repeated requests | a) same JWT re-used after success; b) 6 wrong-password attempts | ✅ S-App | a) 401 `AUTH` (user gone); b) 429 `RATE_LIMIT` after the quota; no extra rows |
| 7 | Concurrent quota operations | AI requests and listing-photo attempts in flight during deletion | ✅ S-DB for the DB layer (`rate-windows-sessions.sh` R0–R10 against a staging branch DB is **not** possible at €0; the local Postgres 16 run passes in CI). Live: fire 3 assistant calls while deleting | no orphan quota windows; `residue` = 0 |
| 8 | Session invalidation | after #1, call `auth/v1/user` and refresh with the old tokens | ✅ S-App | access token → 401/403; refresh token → `invalid_grant` |
| 9 | Residual DB and storage records | `qa-accounts.mjs residue <run>` (row counts across all user-keyed tables and both buckets) | ✅ S-DB | 0 everywhere |

**Why no fault injection on staging:** a switch that makes Storage or Auth fail on request is a new attack surface in a deployed function. Scenarios 3–5 stay mocked (class M) and are labelled so in every report. If live evidence is required, the safe route is a throw-away Supabase branch, which is paid (needs owner approval).

## Deployment steps
Steps are in `README.md` (revalidate hashes → deploy `patched/` → read back → OPTIONS, no-JWT and wrong-password checks). Rollback: deploy `baseline/`.
