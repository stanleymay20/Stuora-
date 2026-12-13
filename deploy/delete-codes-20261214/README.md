# delete-account: PR #76 stable outcome codes, staging-only package

Status: **prepared, NOT deployed.** Target: staging `uptjcspizukpjcoayhtn` only. Production (`mljmifovcthvtuquvyzf`) is out of scope.
Deploying needs Stanley's explicit approval. Nothing in this folder runs automatically.

## What it is

| | Source | Verified |
|---|---|---|
| `baseline/` | live staging **v16** (`deploy/edge-origin-20261213/patched/delete-account`) | Codex 4/4 SHA-256 on 13 Dec; guard test re-checks against that manifest |
| `patched/` | baseline with `delete-account/core.ts` and `delete-account/index.ts` replaced by PR #76 `e010e8e` | git blob ids pinned in the guard; `change.diff` is the full change (2 files) |

The live `core.ts` and `index.ts` are byte-identical to #76's base (#71 `086d984`), and the live `_shared/http.ts` equals the repository's, so the patch is exactly #76's diff. No database migration, secret, origin, JWT setting or other function changes.

## Behaviour change (from `core.ts`)

| Situation | v16 (today) | patched (#76) |
|---|---|---|
| Password missing / wrong | 401 `REAUTH_REQUIRED` | same code and status, plus `reason`: `missing` / `wrong` |
| Listing fails before any removal | original error | same, plus `deletion` record (0 removed, certain) |
| Listing fails after some removals | original error ("nothing was deleted", which is **false**) | 503 `STORAGE`, "Some files were removed, but the rest could not be listed…" |
| A remove call fails | 503 `STORAGE` | same code; `filesUncertain: true` (the batch may be partly removed); text depends on whether anything was removed before |
| Auth deletion fails, files were removed | 503 `AUTH` | same (legacy text kept) |
| Auth deletion fails, nothing removed | 503 `AUTH` "Files were removed…" (**false**) | 503 **`ACCOUNT_DELETE_FAILED`** (new code), "…no files were removed" |
| Success | `{ removedObjects }` | unchanged |

Every failure says `accountDeleted: false`. The deployed client (#71) and the #76 client both handle these: unknown codes and legacy texts map to the "uncertain" state, so nothing is ever shown as deleted when it is not. **Deploy order:** the server can go first; the #76 client only adds clearer wording.

## Evidence (class M: mocked dependencies; no staging call)

- `package-guard.test.mjs`: manifest, live-baseline equality, only two files changed, PR blob ids. 3/3.
- `core.test.ts`: #76's tests run against `patched/` code. 9/9 (5 new: partial listing, uncertain remove, `ACCOUNT_DELETE_FAILED`, `reason`, success unchanged).
- `deno check` of both entry points. Clean.
- All three run in CI (`edge-origin-package` job).

## Deployment (only after approval)

1. Confirm staging still runs v16: compare the four live files with `baseline` hashes in `MANIFEST.tsv` (read-only `get_edge_function`). If anything differs, **stop** and rebuild the package.
2. Deploy `patched/` as one function version, keeping `verify_jwt=true`, entry `delete-account/index.ts`, import map `deno.json`. Record the version and bundle hash.
3. Read back all four files and compare with the `patched` hashes.
4. Non-destructive checks: OPTIONS preflight (QA preview 204 with the exact origin, unapproved preview 403); POST without a JWT → 401; POST with a JWT but a wrong password on a **disposable QA account** → 401 `REAUTH_REQUIRED` with `reason: "wrong"`.
5. The uncertain and failure paths (`STORAGE`, `ACCOUNT_DELETE_FAILED`) cannot be produced safely on staging without fault injection. They stay class M. A real deletion is covered only by the Phase 3 deletion test (still **UNTESTED**, see `docs/GISMATE_PHASE3_READINESS_20261214.md`).

## Rollback

Deploy `baseline/` (v16 content, same settings), then read back and compare with the `baseline` hashes. There is no data or schema change to undo. A deletion that ran on the new version stays deleted either way; rollback changes only the error wording and codes.

## Risks

- `ACCOUNT_DELETE_FAILED` is new. An older client that predates #71 would show its generic error. #71 and later show "uncertain / retry", which is safe.
- The response now includes `deletion` and `reason` fields. They contain no personal data (counts and booleans).
