# Proposal: AI assistant on the employer QA preview only (staging)

Status: **prepared, not activated.** No secret, dashboard, branch or deployment has changed.

## Findings

**Backend** (Codex, `stuora-assistant` v23 first-startup log, 2026-12-13):
```
assistant_config: flag=true, providers=["groq"], origins=5
```
- The server is switched on and has a Groq key.
- No Cloudflare Workers AI fallback is configured.
- Successful Groq inference has **not** been observed.

**Frontend:**
- The web build gates the assistant on `EXPO_PUBLIC_STUORA_AI_ASSISTANT`. Neither staging build sets it, so the Bot uses keyword search and never calls the server.
- Codex's signed-in search on the QA preview showed "Answered by: Keyword search", and no assistant POST was recorded.

## Change prepared (branch `review/claude-ai-qa-20261213`, based on `qa/employer-e04` at `3af1aa0`)

**Build gate.** `scripts/build-cloudflare-web.mjs` gains `aiAssistantPreviewEnabled(env)`. It is true only when **all** of these hold, identical to the employer preview gate:
- the build runs on Cloudflare Pages;
- branch `qa/employer-e04`;
- project `gismate-staging`;
- `EXPO_PUBLIC_STUORA_ENV=staging`;
- backend = the staging URL.

Only then does the build set `EXPO_PUBLIC_STUORA_AI_ASSISTANT=enabled`.

**Scope limits:**
- Every other Cloudflare Pages build has `EXPO_PUBLIC_STUORA_AI_ASSISTANT` **removed**, even if the Pages dashboard or the shell supplies it. An inherited value cannot activate the assistant outside the QA preview. This is the same rule as the employer switch, and the build log prints `GISMATE AI assistant UI: disabled`.
- A preview pointed at the production backend is refused before any export (existing rule).
- No Cloudflare dashboard (global) setting is touched.
- **Mobile builds are separate:** `eas.json` already enables the assistant in the staging profile `play-internal`, which `testflight`, `ios-simulator` and `device-test-android` extend, and disables it in `store-production`. An existing test enforces both. This change does not touch them, and no mobile build is being made.

**Tests:**
- `tests/cloudflare-build.test.mjs`:
  - QA → enabled;
  - main staging, production, wrong project, environment or backend, and builds outside Cloudflare → not switched on;
  - an **inherited** `enabled` is stripped on main staging, a wrong project and production;
  - a production-backend preview is refused.
  - Mutations: removing the strip fails the test, and so does a gate that is always true.
- `tests/web/bot-ai.spec.ts` (runs in CI with the switch on):
  - a signed-in member's request reaches the server with a bearer token;
  - the body contains **only** `query` and `selectedCity`;
  - the "Answered by: Groq" label is shown;
  - server refusals `FEATURE_DISABLED`, `UNAVAILABLE` and `STUDENT_REQUIRED` fall back to keyword search, and the label says why;
  - signed-out visitors never call the assistant.
- `tests/web/bot.spec.ts`: the disclaimer must match the build. With the switch on it discloses that the question is sent to an AI service.
- PR #63 adaptation (Codex patch `2629589`, applied here as `8247614` with the inherited-value strip on top), 13 December 2026:
  - all 10 build tests passed;
  - 58 mocked desktop and mobile-web tests passed across the Bot, external-feed, employer and journey suites with the switch on;
  - 24 Bot tests passed with it off, the 10 AI-only tests skipped.
- Live Groq inference is still unverified.

## What stays as it is (verified in code)

**Data flow:**
- Only the student's question (at most 280 characters, control characters stripped) goes from the Edge Function to Groq, together with a fixed system prompt.
- The server does not attach profile fields or the selected city. Personal details typed into the question itself can still reach Groq. Use a generic QA query.

**Gating and limits:**
- The model only parses intent. Its city, price and keywords are discarded unless they appear in the student's own words.
- Results always come from GISMATE, under the student's own JWT and RLS.
- Requests need JWT verification, `require_external_student` and the quota (`consume_ai_request`): 5 per minute and 40 per day per student, 5,000 per day across everyone.

