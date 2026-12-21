# Database performance at realistic synthetic volume (21 Dec 2026)

Evidence class: **LOCAL** (throwaway PostgreSQL 16 cluster, synthetic rows, the app's own read
queries as signed-in members through the real row-security rules; `tests/load/db-load.sh`).
Measures the database only: no network, Auth, PostgREST or Edge Functions. 2 CPU cores, fsync off,
20 concurrent clients, 10 s per query. No hosted project, no AI or VBB provider was loaded.

## Results (p95 in ms; ms_cpu = database CPU per request)

| Volume | browse | page 5 | search | search none | fragments (R-16) | own | groups | directory | mixed |
|---|---|---|---|---|---|---|---|---|---|
| 2,000 members / 4,000 listings (first-year scale) | 124 (8.5) | 130 (10.7) | 107 (7.6) | 92 (5.0) | 130 (8.6) | 4 (0.2) | 18 (0.8) | 22 (1.1) | 131 (6.7) |
| 5,000 members / 20,000 listings (growth) | 408 (31.6) | 447 (34.4) | 383 (28.9) | 304 (22.1) | 498 (35.4) | 5 (0.2) | 14 (0.8) | 35 (1.8) | 488 (29.6) |

Throughput, mixed workload: 293 req/s (4,000 listings) and 67 req/s (20,000 listings), CPU-bound at 2 cores.
No errors in any run. At both volumes the p95 is measured with the CPU saturated, so it includes queueing.

## Finding R-18 (scaling, not a launch blocker at first-year volume)
Catalogue queries cost CPU in proportion to the number of ACTIVE listings, about 1.5 ms per
1,000 listings, independent of the 25 rows returned. EXPLAIN (20,000 listings, browse):
- `private.unconfirmed_listing_owner_ids()` reads every active listing to find owners who are not
  confirmed members (about 7-9 ms), and runs **twice** per catalogue request because the embedded
  `marketplace_details` row re-checks the listing's read rule.
- The listing scan is a sequential scan (filter on kind/status, top-N sort), 3,700 buffers.

Options for a reviewed migration (none applied, none written yet):
1. Derive unconfirmed owners from `auth.users` (unconfirmed, empty email, anonymous) instead of from all
   active listings; keep missing-account protection through the existing foreign keys
   (listings.owner_id -> profiles.id -> auth.users.id, both ON DELETE CASCADE). Needs the reviewer's
   view on R97's "owner with no account" case.
2. Let the details tables' read rule check only the listing id's existence (the listing's own rule
   already applies), removing the second evaluation.
3. A partial index `listings (kind, created_at desc, id) where status = 'active'`.

Acceptance threshold used earlier (p95 < 500 ms at 20 staging readers) holds at first-year volume
with large margin and only just at 20,000 listings on 2 cores.
