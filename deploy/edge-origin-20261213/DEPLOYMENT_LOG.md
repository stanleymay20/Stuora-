# Deployment log: origin-only package (staging `uptjcspizukpjcoayhtn` only)

Approval (Stanley, relayed 2026-12-13 10:02 CET):
- Tiers 1 and 2 only, from commit `5b7bfbe5f46f0f847803bdc4d80cabac7ad779c1`, using `deploy/edge-origin-20261213/patched`.
- Tier 3 deferred. The employer window stays closed.
- No production changes, migrations, secret changes or merges.

Independent pre-check (Codex, 2026-12-13): all 37 live files are byte-identical to `baseline/`, and all 74 manifest entries are correct.

## Tier 1: external-data. Deployed; functional verification pending

| Step | Time (UTC) | Evidence | Result |
|---|---|---|---|
| Package at approved commit | 09:04 | Remote `review/claude-a11y-20261213` = `5b7bfbe`; `build.py --check`: 74 files match | ✅ |
| Fresh live revalidation | before deploy | `get_edge_function`: version 30, ezbr `58c90a1eca1d25ff…`, `verify_jwt=true`, entry `external-data/index.ts`, map `deno.json`. All 7 files byte-identical to `baseline/` (SHA-256 per file, `verify_live.py`) | ✅ no drift |
| Deploy `patched/external-data` | 09:05:38 | `deploy_edge_function`: **version 31**, ezbr `308df817ad2ff04f61b72960a15037f33f850683988e3e5bee8c8f94fe335fce`, `verify_jwt=true`, same entrypoint and import map | ✅ |
| Read-back | after deploy | All 7 live files byte-identical to `patched/` (`_shared/http.ts` `e4bba701…9305`; the other 6 unchanged from baseline) | ✅ |
| Boot log `external_config` | — | No request since deploy (logs empty at 09:06 UTC). Expected: `origins` 7 (was 6), `feeds:["ticketmaster"]`, `cityLookup:true`, `transit:"test"` | ⏳ |
| OPTIONS from QA / MAIN / HASH | — | Expected 204 + ACAO = QA / 204 + ACAO = MAIN / 403 `ORIGIN` | ⏳ needs network or cloud browser |
| QA preview, signed in: Ticketmaster events, city lookup (GeoNames), VBB **test** journey | — | Requires an authenticated browser session | ⏳ |

**Tier 2 has not started.** Under approval condition 2, it waits until the functional checks above pass.

**Rollback (if needed):** deploy `baseline/external-data` the same way, then read back and confirm it is byte-identical to `baseline/` (version 30 content).

## Tier 2: not started

| Function | Live version before | Notes for its own verification |
|---|---|---|
| stuora-assistant | 22 | Condition 5: **do not assume 503.** Read the boot log `assistant_config` (`flag`, `providers`, `origins`) on its first request after deploy, and record the backend's actual state before judging any response |
| delete-account | 15 | OPTIONS checks only. Its POST path is covered by the Phase 3 deletion test with a QA account |
| institution-email | 4 | OPTIONS checks; POST only without sending to a real address |

Each tier 2 function will be revalidated against `baseline/` immediately before its own deployment, and deployed and verified one at a time.