**Fallback and logging:**
- Any provider failure falls back to keyword search.
- Logs hold reason codes and counts only, never the question or the key.

## Provider privacy, retention and cost (Groq, checked 2026-12-13)

Source: Groq's "Your Data in GroqCloud" page (console.groq.com/docs/your-data), read 2026-12-13.

- **Retention:**
  - Groq does not retain inference requests by default.
  - Inputs and outputs may be logged for up to **30 days** for reliability or abuse monitoring.
  - Usage metadata is collected but contains no inputs or outputs.
- **Zero Data Retention:** "All customers may enable Zero Data Retention (ZDR)" in Data Controls (console.groq.com/settings/data-controls). With ZDR on, the reliability and abuse logs are not kept.
- **Location:** any retained data is in Google Cloud buckets in the United States, with standard contractual clauses for transfers.
- **Training.** The [Groq Services Agreement](https://console.groq.com/docs/legal/services-agreement) bars training and fine-tuning on inputs and outputs unless the customer gives explicit permission or instructions. Check the applicable agreement and organisation settings before launch.
- **Cost:**
  - Groq's free tier needs no card and is limited only by rate.
  - The default model `openai/gpt-oss-20b` allows 30 requests per minute and 1,000 per day.
  - Beyond that, Groq answers 429 and GISMATE falls back to keyword search, so on the free plan **€0**.
  - A charge is possible only if a payment method is added (Developer tier).
  - One Bot question can use up to two Groq calls, because of the plain-JSON retry after a strict-schema 400.

## Account checks

| Check | Result (Codex, Groq console, 2026-12-13) |
|---|---|
| Plan | ✅ Free |
| Spend to date | ✅ $0.00 |
| Billing requires an upgrade | ✅ Confirmed |
| Zero Data Retention for the inference API | ✅ Enabled. This covers chat completions, which is all the assistant uses |
| Zero Data Retention, global | ⚠️ Disabled. Not needed for inference-only use; enabling it would also cover batch and fine-tuning, which GISMATE does not use |
| Stuora-labelled API key | ✅ Present |
| Model seen in account usage | ✅ `openai/gpt-oss-20b` |
| Training | ✅ The Groq Services Agreement bars training on inputs and outputs without explicit customer permission |
| **No payment method on file** | ⏳ **Unconfirmed:** owner to check in Groq billing settings |
| **Effective staging model** (`GROQ_MODEL` secret unset or a free-tier model) | ⏳ **Unconfirmed:** owner to check that the secret *name* is absent in Supabase → Edge Functions → Secrets, or that its value is a free-tier model. The startup log does not report the model, and Claude cannot read secrets |

## Activation step requiring approval

Merge draft PR `review/claude-ai-qa-20261213` → `qa/employer-e04` (PR #63's head branch, not main), once its CI is green and the two ⏳ checks above are confirmed. Cloudflare then rebuilds only the QA preview.

The branch also adds `'qa/**'` to the CI pull-request filter, the same change as on PR #64, so CI runs for PRs into `qa/employer-e04`.

### Verification after the preview rebuild

1. **Build log:** shows `GISMATE AI assistant UI: ENABLED (QA preview qa/employer-e04)`.
2. **Main staging is unchanged:** a main staging build shows `disabled` or `(inherited configuration)`, unchanged.
3. **A signed-in QA member asks** "Room in Berlin under 600 euros":
   - an assistant POST reaches v23;
   - the log shows `assistant_reply` with `source:"groq"`;
   - the UI shows "Answered by: Groq", with GISMATE results or an honest "no matching housing".
4. **Signed-out visitor:** no assistant POST.
5. **Fallback.** A Groq error can return a successful rules response labelled “Keyword search”. A refused assistant request can cause a client fallback that includes the reason. A rate limit has its own message.

**Rollback:** revert the merge on `qa/employer-e04`. The preview then rebuilds with keyword search; nothing on the server changes.

## Not covered

- **Production:** the gate cannot enable it.
- **Cloudflare Workers AI fallback:** not configured.
- **Activation outside the QA preview:** that would need its own decision and the training-terms check.
