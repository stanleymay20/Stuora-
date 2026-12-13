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

## Tier 2: stuora-assistant. Deployed; integrity and origins verified; end-to-end AI not yet verified

| Step | Time (UTC) | Evidence | Result |
|---|---|---|---|
| Backend state (condition 5) | before deploy | No `assistant_config` log entry between 2026-12-11 09:10 and 2026-12-13 09:10; v22's configuration was not observed, so no 503 was assumed | — |
| Fresh live revalidation | 09:10 | `get_edge_function`: version **22**, ezbr `d96b99d15c3ef1926d9720ee34a12c19d978595863bf3d07620ba0ed26c07a1c`, `verify_jwt=true`, entry `stuora-assistant/index.ts`, map `deno.json`. Version and bundle hash are identical to the copy Codex byte-verified; any redeploy changes both | ✅ no drift |
| Deploy `patched/stuora-assistant` (6 files, payload generated from the package as ASCII-escaped JSON) | 09:12:53 | **version 23**, ezbr `bbee57b66d229b0bdf7914aba5a123cce9d20a0bf9830e59b111b761f4bf370d`, `verify_jwt=true`, same entrypoint and import map | ✅ |
| Read-back | after deploy | Claude: same 6 file names; the added origin line is present; the `core.ts` combining-mark range is intact. **Codex: all 6 files' SHA-256 = `MANIFEST.tsv` `patched`**; JWT, entrypoint and import map preserved | ✅ |
| First startup `assistant_config` | Codex | `flag=true`, `providers=["groq"]`, `origins=5`. The previous count could not be retrieved | ✅ recorded |
| OPTIONS from QA / MAIN / unapproved preview | Codex | 204 with exact origin / 204 with exact origin / 403 | ✅ |
| POST (signed-in QA member) | Codex | **No POST reached v23**: the web build's `EXPO_PUBLIC_STUORA_AI_ASSISTANT` is off, so the Bot answered with keyword search ("Room in Berlin under 600 euros" → no matching listings). End-to-end AI is unverified; the QA-only activation proposal is in `docs/GISMATE_AI_ASSISTANT_QA_ACTIVATION.md` | 🟡 outstanding |

**delete-account and institution-email remain paused** (Stanley, 10:16) until the authenticated assistant request is verified. No rollback is indicated.

**Rollback for stuora-assistant:** deploy `baseline/stuora-assistant` (v22 content).

## Tier 2: remaining functions

| Function | Live version before | Notes for its own verification |
|---|---|---|
| stuora-assistant | 22 | Condition 5: **do not assume 503.** Read the boot log `assistant_config` (`flag`, `providers`, `origins`) on its first request after deploy, and record the backend's actual state before judging any response |
| delete-account | 15 | OPTIONS checks only. Its POST path is covered by the Phase 3 deletion test with a QA account |
| institution-email | 4 | OPTIONS checks; POST only without sending to a real address |

Each tier 2 function will be revalidated against `baseline/` immediately before its own deployment, and deployed and verified one at a time.

## QA-only AI assistant activation (PR #65 → `qa/employer-e04`)

Approval: Stanley, 2026-12-13 11:19 CET, for the QA staging preview only.

Independent pre-checks (Codex, before merge):
- **PR #65:** verified at `5717046`; CI 4/4; Codex's own build tests 10/10.
- **Model:** `GROQ_MODEL` is absent from all 19 staging secrets, so the default `openai/gpt-oss-20b` applies.
- **Groq account:** Free plan, $0.00 spent, no billing until an explicit upgrade, inference Zero Data Retention enabled.
- **Production:** the AI switch is disabled.

