# GISMATE capacity qualification programme (100 / 500 / 1,000 concurrent users; 5,000 plan)

Status: **designed, not run.** Nothing here is approved: the environment, its plan and compute size,
the synthetic population and every test run need separate owner approval. No production system and
no third-party provider (AI, VBB, email) is ever loaded.

Written 22 Dec 2026 against QA `81405f64fc21c4af2adf053abf39f07a12c7c664`.

## 1. What is known today (evidence) and what is not

| Evidence | Class | What it shows | What it does NOT show |
|---|---|---|---|
| 20 concurrent staging search readers, 60 s: p95 352 ms, p50 160, p99 458, max 3,262; 6,241 requests, 0 errors (21 Dec) | LIVE | Search API under light load on near-empty staging | Behaviour with data volume, writes, Realtime or >20 users |
| `PERF_REALISTIC_VOLUME_20261221.md`: 20 DB clients, 4,000 / 20,000 listings, mixed p95 131 / 488 ms, 293 / 67 req/s, CPU-bound on 2 cores | LOCAL | Catalogue CPU grows with ACTIVE listings (~1.5 ms per 1,000); R-18 | Network, Auth, PostgREST, Edge Functions, Realtime, hosted compute |

**Not demonstrated:** any concurrency above 20 users, any write-heavy or messaging workload, Realtime at
scale, storage, account deletion under load, spike recovery. The 20-reader result is not evidence for
1,000 interactive users.

## 2. Hard platform limits that shape the plan (checked 22 Dec 2026, supabase.com)

- stuora-staging is on the **Free** plan: 200 Realtime concurrent connections, shared Nano compute.
  **A 500- or 1,000-user test cannot run on staging.**
- Pro: 500 Realtime concurrent connections with the spend cap on; **10,000 only with the spend cap
  off**; peak connections above the 500 included are billed in packages of 1,000.
- Compute sizes (monthly, connections direct / pooler): Micro $10 (60 / 200), Small $15 (90 / 400),
  Medium $60 (120 / 600), Large $110 (160 / 800, 2 dedicated vCPU), XL $210 (240 / 1,000, 4 vCPU),
  2XL $410 (380 / 1,500, 8 vCPU). Compute is billed hourly; Pro includes $10/month of compute credit.
  Changing compute size causes downtime.
- Pro includes 2 million Edge Function invocations and 5 million Realtime messages per month, and
  100,000 monthly active users.

## 3. Pre-conditions before any 500- or 1,000-user stage

1. **R-18 fixed and reviewed** (catalogue CPU per request grows with active listings; the
   unconfirmed-owner scan runs twice per request). At 20,000 listings a catalogue read costs ~30 ms of
   database CPU (LOCAL), so ~150 catalogue reads/s would need ~4.5 CPU cores. Without R-18 the
   1,000-user stage would only measure this known defect.
2. **Batched employer labels.** #145 checks up to 24 cards per Jobs viewer per minute (one RPC each).
   Illustrative only: 1,000 users all on Jobs = 400 RPC/s. The reviewed #151 `job_sources` (one call
   for up to 24 cards) must replace it, after the migration is separately approved.
