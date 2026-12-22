# Employer acceptance on staging: one-page run sheet (19 December 2026)

Full steps and fixed test names: `docs/GISMATE_PHASE3_ACCEPTANCE_RUN.md` (EMP-1 to EMP-12). **Not started.** The employer platform stays off, and off in production until after web launch.

**Start only when all are true**
- [ ] Combined candidate reviewed and in QA; five migrations and functions on staging
- [ ] Backup verified; exposed-schema probe passed
- [ ] `node scripts/acceptance/preflight.mjs` ready from a machine with staging access
- [ ] Synthetic accounts created, at most six
- [ ] Owner free for about 90 minutes: only he may decide as administrator
- [ ] **Separate approval** to open the employer window, at most 4 hours

| Person | Role | Does |
|---|---|---|
| Owner | administrator | opens and closes the window, approves one employer, rejects one, revokes |
| Synthetic employer A | approved | submits a vacancy |
| Synthetic employer B | rejected | tries to submit anyway |
| Synthetic moderator | moderator | approves the vacancy, suspends A |
| Synthetic members | applicants | apply, message, watch what disappears |

| Must hold | Test |
|---|---|
| Closed window: nothing can be requested or posted | EMP-1, EMP-2 |
| B cannot post; A's vacancy is invisible until moderated | EMP-4 to EMP-6 |
| A sees only applications to its own vacancy, and only applicants' submitted data | EMP-7 |
| Closing the window removes vacancies at once and keeps applications | EMP-9 |
| Suspension and revocation take effect on the next request | EMP-10, EMP-11 |
| The owner cannot approve a request of his own account | add to EMP-4: expect refusal |

**Stop at once** if an account gains a role nobody gave it, a member sees another applicant, or a vacancy shows while the window is closed. Close the window first, then investigate.

**Needs email:** EMP-12 (losing approval after an email change) waits for transactional email.

**After:** close the window, remove the synthetic accounts, run the residue check, record commit, time and result per test.

**Before real employers:** legal answers on vacancies (questions 7 and 11 in the legal brief), a real check of company identity beyond the email domain, and someone to moderate daily.