| Step | Time (UTC) | Evidence | Result |
|---|---|---|---|
| PR #65 head unchanged | 10:19 | Head `57170462bb3d…` = verified commit; base `qa/employer-e04` = `3af1aa0`; mergeable, clean | ✅ |
| Merge (merge commit, pinned to the head SHA) | 10:19 | `qa/employer-e04` → **`728a98b793e387cd8659cb203427dbbeef5208dd`** (parents `3af1aa0`, `5717046`). The merge tree is identical to the verified `5717046` tree | ✅ |
| Cloudflare Pages build | after merge | Check run "Cloudflare Pages": success. Deployment `99690b31` (`https://99690b31.gismate-staging.pages.dev`); branch alias `https://qa-employer-e04.gismate-staging.pages.dev` | ✅ built |
| Build log shows `GISMATE AI assistant UI: ENABLED (QA preview qa/employer-e04)` | Codex | Exact message confirmed in Cloudflare deployment `99690b31`. Claude (Chrome): the QA bundle `index-871b39dc…js` contains `aiAssistant:!0` (on) | ✅ |
| Main staging and production unaffected | Claude + Codex | Main staging bundle `index-003848fa…js` contains `aiAssistant:!1` (off); Codex confirmed main staging AI-disabled. Production is paused and untouched | ✅ |
| Genuine authenticated Groq inference through assistant v23 | Codex, 2026-12-13 | 5 signed-in questions, all "Answered by: Groq"; 5 × HTTP 200; 5 `assistant_reply` events (source groq) from v23 | ✅ |

**Also built:** the merge triggered the existing Vercel preview integration (`stuora-preview`, status success). Its AI switch comes from Vercel's own environment and is not affected by this change.

### Acceptance tests (QA preview, signed-in QA member unless noted)

Use generic queries with no personal data.

1. **Grounded result:** "Room in Berlin under 600 euros". An assistant POST reaches v23. The log shows `assistant_reply` with `source:"groq"`. The UI shows "Answered by: Groq" and only real GISMATE listings, or an honest "no matching housing".
2. **Empty result:** a query with no matches gives the deterministic "No matching … were found … I will not invent results."
3. **Account isolation:** a second QA member asks the same question. Results come only from rows that account may see under RLS. Nothing in the reply comes from another account's private data.
4. **Quota:** a 6th request inside one minute from one account returns `RATE_LIMIT` ("You have reached the assistant limit"), with no Groq call for that request. This consumes at most 5 Groq requests.
5. **Keyword fallback:** a Groq failure produces `provider_failed` in the log and a reply labelled "Keyword search". A server refusal gives "Keyword search (AI unavailable: CODE)" on the client. Observe, do not force: no secret or provider change is authorised.
6. **Signed-out visitor:** no assistant POST; keyword search only.
7. **Spend:** the Groq usage dashboard still shows $0.00 afterwards.

delete-account and institution-email follow, one at a time, only after these pass. Tier 3 deferred; employer window closed.

### Acceptance results (2026-12-13)

| # | Test | Evidence | Result |
|---|---|---|---|
| 1 | Grounded result | Codex: "Room in Berlin under €600", "Student jobs in Potsdam", "Room in Hamburg under €450", "Marketplace bicycle in Berlin", "Housing in Potsdam under €500". Each answered by Groq; staging holds no matching listings, so each honestly returned none. Cities and budgets were respected; nothing was invented | ✅ (no positive match possible: staging has no genuine listings) |
| 2 | Empty result | As above: the deterministic "No matching … were found … I will not invent results" | ✅ |
| 3 | Account isolation (live, second account) | Not run: no labelled QA accounts or listings exist on staging. Codex: 46/46 database and authorization tests passed | ⏳ multi-user acceptance run |
| 4 | Quota | The 6th request within a minute showed "You have reached the assistant limit. Try again later."; the log has one HTTP 429 `RATE_LIMIT`; 5 admitted requests counted against the daily quota | ✅ |
| 5 | Keyword fallback on provider failure | No provider failure occurred. Not forced, by instruction. The client fallback is covered by `bot-ai.spec` (mocked) | ⏳ unobserved live |
| 6 | Signed-out visitor | Claude (Chrome, QA preview, signed out): "Answered by: Keyword search" with the members-only message; no `functions/v1` request. Codex: same, no assistant request in the logs | ✅ |
| 7 | Spend | Codex: Groq dashboard shows $0.00 (subject to Groq's reporting delay) | ✅ |

**Verdict:** the AI integration is functionally verified on staging. Two items remain: live second-account isolation (needs the multi-user acceptance run) and live fallback (unobserved, not to be forced). No rollback indicated.
