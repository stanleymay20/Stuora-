# Origin-only Edge Function package (staging), revision 2

Status: **prepared, not deployed.** It supersedes the first request (deploy from commit `c72a545`), which Codex correctly rejected. Target: staging `uptjcspizukpjcoayhtn` only.

## What changed from revision 1

Each package is now built from the **live deployed source**, not from the repository:

- `baseline/<fn>/` is a byte-for-byte copy of what runs on staging today. It doubles as the rollback package.
- `patched/<fn>/` is the baseline plus origin lines only.

How the live sources were identified (2026-12-13, read-only `get_edge_function`, all seven functions):

- **external-data:** fetched to disk and byte-compared. All 7 files are identical to the git blobs listed in `baseline.tsv`.
- **The other six:** each live file was matched to a single git blob using distinctive phrases. Where several blobs matched, the candidates were diffed and resolved against the fetched text:
  - `stuora-assistant/core.ts`: the variant that includes the provider error-code regex.
  - `institution-email/*`: the variant without the 12 December SMTP hardening.
  - `group-file-intake`'s bundled `listing-photo-intake/*`: the 5 MB / 16 M-pixel / gate-`false` variants.
- **Cross-check:** the baseline `_shared/http.ts` SHA-256 (`77b24fb2…`) equals the hash of the live file.
- **For Codex:** please verify every `baseline` SHA-256 in `MANIFEST.tsv` against the live files. That is the one step I could not do byte-for-byte for six of the seven functions.

## Codex's findings → resolution

| # | Finding | Resolution |
|---|---|---|
| 1 | `external-data` from the repo needs `take_ticketmaster_slot`, which staging lacks | The package keeps the live `index.ts` and `providers.ts` (no `acquire` hook). The guard test fails if `take_ticketmaster_slot` appears anywhere. No migration |
| 2 | `institution-email` repo code has extra SMTP hardening | The package keeps live `core.ts` (`07ac2767`). The hardening is split out for its own review: `comparison/SEPARATE_REVIEW.md` |
| 3 | `group-file-intake` media dependencies differ | The package keeps the live bundle: `MAX_INPUT_BYTES` 5 MB, `MAX_DECODED_PIXELS` 16 M, `MAX_IMAGE_SIDE` 8192, release gate `false`, `GROUP_FILE_UPLOADS_COMPILED_IN=false`. Asserted by the guard test |
| 4 | Verification expected identical responses | Replaced with a per-function table (below), derived from each live source's request order |
| + | (found while rebuilding) The repo's revision-1 file-function code imported `../_shared/http.ts`. `group-file-download` is deployed **flat** (`index.ts`, `core.ts` and `deno.json` at the root), so that import would not resolve | The package inlines the origin set and keeps the flat layout. The repo now carries the same inline code |
| + | (found while rebuilding) Revision 1 also added `https://gismate-staging.pages.dev` to the three file functions, which was never requested | Removed: those functions gain only the QA alias |

## The complete change

| Function | File changed | Lines | Baseline SHA-256 | Patched SHA-256 |
|---|---|---|---|---|
| external-data | `_shared/http.ts` | 2 comment lines replaced by 3; +1 `origins.add(QA)` | `77b24fb2…6a3f` | `e4bba701…9305` |
| stuora-assistant | `_shared/http.ts` | same | `77b24fb2…6a3f` | `e4bba701…9305` |
| delete-account | `_shared/http.ts` | same | `77b24fb2…6a3f` | `e4bba701…9305` |
| institution-email | `_shared/http.ts` | same | `77b24fb2…6a3f` | `e4bba701…9305` |
| group-file-download | `index.ts` | +3 (exact set), 2 comparisons | `92aa5aa3…81f1` | `6320fb8f…9349` |
| group-file-intake | `group-file-intake/index.ts` | +3, 2 comparisons | `f1cd0627…9eb9` | `75cba5e6…484e` |
| listing-photo-intake | `listing-photo-intake/index.ts` | +3, 2 comparisons | `d89b8e2f…80f0` | `23067f98…6206` |

- Full hashes are in `MANIFEST.tsv` (SHA-256 `959e5281…fffe2`).
- Every other file in every function is identical to live.
- The added origin is exactly `https://qa-employer-e04.gismate-staging.pages.dev`, on staging only. There is no wildcard and no other origin.
- Unchanged: JWT checks, membership, quotas, `verify_jwt` (true for all seven), compile-time locks, activation secrets and release gates. The gates still read the single `STUORA_ALLOWED_WEB_ORIGIN` secret.

## Evidence

**Local (2026-12-13):**
- `node --test deploy/edge-origin-20261213/package-guard.test.mjs`: 4/4 passed.
  - The package is reproducible from `baseline.tsv`.
  - Every baseline file hashes to its recorded live blob.
  - Exactly 45 changed lines, all on the origin allow-list, with an identical file set.
  - None of the repo-only changes are present, and the live media limits and locks are asserted.
- `deno test --allow-read deploy/edge-origin-20261213/package.test.ts`: 7/7 passed.
  - The packaged `http.ts` adds only the QA origin on staging, and production is unchanged.
  - Eight hostile origins get 403 with no ACAO header.
  - Each inline set evaluates to the secret plus QA on staging, and the secret only elsewhere.
