# Approval request: staging Edge Function origin correction (QA preview)

Status: **prepared, not deployed.** Nothing here has changed any remote system.
Target: staging project `uptjcspizukpjcoayhtn` only. Production `mljmifovcthvtuquvyzf` is not touched.

## Defect (independent finding, Codex, 2026-12-13)

The employer QA preview `https://qa-employer-e04.gismate-staging.pages.dev` cannot call Edge Functions.

Read-only log check (Claude, `function_logs`, 2026-12-13 04:39–04:44 UTC):
- Seven `origin_rejected` events, each with `configured: 6`, alongside `external_config` cold starts.
- Main staging works.

Cause:
- `appOrigins()` in `supabase/functions/_shared/http.ts` adds exactly one Pages origin for the staging project, `https://gismate-staging.pages.dev`.
- The QA preview's stable branch alias was never added.

## Fix (branch `review/claude-a11y-20261213`, commit `b84f197`; head `c72a545`)

- **One frozen list of two exact origins:** `STAGING_PAGES_ORIGINS` = `https://gismate-staging.pages.dev`, `https://qa-employer-e04.gismate-staging.pages.dev`.
- **Staging only:** the list is applied only when `SUPABASE_URL` is the staging project.
- **Still rejected (HTTP 403):** no wildcard is used. Per-deployment hash subdomains, other branch aliases, look-alike hosts, `http:`, `null` and `*` are all rejected.
- **Existing origins preserved:**
  - `STUORA_ALLOWED_WEB_ORIGINS` (plural) is still honoured.
  - `STUORA_ALLOWED_WEB_ORIGIN` (singular) is still honoured.
  - The two reviewed Vercel previews in `external-data` remain.
  - `STUORA_STAGING_WEB_ORIGIN` remains.
- **Unchanged:** JWT verification (`Auth.getUser`), `require_external_student`, quotas and rate limits, `verify_jwt`, and the trusted-media release gates.
- **Production and other projects:** the origin sets are identical to before (unit-tested).

## Review of every Edge Function

| Function | Browser-facing | Before | After |
|---|---|---|---|
| external-data | yes | `appOrigins` → QA alias rejected (**the observed defect**) | QA alias accepted on staging |
| stuora-assistant | yes | same as above | same fix |
| delete-account | yes | same as above | same fix |
| institution-email | yes | same as above | same fix |
| group-file-download | yes | **separate discrepancy:** a single exact `STUORA_ALLOWED_WEB_ORIGIN`; no staging Pages origins at all | the single secret plus the staging list (staging only) |
| group-file-intake | yes | same separate discrepancy | same |
| listing-photo-intake | yes | same separate discrepancy | same; `trustedMediaWriteGate` still reads the single secret |
| group-file-cleanup | no (server job, `verify_jwt=false`) | no CORS | unchanged, not deployed |
| group-file-pdf-scan | no (server job, `verify_jwt=false`) | no CORS | unchanged, not deployed |

## Verification already done (local)

- `deno test --allow-read supabase/functions/_shared`: 5 passed.
  - QA alias accepted on staging only; look-alikes rejected; production unaffected; the list is exact and frozen; single-secret behaviour preserved.
- Mutation check: removing the QA alias makes 3 tests fail.
- `deno check` could not run locally because jsr.io is blocked. CI runs it on PR #64.

## File SHA-256 at `c72a545`

| File | SHA-256 |
|---|---|
| `_shared/http.ts` | `87b4fc77bd38ce25f6057c40a33a5f5ce16da2e33c17bd7bf629e1342d64934e` |
| `external-data/index.ts` | `8e020437e74ff62ecfef8f85431cfe1473e77ff49bcba6a9cc0af12d5b9ae563` |
| `delete-account/index.ts` | `223ed8a7e21107b6b19a33895a08c384c6fdc3ddb66c8742fb671eec4299ea2f` |
| `stuora-assistant/index.ts` | `5ddd7fbc32d87b23928b04409b8f5687c0b1a5277d5f12c3219e2f0915523c56` |
| `institution-email/index.ts` | `7c8305170630c5a1eec5eb7055b28525fc040cb01f03080a2592ec2e67615bc7` |
| `group-file-download/index.ts` | `145a689f2d27eef84d65eaa04fc3f6ce5b79d3a31c1ffc2e03d4291440c0bff8` |
| `group-file-intake/index.ts` | `135b6c2a3e61d258022043e75a3636378349b2dda902d1341f5fffaf27975ce3` |
| `listing-photo-intake/index.ts` | `a6d97d7928179b687bc1f2b3c5b333e5e8c8e32a3ede9129caafd2a0c9523a18` |

## Remote change requested: code deployment only

No secrets change. No CORS disablement. No migration.

The deployed versions may come from earlier commits. Every tier therefore starts with a **source diff:**
1. Fetch the deployed source of each function.
2. Compare it with `4218a86` (this branch before the fix).
3. Any difference other than the origin lines stops that function's deployment and is reported.

| Tier | Functions | Why |
|---|---|---|
| **1 (fixes the reported defect)** | `external-data` | Restores external data on the QA preview |
| 2 | `stuora-assistant`, `delete-account`, `institution-email` | Same defect; needed for the Phase 3 account and deletion tests on the QA preview |
| 3 | `group-file-download`, `group-file-intake`, `listing-photo-intake` | Separate single-origin discrepancy; needed for the file-isolation tests on the QA preview. Last deployed earlier (versions 5, 5, 17), so the drift risk is highest |

### Procedure for each function

- Deploy from commit `c72a545` with its existing `verify_jwt` and import map, using the Supabase MCP `deploy_edge_function`.
- After deployment:
  - **Startup log:** `external_config` / `assistant_config` shows `origins` = previous count + 1, or unchanged if the alias was already set by secret.
  - **QA preview:** OPTIONS from the QA alias returns 204 with an exact `Access-Control-Allow-Origin`.
  - **Rejection:** OPTIONS from a hash subdomain returns 403.
  - **Main staging:** its OPTIONS behaviour is unchanged.
  - **Authentication:** an unauthenticated POST returns 401 `AUTH`.

The browser checks need the network allowance or the cloud browser.

**Rollback:** redeploy the source fetched in the source diff, byte for byte.

## Exact approval wording requested

> Approve deploying Edge Function tier(s) [1 / 1–2 / 1–3] to staging `uptjcspizukpjcoayhtn` from commit `c72a545`, after a clean source diff against `4218a86`, with the post-checks and rollback above. No secrets, migrations or production changes.
