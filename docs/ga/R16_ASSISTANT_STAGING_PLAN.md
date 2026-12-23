# R-16: assistant deployment and live recall run on stuora-staging

**Status: prepared, not executed.** Nothing here is approved until the owner approves the three
items in "Approval requested". Production is out of scope.

## What is deployed

`supabase/functions/stuora-assistant` from QA `54806ce3` (#147 merged at its exact reviewed commit
`92a3a5fc` with 12/12 checks, 22 Dec 09:40). That tree contains #140 at its reviewed head `194ca9f6`. The
function's files are compared with QA before and after the deployment (byte-identical, as for v27).
No migration and no secret change are needed for #140.

## Gates (all before the deployment)

1. #147 merged into QA (done 22 Dec, `54806ce3`); 12/12 on that exact commit incl. GitGuardian.
2. Fresh verified backup (G2) by the owner on his laptop, as on 22 Dec. **Mandatory.**
3. G3 exposed schemas unchanged; G4 probe 96/96 with one synthetic account.
4. G5: live `stuora-assistant` v27 matches its saved package; the other functions unchanged.
5. Rollback package: v27 files saved under `.local/rollback-assistant-v27/` (outside Git) and their
   hashes recorded. Rollback = redeploy those files; check by reading back.

## Synthetic data (only with approval)

- One searcher and one seller, `qa-member-c-<run>` (searcher) and `qa-member-a-<run>` (seller) on
  `qa.gismate.invalid`, created by `scripts/qa-accounts.mjs` for **this run only** (bcrypt hashes in
  SQL; passwords only in `.local/`, mode 0600). Neither is an administrator or verified student.
  Because the searcher is created for this run, its daily assistant quota starts at 0. The
  manifest records `created_for_run`; the harness refuses any other account.
- 16 marketplace listings from `scripts/acceptance/assistant-recall-cases.json`, posted by the
  seller through the normal `save_student_listing` RPC (row security applies), titles suffixed with
  the run id. Distractors: Lesebrille, Lampenschirm, "Billy-Stil", dearer bikes (German and English),
  a Berlin sofa for a Potsdam query, PS4 next to PS5. The migrations have no per-account limit on
  creating marketplace listings (only photo limits); this is re-checked read-only on staging before
  seeding, and seeding stops on any refusal rather than working around it.
- G4 probe account (one more synthetic account) is part of this approval, created and deleted the
  same way.
- Cleanup: all accounts deleted through `delete-account`; sign-in refused; residue check over all
  columns 0; listings gone.

## Run

`scripts/acceptance/assistant-recall.mjs`, after the deployment and the synthetic test are
approved. It is **not** read-only in effect: signing in creates an auth session, and every call
consumes the searcher's quota and the shared provider budget.

- **Host fixed** to `uptjcspizukpjcoayhtn.supabase.co` (no URL argument; URL variables refused;
  production and other projects refused by `preflight.mjs`). Staging publishable key only.
- **Validated before the first request** (any failure = zero requests, proven by tests): run id,
  integer `--repeats` 1-3 and `--pause-ms` 15000-120000, manifest identity and run, fixture ids
  (exactly the 16 keys, distinct UUIDs). After sign-in, the token's `sub` and `email` must equal the
  manifest, or it stops before the first assistant call.
- **Quota.** Live `public.consume_ai_request`: 5/minute and 40/day per student, 5,000/day
  platform-wide. Plan: 10 cases × 3 repeats = **30 requests, 15 s apart** = 4/minute (one under the
  limit), 30/day (10 under the limit), about 8 minutes. The harness refuses any plan above 30 requests,
  at 5/minute or more, or with less than 10 requests of daily headroom.
- **Stops on the first throttled answer** (no verdict) instead of repeatedly hitting the limit.
- 20 s timeout per request. Output: one JSON line per attempt, summary, verdict. No password, key or
  token is printed (tested).

Provider failure is not forced: forcing it needs a secret or budget change, which needs separate
approval. Natural provider failures appear as `rules` answers and are reported as such.

## Acceptance criteria (fixed before the run)

Outcomes per attempt: **success**, **miss**, **imprecise** (success, but a forbidden distractor was
shown), **integrity_failure** (any result id that is malformed, not a UUID, or not one of the 16
fixtures, checked by own-entry lookup so names such as `__proto__` never match), **throttled**,
**error** (non-200 or missing results). Forbidden distractors are recorded even on a miss.

Evaluated in this order:

- **R-16 FAIL:** any integrity failure, whatever else happened in the run.
- **INVALID, no verdict:** anything other than exactly 3 attempts for each of the 10 declared cases
  (30 in all, no undeclared case), or any throttled or errored attempt. `--repeats 1` or `2` is
  allowed for exploration only and is always INVALID. A new run then needs a new approval.
- **R-16 FAIL:** any gating case with a non-success attempt or a forbidden distractor shown.
- **R-16 PASS (LIVE, for the exact deployed commit only):** otherwise, i.e. all 8 gating cases succeed
  on all 3 attempts.

Malformed manifest or fixture-id files are refused without showing their contents.
- Gating: `de-descriptive` (the original failure), `de-compound`, `de-exact`, `de-price`,
  `en-price` (English fixtures), `de-city`, `de-browse`, `de-none`.
- Reported only, never deciding: `en-descriptive` (cross-language: German titles for an English
  query) and `en-code` (known limit: item codes such as PS5 lose their digits).

Known limits recorded, not counted as defects of #140: only the 40 newest fragment matches are
ranked; item codes lose their digits; generic words like "nearby" stay terms. A PASS does not mean
complete recall.

## Approval requested

1. Deploy `stuora-assistant` from QA (`54806ce3` or later, containing #140 `194ca9f6`) to
   **stuora-staging only**, after the five gates; v27 kept as rollback.
2. Create three synthetic accounts (searcher, seller, G4 probe) and 16 synthetic listings, and
   delete them afterwards with residue 0.
3. Run 30 assistant calls as the synthetic searcher, 15 s apart, as above.
