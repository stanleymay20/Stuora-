# CP1 corrective review and CP2 rebuild: evidence (2026-12-19)

Decision: **NO-GO for public launch.** This record covers QA integration only. No push, merge, deployment, database change or spend was made while producing it.

| Item | Commit |
|---|---|
| QA base (`qa/employer-e04`) | `9b2259bd24186789ea33f03746b66959d8b4e658` |
| PR #91 head reviewed | `5793a14e5da79cafac5a6b23f27c80ef57107e05` |
| PR #90 head merged | `c7d3258b44cac7fb569f5ff5509a3f7bb9b08fc0` |
| Fix on top of PR #91 | `6ea9f882d56f6968f6a2168349f88f0e9aacf442` |
| Rebuilt CP2 (tested tree, before this document) | `c94226ecacb0ddb0d041f7f91030f00f8410b905` |

## Findings

1. **Codex P1 on PR #91, "single backslash in the exporter quit command": not reproducible.** The file contains one backslash. The drill passes as written. Control: changing the line to two backslashes fails with `invalid command \\` and exit 3.
2. **Snapshot fix works.** The pre-#91 backup script fails the new concurrent-deletion drill on `profiles_id_fkey`; the PR #91 script passes (60 tables, 433 catalogue entries).
3. **New, fixed here: vague words became item searches.** PR #91 turned "buy something in Berlin", "marketplace deals in Berlin" and "etwas kaufen in Berlin" into title searches for "something", "deals" and "etwas", which hide real listings. "second-hand" had the same fault before PR #91. A bounded German/English word list now treats these as explained. The added test failed before the fix.
   - Remaining limit: the list is finite, so an unlisted vague word is still treated as an item.
4. **CP2 merges without conflicts.** PR #90 and PR #91 share no files; all five corrective files are identical to the fix branch. All seven `semver` lockfile entries match the QA base (6.3.2 and 7.8.6).

## Local run of the CI steps on the rebuilt CP2

Commands were taken from `.github/workflows/ci.yml`. This is local evidence, not GitHub CI.

| Job | Result |
|---|---|
| dependency-audit | Pass, 0 known findings |
| rls-authorization | Pass, 128 tests |
| trusted-media-edge | All 113 Deno tests pass. **5 of 6 type-checks did not run**: `jsr.io` unreachable |
| quota-deletion-concurrency | Pass |
| ai-budget-concurrency | Pass |
| backup-restore-drill | Pass |
| edge-origin-package | Guard 4/4 and behaviour 7/7 pass. **Type-check incomplete**: `jsr.io` unreachable |
| verify | All unit, database, typecheck and export steps pass. Browser: 419 passed, 49 skipped, 0 failed; flagged features 64 passed; photo upload 2 passed; iOS and Android bundles export. **Expo compatibility check did not run**: `api.expo.dev` unreachable |

- The 49 skips are feature-flagged specs (run in the two flagged steps) and specs limited to one device profile (run on the other).
- Browser differs from CI: Chromium 158 here, build 1194 (141) in CI. Node 22.23.5 here, 22.13.0 in CI. Deno 2.9.9.
- Browser tests use a mocked backend. Bundle exports are not signed apps.

## Not verified

- GitHub job results for run 50433012663, branch protection and signing rules.
- PR #90, PR #91 and the two new commits are unsigned.
- Staging, real accounts, email delivery, devices, load.

## Rollback

QA: revert the merge to `9b2259bd24186789ea33f03746b66959d8b4e658`. There are no migrations in either change.
