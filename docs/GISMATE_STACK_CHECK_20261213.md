# GISMATE stack compatibility check — 13 Dec 2026

**Branch:** `review/claude-integration-check-20261213` (local merge for checking only; **not for merge**, no PR).
**Purpose:** confirm that the two review stacks work together before the owner chooses a merge order.
Evidence class: M (mocked backend, local). Nothing was deployed, migrated or merged.

## What was combined

| Stack | PRs (base → tip) | Tip checked |
|---|---|---|
| 1, UI/i18n | #64 → #69 → #71 → #73 → #75 → #77, plus #76 on #71 | #77 `e0256ac`, #76 `e010e8e` |
| 2, AI/parser | #66 → #70 → #72 → #74 | #74 `12e0f59` |

#77 then received two test/label commits (`ab959b4`, `e07c582`). They only change test expectations and five German search-field names, so the results below still hold for the code paths they don't touch.

## Conflicts and how they were resolved

1. **`package.json` `test:database`**: took the union of both lists. #70's `tests/ai-provider-budget.test.mjs` joins the qa-residue list.
2. **`tests/concurrency/cluster.sh`**: kept the `SKIP_MIGRATION` line from stack 2.
3. **`src/ai/StuoraBotOverlay.tsx`**: kept #66's city→destination logic. Its English fragments became catalogue keys `bot.areaFromTo` (" from {city} to {destination}" / " von {city} nach {destination}") and `bot.areaTo`, so trip answers follow the app language.

## Results on the combined branch

| Check | Result |
|---|---|
| TypeScript (`tsc --noEmit`) | pass |
| i18n catalogue | 4/4 |
| Database/unit (`test:database`) | 103/103 |
| Typed prices | 4/4 |
| Deno (all Edge function tests) | 118/118 |
| Secret scan | clean |
| Full Playwright web suite, desktop + mobile | **453 passed, 49 skipped, 0 failed** (10.3 min) |
| New `tests/web/stack-check.spec.ts` | 2/2: the German suggestions "Wohnungen in Berlin" and "Reise von Berlin nach Prag" produce German answers |

The 49 skipped tests are environment-gated (for example the external-feed specs, which need `EXPO_PUBLIC_STUORA_EXTERNAL_FEEDS=enabled`; CI runs them).

## Merge-order dependency (owner decision)

- German assistant suggestions in stack 1 (#77) need stack 2's German parser (#66). With stack 1 alone, those suggestions fall back to general guidance. Merge stack 2 first, or both together, to avoid that.
- When the second stack lands, resolve the three conflicts above the same way.
- #76's server change (`delete-account`) needs an Edge deployment, which is owner-gated. Its client is compatible with the currently deployed server: legacy texts map to the "uncertain" state.
