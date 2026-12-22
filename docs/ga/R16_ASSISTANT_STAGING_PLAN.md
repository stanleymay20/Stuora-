# R-16: assistant deployment and live recall run on stuora-staging

**Status: prepared, not executed.** Nothing here is approved until the owner approves the three
items in "Approval requested". Production is out of scope.

## What is deployed

`supabase/functions/stuora-assistant` from QA **after** combined candidate #147 is merged at its
exact commit with 12/12 checks. That tree contains #140 at its reviewed head `194ca9f6`. The
function's files are compared with QA before and after the deployment (byte-identical, as for v27).
No migration and no secret change are needed for #140.

## Gates (all before the deployment)

1. #147 merged into QA; 12/12 on that exact commit; GitGuardian green.
2. Fresh verified backup (G2) by the owner on his laptop, as on 22 Dec. **Mandatory.**
3. G3 exposed schemas unchanged; G4 probe 96/96 with one synthetic account.
4. G5: live `stuora-assistant` v27 matches its saved package; the other functions unchanged.
5. Rollback package: v27 files saved under `.local/rollback-assistant-v27/` (outside Git) and their
   hashes recorded. Rollback = redeploy those files; check by reading back.

## Synthetic data (only with approval)

- One searcher and one seller account, `qa-member-c-<run>` and `qa-member-a-<run>` on
  `qa.gismate.invalid`, created by `scripts/qa-accounts.mjs` (bcrypt hashes in SQL, passwords only
  in `.local/`, mode 0600). Neither is an administrator or verified student.
- 14 marketplace listings from `scripts/acceptance/assistant-recall-cases.json`, posted by the
  seller through the normal `save_student_listing` RPC (row security applies), titles suffixed
  with the run id. They include distractors (Lesebrille, Lampenschirm, "Billy-Stil", a dearer bike,
  a Berlin sofa for a Potsdam query, PS4 next to PS5).
- Cleanup: both accounts deleted through `delete-account`; sign-in refused; residue check over all
  columns 0; listings gone.

## Run

`scripts/acceptance/assistant-recall.mjs` (read-only; staging publishable key only, refused
otherwise): 10 cases (German descriptive, compound, exact phrase, price, city, browse, nothing
matches; English descriptive, price, item code) × 5 repeats, 8 s apart (~50 calls, inside the
per-student limit and the shared provider budget; no extra cost on the current free provider tier).

Each attempt is recorded as **success**, **miss**, **imprecise** (a forbidden distractor shown),
**throttled** (429 `RATE_LIMIT`, never a success) or **error**, plus the answer `source` (`groq` or
`rules`) and any result id that is not a fixture (should be 0). Provider failure is not forced:
forcing it needs a secret or budget change, which needs separate approval. Natural provider
failures show as `rules` answers and are reported as such.

Known limits recorded, not counted as defects of #140: only the 40 newest fragment matches are
ranked; item codes such as "PS5" lose their digits (case `en-code`); generic words like "nearby"
stay terms.

## Pass criterion for R-16

Per case and language: successes / attempts with throttled attempts shown separately; no invented
or unknown ids; no forbidden distractor ranked in the results for exact-phrase, price and city
cases. Recall is reported, not rounded into a single score. The register records it as LIVE only
for the exact deployed commit.

## Approval requested

1. Deploy `stuora-assistant` from QA (after #147) to **stuora-staging only**, after the five gates.
2. Create the two synthetic accounts and 14 synthetic listings above, and delete them afterwards.
3. Run ~50 assistant calls as the synthetic searcher.