3. **Inbox list check** (#153): one read of ≤ 50 ids per member every 30 s while the inbox is open,
   foreground only: ≤ 33 req/s at 1,000 users all in the inbox. Measured, not assumed, in the test.
4. Load generator and environment approved (section 5); stubs for AI, VBB and email in place.

## 4. Workload model (assumptions, to be replaced by measured analytics)

A "concurrent active user" = a signed-in session that performs an action at least once every 2 min.
Think time between actions: 5-30 s, mean 12 s (uniform-random per virtual user). Each action is
1-3 API calls. Steady state per user ≈ 0.15-0.25 API req/s, plus background checks.

| Journey (share of users) | Actions |
|---|---|
| Browse and search (45 %) | Home, Explore section switch, category list, search EN/DE, city filter, open details, page 2 |
| Listings (10 %) | Create marketplace/housing listing, edit, close; own list reconciles |
| Messaging (20 %) | Open inbox (list check every 30 s), open a conversation (Realtime subscription), send 1-3 messages, load older |
| Groups (10 %) | Open group, read discussion, post, list members/files |
| Jobs, events, trips (8 %) | Lists with employer labels (batched), participation |
| Account (4 %) | Profile view/save, notices, export (rate-limited) |
| Staff (1 %) | Moderation queue, decisions (synthetic reports only) |
| Background events | Sign-ups (Auth admin API, no email), concurrent account deletions (0.1 %/min), employer vacancy publication and revocation (a few per minute), group file upload (small, synthetic) |

Excluded or stubbed: AI assistant (rules-only path or a local stub; provider secrets absent), VBB
(`VBB_ACCESS_ID` absent, 503 by design), email (Auth users created without mail; registration mail
measured separately at low rate against a sink, never a real provider at volume).

Estimated steady load (model, not measured): 100 users ≈ 20-30 req/s; 500 ≈ 100-130 req/s;
1,000 ≈ 200-260 req/s, plus up to 33 inbox checks/s and ~200 Realtime connections (20 % in chats).

## 5. Environment (needs owner approval and costs)

- A **separate, temporary Supabase project** `stuora-load` in a Pro organization (staging stays as
  it is). Spend cap **off only for the 1,000 stage** (Realtime above 500). Deleted after the campaign.
- Database built from the exact QA commit's migrations; same functions; secrets for AI, VBB and email
  **absent** (fail-closed paths) or pointed at a local stub.
- Synthetic population (SQL generator, bcrypt hashes, `@load.gismate.invalid`, run id in every row):
  1,200 member accounts (1,000 + spares), 20 moderators/admins/employers; 20,000 listings (growth
  volume) and a first-year variant with 4,000; 500 groups; 5,000 conversations; 50,000 messages;
  small synthetic files only. Removed by dropping the project; residue check not needed beyond that.
- Load generator: k6 (open source, no fee) on the owner's laptop or a separately approved machine;
  HTTP + WebSocket (Realtime). Not this workspace (its network allowlist does not reach new projects).
- Guards in the load scripts: target host must equal the approved `stuora-load` reference;
  staging and production references refused before any request (same pattern as `preflight.mjs`).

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

**Abort immediately:** 5xx + timeouts > 5 % for 1 min; p95 > 3 s for 2 min; DB CPU > 95 % for 3 min;
any isolation violation; any outbound call to a real third-party provider; any request to a host
other than `stuora-load`. The existing approved target (p95 < 500 ms at 20 staging search readers)
stays as it is.

## 7. Future 5,000-concurrent-user plan (not to be tested now)

Expected needs, to confirm by the 1,000 stage's bottleneck data: R-18 fixed plus a partial index;
catalogue responses cached at the edge for anonymous-equivalent public reads where privacy allows
(member-only data cannot be cached publicly); read replica for catalogue/search; Realtime limited to
open chats (already the case), spend cap off (10,000 limit); Edge Function and AI budgets per student
(already enforced) sized for volume; pooler sizing (XL/2XL: 1,000-1,500 pooled connections). Test
design as above with 5,000 virtual users from more than one load machine.

## 8. Cost estimates (USD, list prices checked 22 Dec 2026; estimates, not quotes)

Assumption, not measured: peak concurrent active users ≈ 2-5 % of registered users for a student
community app. Registered ≠ concurrent.

| Registered users | Assumed peak concurrent | Supabase | Notes |
|---|---|---|---|
| 1,000 | 20-50 | Pro $25 (Micro covered by the credit) ≈ **$25/month** | Free plan is not suitable for production (pauses when inactive, 200 Realtime) |
| 10,000 | 200-500 | Pro $25 + Small-Medium compute ($15-60, minus $10 credit) ≈ **$30-75/month** | Realtime within 500 with the cap on |
| 50,000 | 1,000-2,500 | Pro $25 + Large-XL ($110-210, minus $10) + Realtime above 500 ($10 per 1,000 peak) ≈ **$135-245/month** | Needs R-18; MAU 50,000 within the 100,000 included; egress and storage to be measured |

Not included: transactional email provider, AI provider tokens, domain renewal, optional
point-in-time recovery, a second (staging) paid project, taxes. Each needs its own figure.

**Test campaign estimate** (one month, project deleted afterwards): Pro plan $25 if the organization is
not already on Pro; compute billed hourly while the project exists (Large ≈ $0.15/h, XL ≈ $0.29/h; a
two-day campaign on XL ≈ $15 incl. idle time at Small); one Realtime package for 1,000 peak
connections ≈ $10. **Roughly $35-60 in total.** Owner approval required before creating anything.

## 9. Decisions needed

1. Approve the Pro organization (or say no: then only the 100-user stage is possible, on a fresh Free
   project, without Realtime above 200).
2. Approve the temporary `stuora-load` project, compute ceiling and the ~$35-60 campaign budget.
3. Approve the acceptance criteria in section 6 (or change them) before any test.
4. Confirm the load-generator machine.
