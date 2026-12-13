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

## Change prepared (branch `review/claude-a11y-20261213`)

**Build gate.** `scripts/build-cloudflare-web.mjs` gains `aiAssistantPreviewEnabled(env)`. It is true only when **all** of these hold, identical to the employer preview gate:
- the build runs on Cloudflare Pages;
- branch `qa/employer-e04`;
- project `gismate-staging`;
- `EXPO_PUBLIC_STUORA_ENV=staging`;
- backend = the staging URL.

Only then does the build set `EXPO_PUBLIC_STUORA_AI_ASSISTANT=enabled`.

**Scope limits:**
- Every other build is left exactly as configured. Nothing is deleted, so main staging and production cannot change through this code.
- No Cloudflare dashboard (global) setting is touched.

**Tests:**
- `tests/cloudflare-build.test.mjs`: QA → enabled; main staging, production, wrong project, environment or backend, and builds outside Cloudflare → not switched on; an inherited value is preserved, not deleted. A mutation (gate always true) fails.
- `tests/web/bot-ai.spec.ts` (runs in CI with the switch on):
  - a signed-in member's request reaches the server with a bearer token;
  - the body contains **only** `query` and `selectedCity`;
  - the "Answered by: Groq" label is shown;
  - server refusals `FEATURE_DISABLED`, `UNAVAILABLE` and `STUDENT_REQUIRED` fall back to keyword search, and the label says why;
  - signed-out visitors never call the assistant.
- `tests/web/bot.spec.ts`: the disclaimer must match the build. With the switch on it discloses that the question is sent to an AI service.
- Local PR #63 adaptation, 13 December 2026. All 10 build tests and 58 mocked desktop/mobile-web tests passed across Bot, external feeds, employer and journey suites. Live Groq inference is still unverified.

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

## Owner checks before activation (no cost; Claude cannot see these)

1. **Free plan:** in the Groq console, the account is on the **Free** plan with **no payment method** on file. This is the €0 guarantee.
2. **Zero Data Retention:** turn it on under Data Controls, as the function header already instructs operators to do before enabling.
3. **Model:** `GROQ_MODEL` is unset (default `openai/gpt-oss-20b`) or set to another free-tier model. Do not reveal the value.
4. Confirm the applicable agreement and that the organisation has given no training permission.

## Activation step requiring approval

Use the QA-specific adaptation based on PR #63 at `3af1aa0`. The original change conflicts in CI and the PR #64 deployment log. The adaptation preserves PR #63’s tests and adds both Bot suites. Check CI on the revised commit before activation.

### Verification after the preview rebuild

1. **Build log:** shows `GISMATE AI assistant UI: ENABLED (QA preview qa/employer-e04)`.
2. **Main staging is unchanged:** a main staging build shows `disabled` or `(inherited configuration)`, unchanged.
3. **A signed-in QA member asks** "Room in Berlin under 600 euros":
   - an assistant POST reaches v23;
   - the log shows `assistant_reply` with `source:"groq"`;
   - the UI shows "Answered by: Groq", with GISMATE results or an honest "no matching housing".
4. **Signed-out visitor:** no assistant POST.
5. **Fallback.** A Groq error can return a successful rules response labelled “Keyword search”. A refused assistant request can cause a client fallback that includes the reason. A rate limit has its own message.

**Rollback:** revert the gate commit on `qa/employer-e04`. The preview then rebuilds with keyword search.

## Not covered

- **Production:** the gate cannot enable it.
- **Cloudflare Workers AI fallback:** not configured.
- **Activation outside the QA preview:** that would need its own decision and the training-terms check.
