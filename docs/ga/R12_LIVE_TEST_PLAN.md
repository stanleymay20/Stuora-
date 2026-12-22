# R-12 live test on stuora-staging: synthetic verified-student fixture

Status: **prepared, not run.** Needs the owner's explicit authorization for one named run.

## Why a fixture
R-12 (a verified-only group with history cannot be opened to all members) is already applied on
staging (`20261220040000_keep_verified_group_history`, 21 Dec) but has only CI/LOCAL evidence. A live
test needs a verified student, and verification needs a university mailbox. Using a real student or a
real university address is not allowed, so one QA member is made verified through a synthetic domain.

## What the fixture does and does not do
- Writes one institution `QA synthetic university <run> (test only)`, one domain `qa-verified-<run>.invalid`
  (policy `students`, reserved `.invalid` TLD, no mailbox can exist) and one affiliation for one QA member.
- The affiliation expires by itself after 1-4 hours (default 3); this does not remove the institution or domain. A mandatory cleanup step removes all three fixture rows by deterministic run-specific identity, even after expiry or account deletion.
- No code, rule, policy or function changes; no change to how verification works for anyone else.
- Refuses: moderator or employer roles, an account without this run's exact original QA email/identity and metadata, an account with staff rights, a suspended account or one with an employer request, an already verified account, and a fixture/name/domain collision. Creation and removal SQL also check stuora-staging's independently verified database system identifier before writing. There is no runtime override.
- Visible side effect during the window: the synthetic institution name can appear wherever signed-in
  members can read the institution list on staging.

Tooling: `scripts/qa-verified-fixture.mjs` (create / remove / residue), tests
`tests/qa-verified-fixture.test.mjs` (in `npm run test:database`).

## Procedure (after authorization)
1. Confirm the exact `stuora-staging` project reference `uptjcspizukpjcoayhtn` and database identity before any write, including the QA-account creation step. G1 secrets clean, G3/G4 probe 96/96 before. Use one fresh, owner-authorized run ID; never reuse it on a live project. Stop if target identity or baseline differs.
2. Create the run's six QA accounts (`scripts/qa-accounts.mjs create <run>`), apply as before.
3. `node scripts/qa-verified-fixture.mjs create <run> member_b 3` and apply the SQL once.
   Check: `my_student_verification` for member_b says verified; for member_a and member_c it does not.
4. Live R-12 checks (all through the public API with the QA accounts' own sessions):
   - member_b creates a verified-only group, posts one message. Opening it to all members is refused.
   - An empty verified-only group of member_b can be opened to members; narrowing back works.
   - member_a (not verified) cannot see the verified-only group, its messages, files or members.
   - Concurrency: two parallel "open to members" calls while a message is posted; at most the
     empty-group case succeeds, never a group with history.
5. Mandatory cleanup even after a timeout, interruption or test failure: close the test window; delete-account for all six accounts (preferred) or the fallback SQL; then
   `node scripts/qa-verified-fixture.mjs remove <run>` and apply; then the read-only residue checks
   (`qa-accounts.mjs residue <run>` = 0 references, `qa-verified-fixture.mjs residue <run>` = 0/0/0). If cleanup detects any conflicting identity or dependent challenge, abort without deleting unrelated data, investigate read-only, and obtain a scoped cleanup decision.
6. Probe 96/96 after. Record LIVE evidence in the register; shred the run manifest.

## Authorization text to give (example)
"I authorize a synthetic verified-student fixture on stuora-staging only, for QA run `<run>`,
account member_b, for at most 3 hours, created and removed with scripts/qa-verified-fixture.mjs,
to run the R-12 live checks. No production change."
