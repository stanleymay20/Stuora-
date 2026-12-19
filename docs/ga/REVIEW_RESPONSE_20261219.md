# Response to the independent review of 19 December 2026

**Overall: still NO-GO.** Nothing was merged, deployed or changed on staging. #96 and #97 have new commits, so the hashes reviewed this morning are void. The review package lists the current ones.

| Finding | Verdict | What changed | Proof |
|---|---|---|---|
| R96-01 physical expiry | **Confirmed** | Typed text and addresses are never stored, so there is nothing to expire. Keys are SHA-256; answers naming an address are not cached; the database refuses both (`external_cache_vbb_no_typed_text`) | `transit.test.ts`, `database-gen3.test.mjs` |
| R96-02 isolation, coalescing, pause | **Confirmed** | Identical searches share one request per instance. Refused key: 1 h. Rate limit: what VBB asks, else 10 min. Timeout or 5xx: 1 min, only after three in a row. Test and production pause separately | 20 parallel searches = 3 VBB calls; 9 failure kinds |
| R97-01 id enumeration | **Not exposed, one step open** | No redesign | See below |
| R97-02 vacancy kind | **Confirmed** (nothing enforced it) | Foreign key `(listing_id, 'job') → listings(id, kind)`: binds every write path, including the service role and SQL | `visibility-attacks.test.mjs` |
| R97-03 missing accounts | **Confirmed defect** | An owner without an `auth.users` row was shown; the original rule hid them. Such owners are now hidden | Differential test with missing, blank, anonymous and half-deleted accounts; 200 accounts deleted during 4,540 read rounds |
| R97-04 adverse data | **Confirmed** (linear lists) | Hashed sets | Benchmark below |
| R97-05 differential tests | Done | 16 account states × 5 policies, window open and closed, after rollback and reinstall | `visibility-rules.test.mjs`; four deliberate mistakes are each caught |
| AI-01 lock order | **Confirmed defect** | Budget row always locked first; purge skips rows in use | Deadlock reproduced (B9), gone after the fix; 5,249 rounds (B10) |
| AI-02 upper bounds | **Partly confirmed** | One token per UTF-8 byte; only models with checked neuron rates | #100 |
| AI-03 rollback resets usage | **Confirmed defect** | Rollback refuses for 24 hours; reapplying fails as a whole | `ai-provider-budget.test.mjs` |

## R97-01 in detail

`suspended_user_ids()` and `unconfirmed_listing_owner_ids()` must be executable by `authenticated`, because PostgreSQL checks policy functions with the reader's rights.

- They live in `private`. The API serves only the schemas it is configured for; Supabase's default is `public` and `graphql_public`.
- No function in `public` on staging runs caller-supplied SQL, so there is no detour (checked read only).
- `anon` can neither use the schema nor execute the functions.
- The existing `private.is_suspended(uuid)` has had the same protection since October. The new functions add listing, not just probing, if the schema were ever exposed.

**Not proven:** the exposed-schema setting is not readable through SQL. Check it in Supabase > API settings, and after deployment send one request for `/rest/v1/rpc/suspended_user_ids` with the `private` profile; it must be refused.
**For the reviewer:** if that is not enough, the alternative is a maintained "hidden" flag on listings and profiles, with triggers on the Auth table. It removes the functions but adds state that can drift.

## Benchmark

Isolated PostgreSQL 16, 2 CPU cores shared with the load generator, 5,000 members, 20,000 listings (60% active), 20 readers without pauses. **Database only.** Raw output is in the review package.

| | req/s | p50 | p95 | p99 | CPU per request |
|---|---|---|---|---|---|
| Old rules, browse | 2 | 42,171 ms | 42,426 ms | 42,426 ms | 4,201 ms |
| New, browse, normal data | 74 | 272 ms | 308 ms | 372 ms | 27 ms |
| New, mixed queries, normal | 86 | 271 ms | 348 ms | 448 ms | 23 ms |
| New, mixed queries, adverse | 75 | 297 ms | 430 ms | 464 ms | 27 ms |
| New, page 5, adverse | 59 | 328 ms | **508 ms** | 528 ms | 34 ms |

Adverse: 38% of owners unconfirmed, 20% of members suspended. Session memory peaked at 143 MB. No errors.
**Correction:** this morning's "0.1 s" came from lighter data and the rule that missed absent accounts. The single worst case here is 8 ms over the proposed 500 ms limit. The limit itself applies to the real staging API, which has not been measured.

## Found while answering

| Finding | Severity | State |
|---|---|---|
| The AI fallback model was deprecated by Cloudflare on 30 May 2026 | Medium | #100: no default; a listed model must be set and tested |
| The restore drill never contained sign-in identities, password hashes or second factors; a real backup could not have been restored into it | High | #99: drill uses staging's table shapes |
| The weekly backup would be stored as an artifact of this **public** repository (encrypted). It has never run | High | #99: refuses in a public repository. A private place for scheduled backups is still needed |
