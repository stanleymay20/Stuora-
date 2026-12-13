# Deployment log: origin-only package (staging `uptjcspizukpjcoayhtn` only)

Approval (Stanley, relayed 2026-12-13 10:02 CET):
- Tiers 1 and 2 only, from commit `5b7bfbe5f46f0f847803bdc4d80cabac7ad779c1`, using `deploy/edge-origin-20261213/patched`.
- Tier 3 deferred. The employer window stays closed.
- No production changes, migrations, secret changes or merges.

Independent pre-check (Codex, 2026-12-13): all 37 live files are byte-identical to `baseline/`, and all 74 manifest entries are correct.

## Tier 1: external-data. Deployed and verified (PASS)

| Step | Time (UTC) | Evidence | Result |
|---|---|---|---|
| Package at approved commit | 09:04 | Remote `review/claude-a11y-20261213` = `5b7bfbe`; `build.py --check`: 74 files match | ✅ |
| Fresh live revalidation | before deploy | `get_edge_function`: version 30, ezbr `58c90a1eca1d25ff…`, `verify_jwt=true`, entry `external-data/index.ts`, map `deno.json`. All 7 files byte-identical to `baseline/` (SHA-256 per file, `verify_live.py`) | ✅ no drift |
| Deploy `patched/external-data` | 09:05:38 | `deploy_edge_function`: **version 31**, ezbr `308df817ad2ff04f61b72960a15037f33f850683988e3e5bee8c8f94fe335fce`, `verify_jwt=true`, same entrypoint and import map | ✅ |
| Read-back | after deploy | All 7 live files byte-identical to `patched/` (`_shared/http.ts` `e4bba701…9305`; the other 6 unchanged from baseline) | ✅ |
| Boot log `external_config` | after 09:06 | Codex (Supabase logs): `origins` 7, Ticketmaster enabled, city lookup enabled, transit `test` | ✅ |
| OPTIONS / browser access from QA, MAIN and an unapproved preview | Codex | QA and main staging access succeed; the unapproved deployment preview gets HTTP 403. Exact ACAO headers were checked against the deployed source | ✅ |
| QA preview, signed in: Ticketmaster, GeoNames, VBB | Codex (cloud browser, 2026-12-13) | 17 Ticketmaster Berlin events (e.g. Cirque du Soleil ALIZÉ, Eisbären Berlin vs Krefeld Pinguine); GeoNames: Potsdam and Potsdam West with attribution; VBB **test-system** journeys Berlin Hbf → Konrad-Zuse-Ring 11, Potsdam, with platforms and transfers. One 503 was `FEATURE_DISABLED` from the disabled jobs feed, as expected | ✅ |

**Tier 1 verdict (Codex): PASS for staging; no rollback.** Stanley approved proceeding with tier 2 individually.

**Rollback (if needed):** deploy `baseline/external-data` the same way, then read back and confirm it is byte-identical to `baseline/` (version 30 content).

## Tier 2: stuora-assistant. Deployed; byte-level read-back and functional checks pending

| Step | Time (UTC) | Evidence | Result |
|---|---|---|---|
| Backend state (condition 5) | before deploy | No `assistant_config` log entry between 2026-12-11 09:10 and 2026-12-13 09:10. The deployed v22 had not started in 48 h, so its server configuration was **not observed**. No 503 is assumed; the first startup log of v23 will show `flag`, `providers` and `origins` | ⏳ |
| Fresh live revalidation | 09:10 | `get_edge_function`: version **22**, ezbr `d96b99d15c3ef1926d9720ee34a12c19d978595863bf3d07620ba0ed26c07a1c`, `verify_jwt=true`, entry `stuora-assistant/index.ts`, map `deno.json`. Version and bundle hash are identical to the copy Codex byte-verified; any redeploy changes both | ✅ no drift |
| Deploy `patched/stuora-assistant` (6 files, payload generated from the package as ASCII-escaped JSON) | 09:12:53 | **version 23**, ezbr `bbee57b66d229b0bdf7914aba5a123cce9d20a0bf9830e59b111b761f4bf370d`, `verify_jwt=true`, same entrypoint and import map | ✅ |
| Read-back | after deploy | Same 6 file names; `_shared/http.ts` contains the single added `origins.add("https://qa-employer-e04.gismate-staging.pages.dev")`; the `core.ts` combining-mark range is intact. **Inline output, so not hashed by Claude.** Codex to confirm SHA-256 of all 6 files = `MANIFEST.tsv` `patched` | ⏳ byte check |
| First startup `assistant_config` | — | Record `flag`, `providers` and `origins` (expected `origins` = previous + 1) | ⏳ |
| OPTIONS from QA / MAIN / unapproved preview | — | Expected 204 + ACAO QA / 204 + ACAO MAIN / 403 `ORIGIN`. The preflight runs before the enabled check | ⏳ |
| POST (signed-in QA member) | — | Depends on the observed backend state: `FEATURE_DISABLED` 503 if `flag=false` or no providers; otherwise a normal reply with `source` | ⏳ |

**delete-account and institution-email have not been deployed.** They wait until stuora-assistant v23 is verified.

**Rollback for stuora-assistant:** deploy `baseline/stuora-assistant` (v22 content).

## Tier 2: remaining functions

| Function | Live version before | Notes for its own verification |
|---|---|---|
| stuora-assistant | 22 | Condition 5: **do not assume 503.** Read the boot log `assistant_config` (`flag`, `providers`, `origins`) on its first request after deploy, and record the backend's actual state before judging any response |
| delete-account | 15 | OPTIONS checks only. Its POST path is covered by the Phase 3 deletion test with a QA account |
| institution-email | 4 | OPTIONS checks; POST only without sending to a real address |

Each tier 2 function will be revalidated against `baseline/` immediately before its own deployment, and deployed and verified one at a time.
