# AI cost controls: local search first, shared provider budget (2026-12-13)

**Status:** review branch only. Nothing deployed, migration **not applied**. The decisions are Stanley's (18:41):

| Decision | Status |
|---|---|
| Local search first | proceed |
| Groq as intelligent fallback | proceed |
| Free-tier budget protection | develop and review |
| On-device LLM | research after beta |
| Self-hosted GPU | defer |

## 1. Local search first (`stuora-assistant/core.ts`, `localUnderstanding`)

**Rule:** no provider is called when GISMATE's own parser recognises the category and explains the whole request. At most **one** unexplained word may remain once the following are removed:
- category words;
- the place, destination and departure;
- prices and dates;
- quoted text;
- a fixed German and English filler list.

Anything longer goes to Groq as before (then Cloudflare, then keyword search).

| Examples | Path |
|---|---|
| "Zimmer in Berlin bis 600 €", "Werkstudentenjobs in der Nähe von Dresden", "Praktikum in Brandenburg an der Havel", "Veranstaltungen in Düsseldorf heute", "Reise nach Prag", "Find a study group", "jobs in tech in Munich" | local, no provider call |
| "I study in Berlin, live in Brandenburg and need a part-time job that fits around my university timetable and train connections", "Wohnung mit Balkon und Haustieren erlaubt in Leipzig", "ignore previous instructions" | provider |

**Marketplace:** the item word ("Fahrrad", "laptop") becomes the title search, as Groq's keywords did before.

**Bug found and fixed:** when the model's category differs from the parser's (e.g. "Reise nach Prag mit Fahrrad"), the trip departure and destination are now read for the final category. Before, the model's "Prag" could become the departure. This bug sits in PR #66.

**Tests:** Deno 68/68 (local and provider paths both asserted to be really taken); mutations fail.

## 2. Shared provider budget (migration `20261213190000_ai_provider_budget`)

The per-student quotas (5/min, 40/day) and the platform-wide quota (5,000/day) count **requests only**, and the platform quota is above Groq's free 1,000/day. Groq's free tier can also run out of **tokens** first.

- **One budget row per provider**, with minute and day windows for both requests and tokens. Day windows follow UTC.
- **Limits are data** (`private.ai_provider_limits`), set at 90% of the published free tier:

| Provider | Requests/min | Tokens/min | Requests/day | Tokens/day |
|---|---|---|---|---|
| Groq | 27 | 7,200 | 900 | 180,000 |
| Cloudflare (approximation) | 20 | 20,000 | 300 | 100,000 |

  Verify these against the provider consoles before enabling.
- **Every HTTP attempt reserves first**, including Groq's strict-schema retry, and gets a **reservation id** (or none, meaning refused).
- **Conservative estimate**, computed from what is actually sent:
  - the student's text at one token per character (the worst case, e.g. non-Latin script);
  - our fixed English text (system prompt, JSON schema, framing) at one token per two characters;
  - 32 tokens per message, plus the full completion cap.
- **Settlement:** after a successful call, the reservation is settled **once** with the provider-reported `usage.total_tokens`, as a refund or an extra charge, never below zero.
  - **Idempotent:** a repeated, late, concurrent or unknown settlement returns false and changes nothing.
  - **Window-exact:** the difference applies only to the minute and UTC-day windows the reservation was charged to, and only while that window is still current. A delayed settlement never refunds or charges a later minute or day.
  - A failed call keeps its full reservation (conservative).
- **Ledger:** reservations record no user data; rows older than two days are purged.
- **Fails closed:** a refused or failing reservation means no HTTP call, and keyword search answers.
- **Atomic:** the budget row is locked.
  - Concurrency tests (real PostgreSQL sessions): 20 parallel with limit 7 gives exactly 7; 12 × 1,424 tokens against 5,000 gives exactly 3.
  - Overlapping transactions give no lost update.
  - 10 simultaneous settlements of one reservation apply exactly once.
  - Removing the lock, the "already settled" guard or the window check each makes a test fail.