- **Mutations:** adding `"null"` to one inline set fails both test files.
- **Type checks:** `deno check` cannot reach jsr.io from here.

**CI:** job `edge-origin-package` runs the guard, the behaviour tests and `deno check` on all 14 entry points (7 baseline and 7 patched, so a type error is attributable to one or the other).

## Tiers and recommendation

| Tier | Functions | Effect today | Recommendation |
|---|---|---|---|
| **1** | external-data | Restores Ticketmaster events, city lookup and VBB on the QA preview | Approve |
| **2** | stuora-assistant, delete-account, institution-email | delete-account becomes usable from the QA preview (Phase 3 deletion test). The assistant (disabled) and institution email (if its SMTP secrets are unset) still return 503, now with correct CORS | Approve with tier 1 |
| **3** | group-file-download, group-file-intake, listing-photo-intake | **No observable effect while disabled.** All three return 503 *before* the origin check; only the 503 response gains an ACAO header for the QA origin | **Defer** until file features are activated, a release that needs its own approval |

## Deployment procedure (per function, after approval)

1. **Fresh read:** run `get_edge_function` again and confirm the live files still hash to `MANIFEST.tsv` `baseline`. Any drift stops that function.
2. **Deploy** `patched/<fn>/` through the Supabase MCP `deploy_edge_function`. Keep the live entrypoint and import map, and `verify_jwt: true`:

   | Function | Entrypoint | Import map |
   |---|---|---|
   | external-data | `external-data/index.ts` | `deno.json` |
   | stuora-assistant | `stuora-assistant/index.ts` | `deno.json` |
   | delete-account | `delete-account/index.ts` | `deno.json` |
   | institution-email | `institution-email/index.ts` | `deno.json` |
   | group-file-download | `index.ts` | `deno.json` |
   | group-file-intake | `group-file-intake/index.ts` | `deno.json` |
   | listing-photo-intake | `listing-photo-intake/index.ts` | `listing-photo-intake/deno.json` |

3. **Read back** with `get_edge_function` and confirm the files hash to `MANIFEST.tsv` `patched`.
4. **Run the checks** below. Any unexpected result → **rollback:** deploy `baseline/<fn>/` the same way, then read back and confirm it equals `baseline`.

## Verification (expected responses, from each live source)

Notation: OPTIONS requests are sent with the given `Origin` and reach the function (the 403s Codex saw were function responses). QA = the QA alias, MAIN = `https://gismate-staging.pages.dev`, HASH = `https://0983d80c.gismate-staging.pages.dev`.

**Tier 1 — external-data** (methods: POST, OPTIONS)
- OPTIONS from QA: 204, ACAO = QA. This is the fix.
- OPTIONS from MAIN: 204, ACAO = MAIN. Unchanged.
- OPTIONS from HASH: 403 `{"code":"ORIGIN"}`, no ACAO. Unchanged.
- Boot log `external_config.origins`: 7, previously 6. It stays 6 if the alias was already supplied by a secret.
- QA preview, signed in: events load from Ticketmaster.

**Tier 2 — stuora-assistant** (POST, OPTIONS)
- OPTIONS from QA, MAIN and HASH: same as external-data. The preflight runs before the enabled check.
- POST: 503 `FEATURE_DISABLED`, because the assistant is not enabled. Unchanged.

**Tier 2 — delete-account** (POST, OPTIONS)
- OPTIONS from QA, MAIN and HASH: same as external-data.
- POST: not exercised here, because it is destructive. The Phase 3 deletion test covers it with a QA account.

**Tier 2 — institution-email** (POST, OPTIONS)
- OPTIONS from QA, MAIN and HASH: same as external-data.
- POST: unchanged behaviour. 503 `NOT_CONFIGURED` if the `GISMATE_SMTP_*` secrets are unset; otherwise the normal authenticated flow. Do not send a code to a real address in this check.

**Tier 3 — group-file-download** (GET, OPTIONS)
- All three origins, any method: 503 "File downloads are not enabled", because downloads are compiled off.
- ACAO = QA on QA's 503; none for HASH.

**Tier 3 — group-file-intake** (POST, OPTIONS)
- All three origins, any method: 503 "Group file uploads are not enabled", because uploads are compiled off.
- ACAO = QA on QA's 503; none for HASH.

**Tier 3 — listing-photo-intake** (POST, DELETE, OPTIONS)
- All three origins, any method: 503 `FEATURE_DISABLED` while `STUORA_TRUSTED_MEDIA_ACTIVATION` is not `STAGING_APPROVED`.
- ACAO = QA on QA's 503; none for HASH.

Notes on running the checks:
- **Gateway 401:** with `verify_jwt` on, a POST without a valid JWT may get a gateway 401 before reaching the function. So the POST checks above use a QA member session, or are left to the Phase 3 browser run.
- **Who runs them:** the browser checks need either the network allowance (`*.supabase.co`, `*.pages.dev`) or Codex's cloud browser.

## Approval wording requested

> Approve deploying tier(s) [1 / 1–2] of `deploy/edge-origin-20261213/patched` to staging `uptjcspizukpjcoayhtn`, after the fresh-read hash check, with read-back, the verification table and the baseline rollback. Tier 3 deferred. No secrets, migrations, merges or production changes.
