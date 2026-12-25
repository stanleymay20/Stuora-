# GISMATE capacity qualification programme (100 / 500 / 1,000 concurrent users; 5,000 plan)

Status: **designed, not run.** Nothing here is approved: the environment, its plan and compute size,
the synthetic population and every test run need separate owner approval. No production system and
no third-party provider (AI, VBB, email) is ever loaded.

Written 22 Dec 2026 against QA `81405f64fc21c4af2adf053abf39f07a12c7c664`; corrected the same day after
independent review (platform limits, workload arithmetic, spike accounts, measurements, cost).

## 1. What is known today (evidence) and what is not

| Evidence | Class | What it shows | What it does NOT show |
|---|---|---|---|
| 20 concurrent staging search readers, 60 s: p95 352 ms, p50 160, p99 458, max 3,262; 6,241 requests, 0 errors (21 Dec) | LIVE | Search API under light load on near-empty staging | Behaviour with data volume, writes, Realtime or >20 users |
| `PERF_REALISTIC_VOLUME_20261221.md`: 20 DB clients, 4,000 / 20,000 listings, mixed p95 131 / 488 ms, 293 / 67 req/s, CPU-bound on 2 cores | LOCAL | Catalogue CPU grows with ACTIVE listings (~1.5 ms per 1,000); R-18 | Network, Auth, PostgREST, Edge Functions, Realtime, hosted compute |
| Same report, R-18 section (#163, not applied): browse p95 380 → 191 ms, CPU 29.0 → 16.3 ms per request at 20,000 listings | LOCAL | The catalogue scan no longer grows with active listings once the client filters on `kind_key` | Anything hosted; the client switch is not yet made |

**Not demonstrated:** any concurrency above 20 users (and the 20 were search *readers*, not 20 full
user sessions with sign-in, writes, messaging and Realtime), any write-heavy or messaging workload, Realtime at
scale, storage, account deletion under load, spike recovery. The 20-reader result is not evidence for
1,000 interactive users.

## 2. Platform limits and billing that shape the plan (official Supabase docs, read 22 Dec 2026)

Two different things must not be confused: the **technical limit** (how many connections the platform
accepts) and the **included billing allowance** (how many are paid for by the plan).

| | Free | Pro (spend cap on or off) |
|---|---|---|
| Realtime concurrent connections, technical limit | 200 | 10,000 ("the same limits, with or without a spend cap"; Realtime limits page, updated 16 Dec 2026) |
| Realtime peak connections included in the plan | 200 | 500; above that $10 per 1,000 peak connections (usage page, updated 14 Dec 2026) |
| Realtime messages / s, channel joins / s | 100 / 100 | 2,500 / 2,500 |

- Peak connections are each project's highest concurrent count in the billing cycle, summed over
  projects. A connection counts once it has joined a channel; server-side connections count too.
- **With the spend cap on**, Realtime peak connections are a capped item. The cost-control page says
  further use is then disallowed until the next cycle, without charge; the peak-connections page
  speaks of a notification and a grace period under the Fair Use Policy. **We keep the spend cap on**
  and design every stage to stay **below 500 peak connections** (section 4), so neither applies.
- **Compute is not covered by the spend cap** (nor custom domain, IPv4, PITR, extra IOPS). Compute
  hours are billed whatever the cap, so the campaign limits them itself (section 5).
- stuora-staging is on the **Free** plan (200 Realtime connections, shared Nano). A 500- or 1,000-user
  stage cannot run there.
- Compute sizes (monthly; direct / pooler connections; recommended values): Micro ~$10 (60 / 200),
  Small ~$15 (90 / 400), Medium ~$60 (120 / 600), Large ~$110 (160 / 800, 2 dedicated vCPU), XL ~$210
  (240 / 1,000, 4 vCPU), 2XL ~$410 (380 / 1,500, 8 vCPU). Billed hourly (Large $0.1517/h, XL $0.2877/h).
  Changing size restarts the database.

## 3. Pre-conditions before any 500- or 1,000-user stage

1. **R-18 fixed, reviewed, applied and the client switched to `kind_key`** (#163: migration written,
   not applied; LOCAL browse CPU 29.0 → 16.3 ms per request at 20,000 listings). Before that fix a catalogue read costs ~30 ms of database CPU at
   20,000 listings, so the ~60 catalogue reads/s of the 1,000 stage (about half of ~120 req/s) would
   need ~1.8 cores for the catalogue alone, and ~3.6 at the 2× spike. Without R-18 the 1,000 stage
   would mostly measure this known defect.
2. **Batched employer labels.** #145 checks up to 24 cards per Jobs viewer per minute (one RPC each).
   With 8 % of 1,000 users on Jobs that is up to ~32 RPC/s (400 RPC/s if all 1,000 were). The reviewed #151 `job_sources` (one call
   for up to 24 cards) must replace it, after the migration is separately approved.