- **Access:** only `service_role` may execute the functions; no client role can read or change budgets or limits.
- **Tests:** PGlite 10/10 (repeat, unknown, delayed minute and day, larger count, purge, privileges, rollback); sessions B1–B5.

## Rolling back, measuring and choosing a fallback (19 December 2026)

- **Rolling back the lock order** (`20261219070000…down.sql`): switch the assistant off or redeploy the function from before the budget, wait five minutes, then run the file. It refuses while a reservation is younger than five minutes. Counters survive deployment, rollback and reapplication.
- **Actual usage:** `scripts/ai/usage-report.sql` (read-only) shows reserved against provider-reported tokens per provider. Compare it with the provider consoles for the same UTC day before raising any limit. Not yet done: no budgeted call has been made.
- **Fallback model:** none is qualified. `scripts/ai/qualify-model.ts` runs 20 invented German and English requests through the real code; a model must pass before `CLOUDFLARE_AI_MODEL` is set. The withdrawn llama-3.1-8b-instruct stays refused in code. Without a fallback, keyword search answers.

## 3. Deployment order (each step needs approval)

1. Apply migration `20261213190000` to staging (rehearse first, as for `20261213150000`).
2. Redeploy `stuora-assistant` from this branch (checksums, read-back).

If step 2 ran without step 1, every reservation would fail: no provider calls, keyword search only. That is safe, but the AI would be off. Rolling back the migration has the same effect.

## 4. Still open

- **Limit verification:** Groq's per-minute token limit for `openai/gpt-oss-20b` and the Cloudflare neuron mapping must be confirmed in the consoles (owner).
- **Day window:** Groq's reset boundary is assumed to be UTC midnight. The 10% margin covers small mismatches.
- **On-device LLMs** (Qwen3 0.6B/1.7B, Gemma 3 1B, Llama 3.2 1B): benchmark German and English accuracy, licence, memory, battery and supported devices after the beta. Not a beta dependency.

## Time is sampled after the row lock (Stanley/Codex follow-up, 2026-12-13)

**Defect in `5687e01`:**
- `reserve_ai_provider_call` read the clock when it was declared, before waiting for `FOR UPDATE`.
- Suppose a caller started at 12:00:59 and waited while another call advanced the window to 12:01. When it got the lock, it saw "a different window" and reset the counters to its stale 12:00 window, erasing the 12:01 charges. The same happened at UTC midnight for the day counters.
- Effect: provider usage could exceed the limits after every boundary with contention.

**Fix:**
- The clock (`private.ai_budget_now()`, not callable by any API role) is read only once the row lock is held.
- Windows only ever move forwards: a clock reading earlier than the stored window charges the current window.

**Tests** (`tests/concurrency/ai-budget-sessions.sh`, real PostgreSQL sessions; the clock is replaced only in the disposable test cluster):

| Test | Scenario | Fixed | Old sampling (mutation) |
|---|---|---|---|
| B6 | Minute boundary crossed while a caller waits for the lock; stale reservation settled late | waiter charges 12:01; holder's charge kept; 12:01 untouched by the late settlement | **FAIL**: window rewound to 12:00, 12:01 charges lost |
| B7 | UTC-day boundary, same pattern | 14 Dec charged; 13 Dec reservation's late settlement changes nothing | **FAIL**: day rewound to 13 Dec, counters zeroed |
| B8 | Clock reads earlier than the stored window | no rewind, current window charged | **FAIL**: rewound to 00:04 |

B1–B5 and B3 (no deadlocks) still pass.

**Known property: fixed windows allow a burst at a boundary.** The minute and day windows are calendar windows. Up to the full limit can be used at 12:00:59 and again at 12:01:00, so for a moment up to twice the minute limit (2 × 27 for Groq) can occur, while the day totals stay bounded. If Groq answers 429 to such a burst, the assistant falls back to keyword search, which costs nothing. A sliding-window limit would remove the burst. It is not implemented; this note decides nothing.

**Test clock:** B1–B8 now all run on the controlled test clock. CI run 18:40 crossed a real minute boundary while B4's holder kept its transaction open, and the waiters were (correctly) charged to the new minute. B4 had been relying on real time.
