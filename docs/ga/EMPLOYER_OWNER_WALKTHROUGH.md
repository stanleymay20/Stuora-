# Employer approval, vacancy and revocation: owner walkthrough (staging)

For Stanley as the platform administrator. Companion to `EMPLOYER_ACCEPTANCE.md` (run sheet) and
`docs/GISMATE_PHASE3_ACCEPTANCE_RUN.md` (EMP-1 to EMP-12). **Not started.**

## State checked 21 Dec (read-only, stuora-staging)
- Employer window: **closed** (`private.employer_enabled()` = false). Requests 0, vacancies 0.
- One platform administrator, confirmed (your account).
- The QA web build (`qa-employer-e04.gismate-staging.pages.dev`) has the employer screens switched on.

## What needs your separate approval first
1. A new run of synthetic QA accounts (at most six; employer applicant, employer to approve,
   moderator, members), created as on 21 Dec.
2. Opening the employer window on stuora-staging for at most 4 hours (the table refuses more than 24).
   I prepare and run, after your yes:
   `insert into private.employer_window (starts_at, ends_at) values (now(), now() + interval '4 hours');`
   and to close early: `delete from private.employer_window;`

## Your part (about 30 minutes, in your own browser, signed in with your own account)
Before starting I send you the two synthetic company names and their test addresses.

1. **Approve.** Open the QA site → **You** → **Review employers**. For the first synthetic company press
   **I verified authority. Approve …**, then **Confirm: …**. Expect "Decision saved." and state *approved*.
   (In real use this button means you checked the company register and the person's authority through an
   independently sourced contact. For the synthetic company there is nothing real to check.)
2. **Reject.** For the second company press **Reject …**, then **Confirm**. Expect *rejected*.
3. **Wait** while I post a vacancy as the approved employer and the synthetic moderator approves it.
   Check: the vacancy shows "Posted by a verified employer" for a member; the rejected company cannot post.
4. **Revoke.** Back in **Review employers**, press **Revoke approval for …** → **Confirm**. Expect *revoked*.
   Check with me: the vacancy disappears for members at once; existing applications stay with the applicants.
5. **Own account.** If your account has an employer request, approving it must be refused (expected).

Stop at once and tell me if any screen shows a company or person that is not one of the synthetic ones.

## My part
Preflight, the employer and member actions, live checks EMP-1 to EMP-11 with evidence classes, closing the
window, deleting the synthetic accounts, zero-residue check, probe 96/96, and the register update.
EMP-12 waits for transactional email.