3. **Inbox list check** (#153): one read of ≤ 50 ids per member every 30 s while the inbox is open,
   foreground only: ≈ 7 req/s at 1,000 users with 20 % in the inbox (≤ 33 if all were). Measured, not assumed, in the test.
4. Load generator and environment approved (section 5); stubs for AI, VBB and email in place.

## 4. Workload model (assumptions, to be replaced by measured analytics)

A "concurrent active user" = a signed-in session that performs an action at least once every 2 min.

**Think time:** uniform 5-30 s per action, so the **mean is 17.5 s** (not 12 s as first written).
**Calls per action:** uniform 1-3, mean 2. Server time per action (~0.3 s) is small against think time.

| Journey | Share | Actions |
|---|---|---|
| Browse and search | 47 % | Home, Explore section switch, category list, search EN/DE, city filter, open details, page 2 |
| Messaging | 20 % | Open inbox (list check every 30 s while open), open a conversation (Realtime subscription), send 1-3 messages, load older |
| Listings | 10 % | Create marketplace/housing listing, edit, close; own list reconciles |
| Groups | 10 % | Open group, read discussion, post, list members/files |
| Jobs, events, trips | 8 % | Lists with employer labels (one batched `job_sources` call per minute), participation |
| Account | 4 % | Profile view/save, notices, export (rate-limited) |
| Staff | 1 % | Moderation queue, decisions (synthetic reports only) |
| **Total** | **100 %** | (first version summed to 98 %) |

Background events (not counted as users): sign-ups through the Auth admin API without mail, account
deletions (0.1 % of users per minute), employer vacancy publication and revocation (a few per minute),
small synthetic group files.

**Request arithmetic (model, not measured):**
- Foreground: 2 calls / (17.5 s + 0.3 s) ≈ **0.112 req/s per user**.
- Inbox list check: 20 % of users × 1 / 30 s ≈ 0.0067 req/s per user (averaged over all users).
- Employer labels: 8 % × 1 / 60 s ≈ 0.0013 req/s per user (batched; per-card checks would be up to 24×).
- Token refresh (~1 per hour) ≈ 0.0003 req/s per user.
- **Total ≈ 0.12 req/s per user.** Sensitivity: with a 12 s mean think time it would be ≈ 0.17.

| Concurrent users | Steady API req/s | 2× spike req/s | Realtime connections (20 % in chats) | Spike Realtime |
|---|---|---|---|---|
| 100 | ≈ 12 (range 12-17) | ≈ 24 | ≈ 20 | ≈ 40 |
| 500 | ≈ 60 (60-86) | ≈ 120 | ≈ 100 | ≈ 200 |
| 1,000 | ≈ 120 (120-171) | ≈ 240 | ≈ 200 | ≈ 400 (< 500 included) |

The first version's 200-260 req/s at 1,000 users overstated the load about twofold. A test that only
reaches the corrected rate must still prove the per-user rate it assumed (measured calls per session).

Excluded or stubbed: AI assistant (rules-only path or a local stub; provider secrets absent), VBB
(`VBB_ACCESS_ID` absent, 503 by design), email (Auth users created without mail; registration mail
measured separately at low rate against a sink, never a real provider at volume).

## 5. Environment (needs owner approval and costs)

- A **separate, temporary Supabase project** `stuora-load` in a Pro organization (staging stays as
  it is). **Spend cap stays on** throughout (section 2). Deleted after the campaign.
- **Compute is capped by the plan, not by the spend cap:** start at Small; the size may be raised only to
  the approved ceiling (proposed: XL); a hard campaign deadline (proposed: 72 hours from creation)
  after which the project is deleted whatever the result; compute is set back to Small between runs.
- Database built from the exact QA commit's migrations; same functions; secrets for AI, VBB and email
  **absent** (fail-closed paths) or pointed at a local stub.
- **Synthetic population** (SQL generator, bcrypt hashes, `@load.gismate.invalid`, run id in every row).
  Every concurrent session uses its own account, so a 2× spike needs 2× unique accounts:
  | Stage | Steady sessions | Spike sessions | Unique member accounts (spike + 10 % spare) |
  |---|---|---|---|
  | 100 | 100 | 200 | 220 |
  | 500 | 500 | 1,000 | 1,100 |
  | 1,000 | 1,000 | 2,000 | **2,200** (the first version's 1,200 was too few) |
  Plus 20 moderators/admins/employers; 20,000 listings (growth) and a 4,000 first-year variant; 500
  groups; 5,000 conversations; 50,000 messages; small synthetic files only.
- **Load generator:** k6 (open source) on the owner's laptop or a separately approved machine; HTTP +
  WebSocket (Realtime). Not this workspace (its network allowlist does not reach new projects). The
  generator must itself be measured (CPU < 70 %, no dropped iterations); otherwise the run is invalid.
- **Client request ceilings** are reproduced from the app, not invented: label checks ≤ 24 ids per
  batch (one `job_sources` call per minute), inbox check every 30 s in the foreground only, catalogue
  pages of 24, AI and export rate limits as enforced server-side.
- Guards in the load scripts: target host must equal the approved `stuora-load` reference;
  staging and production references refused before any request (same pattern as `preflight.mjs`).
- **Teardown:** delete the project at the end or at the deadline; confirm deletion in the dashboard and
  in the next invoice; no data leaves the project except aggregate metrics.

## 6. Stages, measurements and proposed acceptance criteria (to approve BEFORE testing)

Each stage: 5 min ramp-up, 30 min steady, 2 min spike at 2x users, 10 min recovery, 5 min ramp-down.
Compute size starts at Small (100), Medium (500), Large (1,000) and is raised only when a stage
fails on CPU, recording the size at which it passed.

Measured per stage: request count; throughput; p50/p95/p99/max per endpoint group (reads, writes,
RPC, Edge Functions, Realtime delivery); error and timeout rates by status; database CPU, memory,
active/idle connections and pool saturation (pg_stat_activity, Supabase metrics); locks and waits
(pg_locks, wait events); slowest statements (pg_stat_statements, before/after reset); cache hit
ratio; storage latency; Realtime connection count and message delivery latency; recovery time after
the spike. Isolation sampled throughout (a member never receives another member's private rows).
Also measured: **Auth** sign-in and token-refresh latency and errors; **429** responses by endpoint (rate
limits are expected behaviour, counted separately from errors); **Realtime deliveries dropped** (messages
sent vs received per subscriber); **generator saturation** (k6 CPU, dropped iterations, iteration lag);
**calls per session** against the model in section 4; **cost tracking** (compute hours, compute size
changes, Realtime peak) read from the billing page before and after each run.

| Criterion | 100 | 500 | 1,000 |
|---|---|---|---|
| Read p95 / p99 | < 500 ms / < 1,200 ms | < 500 ms / < 1,500 ms | < 500 ms / < 2,000 ms |
| Write and RPC p95 | < 800 ms | < 1,000 ms | < 1,000 ms |
| Realtime message delivery p95 | < 2 s | < 2 s | < 2 s |
| Errors (5xx + timeouts) | < 0.5 % | < 0.5 % | < 1 % |
| Database CPU, steady | < 60 % | < 70 % | < 75 % |
| Pool / connections | < 70 % of limit | < 70 % | < 75 % |
| Spike recovery to steady p95 | < 2 min | < 2 min | < 3 min |
| Isolation violations | 0 | 0 | 0 |
| Calls to AI, VBB or email providers | 0 | 0 | 0 |
| Realtime messages dropped | 0 | 0 | 0 |
| Realtime peak connections | < 200 | < 500 | < 500 |

**Abort immediately:** 5xx + timeouts > 5 % for 1 min; p95 > 3 s for 2 min; DB CPU > 95 % for 3 min;
any isolation violation; any outbound call to a real third-party provider; any request to a host
other than `stuora-load`; Realtime peak approaching 500; generator CPU > 85 %; the campaign deadline. The existing approved target (p95 < 500 ms at 20 staging search readers)
stays as it is.

## 7. Future 5,000-concurrent-user plan (not to be tested now)

Expected needs, to confirm by the 1,000 stage's bottleneck data: R-18 fixed plus a partial index;
catalogue responses cached at the edge for anonymous-equivalent public reads where privacy allows
(member-only data cannot be cached publicly); read replica for catalogue/search; Realtime limited to
open chats (already the case); 5,000 users ≈ 1,000 Realtime connections (20 % in chats), within
the 10,000 technical limit, but above the 500 included: billing them needs the spend cap off at that
time (an owner decision then, not now); Edge Function and AI budgets per student
(already enforced) sized for volume; pooler sizing (XL/2XL: 1,000-1,500 pooled connections). Test
design as above with 5,000 virtual users from more than one load machine.

## 8. Cost estimates (USD, list prices checked 22 Dec 2026; estimates, not quotes)

Assumption, not measured: peak concurrent active users ≈ 2-5 % of registered users for a student
community app. Registered ≠ concurrent.

| Registered users | Assumed peak concurrent | Supabase | Notes |
|---|---|---|---|
| 1,000 | 20-50 | Pro $25 (Micro covered by the credit) ≈ **$25/month** | Free plan is not suitable for production (pauses when inactive, 200 Realtime) |
| 10,000 | 200-500 | Pro $25 + Small-Medium compute ($15-60, minus $10 credit) ≈ **$30-75/month** | Realtime within 500 with the cap on |
| 50,000 | 1,000-2,500 | Pro $25 + Large-XL ($110-210, minus $10) + Realtime above 500 ($10 per 1,000 peak, billed only with the spend cap off) ≈ **$135-245/month** | Needs R-18; MAU 50,000 within the 100,000 included; egress and storage to be measured |

Not included: transactional email provider, AI provider tokens, domain renewal, optional
point-in-time recovery, a second (staging) paid project, taxes. Each needs its own figure.

**Test campaign estimate** (project deleted within the deadline): Pro plan $25 per month if the
organization is not already on Pro; compute billed hourly whatever the spend cap (Small between runs
≈ $0.02/h; Large ≈ $0.15/h; XL ≈ $0.29/h): 72 hours with about 6 hours at XL and the rest at Small
≈ $3-5; compute credit $10/month may offset part of it; **no Realtime overage** because every stage
stays below 500 peak connections with the cap on. **Roughly $30-40 in total**, capped by the compute
ceiling and the deadline. Owner approval required before creating anything.

## 9. Decisions needed

1. Approve the Pro organization (or say no: then only the 100-user stage is possible, on a fresh Free
   project, without Realtime above 200).
2. Approve the temporary `stuora-load` project, the compute ceiling (proposed XL), the 72-hour
   deadline and the ~$30-40 campaign budget, with the spend cap kept on.
3. Approve the acceptance criteria in section 6 (or change them) before any test.
4. Confirm the load-generator machine.
