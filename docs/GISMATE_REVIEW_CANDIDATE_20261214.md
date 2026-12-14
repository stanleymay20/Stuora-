# Review candidate: combined PR stacks (14 Dec 2026)

**Branch:** `review/claude-review-candidate-20261213`, draft PR #81, **NOT FOR MERGE**. Tested code: **`221c37d`**. This file was added afterwards in a docs-only commit.
Replaces the old scratch branch `review/claude-integration-check-20261213` (`d62a95a`), which tested an older #77 (`e0256ac`) without #78. **Do not promote that branch.**
No PR was merged, rebased or re-based; every PR keeps its own base.

## Composition and ancestry

Merge order (each a `--no-ff` merge): #74 `12e0f59` (parser stack #66 `a8bd1e4` → #70 `1bd167c` → #72 `a732230` → #74) → #64 `ce4a842` → #78 `1206e4d` (UI chain #67 `31671ba` → #68 `62fe151` → #69 `a2be4ab` → #71 `086d984` → #73 `6f0902a` → #75 `085f5fd` → #77 `e07c582` → #78) → #76 `e010e8e` → #79 `2db2982` + fix `317a32a` → #80 `c404138`.

Verified with `git merge-base --is-ancestor`: all 18 heads above, plus #63 `728a98b`, are ancestors of `221c37d`.
Finding: #67 was branched before #64's last 10 commits (merge base `9f69a43`), which is why GitHub reports #67 conflicting with #64. The candidate merges the current #64 head first, so nothing in #64 is lost.

## Conflicts and resolutions

| File | Resolution |
|---|---|
| `package.json` `test:database` / `test:staging-evidence` | Union. Keeps #64's `qa-residue`, #70's `ai-provider-budget` and #80's `acceptance-preflight` |
| `src/ai/StuoraBotOverlay.tsx` | #66's city→destination logic, with its English fragments moved to catalogue keys `bot.areaFromTo` / `bot.areaTo` (DE and EN). Same resolution as the old scratch check; the file is unchanged in #77's later commits and in #78 |
| `.github/workflows/ci.yml` | Merged automatically. Checked: the candidate's 81 job and step entries are a superset of every tip (#64, #74, #78, #76, #79, #80), so none are dropped. Both concurrency jobs (`ai-budget-concurrency`, `quota-deletion-concurrency`) are present |

## Results

**GitHub CI on `221c37d`** ([run 49183035388](https://github.com/stanleymay20/Stuora-/actions/runs/49183035388)): all 10 checks succeeded. They are verify, rls-authorization, trusted-media-edge, ai-budget-concurrency, quota-deletion-concurrency, backup-restore-drill, edge-origin-package, dependency-audit, GitGuardian and the Cloudflare preview.

**Local replay** of every `run:` step of every CI job, from the workflow file in order with job and step env (`/tmp/tools/run_ci.py`):
- 65 steps on `994e45d`: 52 passed; 3 substituted (two `npm ci`, using the same lockfile's existing `node_modules`; the browser download, using system Chrome).
- **Environment limits** (sandbox network): 6 Deno type-check steps need `jsr.io`, and the Expo compatibility check needs `api.expo.dev`; both hosts are blocked here. The same steps passed in GitHub CI above.
- **Harness error** (mine): the first Playwright attempt served an empty folder because of the local config path. It was fixed and re-run with the exact CI commands and env.
- `test:web` (default build): **479 passed, 49 skipped, 0 failed** (desktop + mobile). Skips are build-gated specs (external feeds, employers, AI, city lookup, listing photos), which the next two steps run.
- Feature-enabled step (feeds, city lookup, employers, AI): first **60 passed, 4 failed** on `994e45d`. This was a **real defect**: #79 translated ExternalFeed, but two assertions in `external-feed.spec.ts` ran after the spec's switch to German and still expected English. Fixed in #79 `317a32a`. Exact CI command on `221c37d`: **64/64**.
- Photo-enabled step: 2/2.
- `221c37d` differs from `994e45d` only in `tests/web/external-feed.spec.ts` (`git diff --stat`), so the other 64 step results carry over unchanged.

Evidence class: **M** (mocked) and CI. Nothing in this candidate has been run against staging (S-DB / S-App) or on a device (D).

## Owner decisions this does not make

- Merge order. The recommendation is the parser stack first, then UI (#64 → … → #78 → #79), then #76 and #80. When each lands, resolve the conflicts as in the table above.
- Deploying #76's server (`deploy/delete-codes-20261214`, on #79): staging only, after approval.
