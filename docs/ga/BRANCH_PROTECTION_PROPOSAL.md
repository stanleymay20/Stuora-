# Branch protection proposal (2026-12-19)

**Proposal only. No setting was changed.**

## Today (read from the GitHub API)

| | `main`, `release*`, `production` | `qa/**` |
|---|---|---|
| Delete / force-push blocked | yes | **no** |
| Pull request required | yes, 1 approval, stale approvals dismissed | **no** |
| Code-owner review | required, but `CODEOWNERS` is not on `main` (#58), so it has no effect there | no |
| CI required | **no** | **no** |
| Owner bypass | yes, through pull requests; always for creation rules | n/a |

So a pull request with failing CI can be merged anywhere.

## The approval problem

Pull requests opened by Claude or ChatGPT appear under the owner's account, and GitHub does not let an author approve their own pull request. Requiring one approval therefore means the owner must use the bypass every time, which defeats the rule.

Choose one:
1. **Recommended:** agents open pull requests from a separate identity (a machine account or GitHub App with write access, no admin, no bypass). Then the owner's approval is real. €0.
2. Keep one account and require 0 approvals on QA, with the independent review recorded as a comment naming the exact commit. Weaker: GitHub cannot enforce it.

## Proposed rules

**A. `qa/**`**
- Block deletion of `qa/employer-e04`; block force-push on it.
- Require a pull request, resolved conversations and, with option 1, one approval; dismiss stale approvals.
- Required checks, branch up to date: `verify`, `rls-authorization`, `trusted-media-edge`, `quota-deletion-concurrency`, `ai-budget-concurrency`, `backup-restore-drill`, `backup-macos`, `dependency-audit`, `edge-origin-package`, and `GitGuardian Security Checks`. Match check names to their trusted integrations; do not allow an untrusted status with the same name to satisfy a security gate.
- Apply to `qa/employer-e04` only. Working branches such as `qa/gismate-integration-*` must stay editable.

**B. `main`, `release*`, `production`**
- Everything in A, plus the existing rules.
- Land #58 so code-owner review takes effect.
- Remove the owner's standing bypass, or keep it for emergencies and record each use.

**C. Signing**
- Do not require signed commits yet. The agents' commits are unsigned and would all be blocked. Merge commits made on GitHub are signed.

**Order:** A first, then one test pull request to confirm that a red check blocks merging, then B.
**Rollback:** set the ruleset to "Disabled"; nothing is lost.
**Note:** CI currently runs only for pull requests into listed branch patterns. `fix/**` is not listed, so a pull request stacked on a `fix/` branch gets no CI and would look merely unchecked.
