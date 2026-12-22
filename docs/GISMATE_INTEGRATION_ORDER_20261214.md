# GISMATE: authoritative dependency graph and integration order (14 Dec 2026)

**This replaces every earlier ancestry count and merge sequence** (the 13 Dec handoffs and `GISMATE_STACK_CHECK_20261213.md`). Nothing here was merged. #81 is a **review candidate only** and must never be merged.

## Why the earlier counts disagreed

1. **Shallow clone.** The first graph (14 Dec morning) ran on a shallow clone, so #53 and #56 looked unrelated to `main`. After `git fetch --unshallow`, `main` (839f8ca) is an ancestor of `release/gismate-ga`, of #81, and of every PR below, and `main` has **0** commits that the release lacks.
2. **Truncated listing.** "#64 is 10 commits ahead of #67's base" was printed through `head`; the true number is **13**.
3. **Counting heads vs PRs.** "17 PR heads" (handoff) and "18 heads plus #63" (`GISMATE_REVIEW_CANDIDATE_20261214.md`) both counted #79 twice (2db2982 and its fix 317a32a). Computed by script on the full clone, #81 contains **44 open PRs**: 21 from #56 upward (#56, #60–#64, #66–#80) and the 23-PR history chain #32–#55 (`release/gismate-ga` grew from it). Open PRs **not** in #81: #29, #30, #31, #58, #59 (below). Hand counts in earlier documents are superseded by this figure.

Method (reproducible): for every open PR, `git merge-base --is-ancestor <base> <head>` (does the PR contain its base?), `… <head> <#81>` and `… <head> origin/main`, on a full clone.

## The graph (full history, 14 Dec 2026)

```
main 839f8ca
 └─ #56 release/gismate-ga beac250        (contains #32–#55 history)
     └─ #60 4fa3ad5 ─ #61 ddb646f ─ #62 9a6fbc0 ─ #63 qa/employer-e04 728a98b
          ├─ assistant/search: #66 a8bd1e4 ─ #70 1bd167c ─ #72 a732230 ─ #74 12e0f59
          └─ UI: #64 ce4a842 ─┬─ #80 c404138 (release readiness)
                              └─ #67 31671ba* ─ #68 62fe151 ─ #69 a2be4ab ─ #71 086d984 ─┬─ #73 6f0902a ─ #75 085f5fd ─ #77 e07c582 ─ #78 1206e4d ─ #79 e0fd7cd
                                                                                         └─ #76 e010e8e (delete-account codes)
```
\* #67 was branched from #64 at 9f69a43 and does **not** contain #64's last 13 commits; GitHub therefore shows a conflict. Every other PR contains its base.

**Not in the release path:**
- **#29–#31** (Android preview 0.1.1/0.1.2, Nov 1–17): their patches are not in #81, and 23–34% of their added lines exist there. Their behaviour was **re-implemented**. Native auth is now PKCE (stronger than #31's parser). #31's deep messaging tests have equivalents (draft clear on switch, delayed send, history paging, recovery), **except** "owner opens the requested listing conversation, not an older one", which has **no clear equivalent: verify before closing**. Recommendation: close as superseded, after owner review.
- **#58** (CODEOWNERS on `main`, 1 file): independent and still needed for GA governance. Land it on `main` **after** the release merge, together with branch protection (owner setting).
- **#59** (12 Dec release tracker doc): superseded by `GISMATE_GA_REGISTER_R4_20261214.md`. Close or update.

## Integration order (each step = merge the PR into its base on GitHub, oldest first; owner-approved only)

| Step | Merge | Into | Checkpoint commit on #81 | CI on that commit |
|---|---|---|---|---|
| 0 | #56 → #60 → #61 → #62 → #63 | (already a linear chain) | n/a; contained in every checkpoint | green on each PR |
| 1 | **Assistant/search:** #66, #70, #72, #74 | down the chain into `qa/employer-e04` | #74 head `12e0f59` | ✅ 8/8 (PR #74) |
| 2 | **#64** | `qa/employer-e04` | CP1 `fd1e991` (#74 + #64; conflict: `package.json` test lists → union) | ✅ 8/8 (draft #82) |
| 3 | **UI chain** #67 → #68 → #69 → #71 → #73 → #75 → #77 → #78 | each into its base; **#67 must first be updated with #64** (merge `review/claude-a11y-20261213` into #67's branch, no rebase) | CP2 `6a9c7f7` (conflict: `StuoraBotOverlay.tsx` → #66 logic + keys `bot.areaFromTo`/`bot.areaTo`) | ✅ 8/8 (draft #83) |
| 4 | **#76** | `review/gismate-delete-i18n-20261213` | CP3 `152efb2` | ✅ 8/8 |
| 5 | **#79** | #78's branch | CP4 `0f63af5` = #79 @ 2db2982: ❌ `verify` (4 ExternalFeed tests, a real test defect). Fixed in 317a32a. Final #79 `e0fd7cd` is on #81 @ `64f9b4e` | see register |
| 6 | **#80** | `review/claude-a11y-20261213` | CP5 `994e45d` (same defect, `verify` ❌), CP6 `221c37d` ✅ 8/8 | ✅ |
| 7 | `qa/employer-e04` → `release/gismate-ga` → `main`, then #58 | | #81 tip | pending owner GA decision |

Stop conditions (as instructed): any new security-check failure, any CI job lost, or a conflict not listed above → stop and report; do not resolve silently.

## Rollback per step

- **Before** each merge, record the base branch SHA. After merge, if CI on the base fails: `git revert -m 1 <merge commit>` on the base (a new commit; **no force push**), then re-run CI.
- Steps 1–6 are code and test only. No migration runs on merge: migrations reach staging or production only through a separately approved `apply_migration`.
- #76's server change is **not** deployed by merging. Its own rollback is `deploy/delete-codes-20261214/baseline` (live v16).
- Step 7 (`main`): revert the merge commit on `main`; Vercel/Pages redeploy from `main` automatically (free previews). Production Supabase is paused and untouched.

## Evidence of the doc-only commit

`6bc2c15` = `221c37d` + `docs/GISMATE_REVIEW_CANDIDATE_20261214.md` only (`git diff --stat`: 1 file, 40 insertions). CI on 6bc2c15: 8/8 success. #81 now continues at `64f9b4e` (adds #79 round 4).
