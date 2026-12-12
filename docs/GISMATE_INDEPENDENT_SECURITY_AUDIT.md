# GISMATE independent security audit: PR #60 + PR #61

Audited by Claude on 12 Dec 2026, against `ddb646f` (the head of PR #61).
This audit is separate from ChatGPT/Codex's own evidence. It covers the source code, and runs only local isolated tests (PGlite, Node, tsc). It ran nothing against live systems.

## Scope and ancestry

- PR #60 is `4fa3ad5`, and PR #61 is `ddb646f`. `4fa3ad5` is an ancestor of `ddb646f`, so PR #61 already contains all of PR #60.
- Recommendation: close PR #60 without merging and review/merge only PR #61 (with this branch on top). Merging both independently would apply the same commit twice through two review paths.
- Staging (`uptjcspizukpjcoayhtn`) has **not** applied `20261212120000_employer_review` or `20261212121000_ticketmaster_budget`. The latest applied migration is `20261212061710 cover_foreign_keys`.

## Findings

| ID | Severity | Component | Status |
|---|---|---|---|
| E-01 | Medium | `request_employer_review` domain check | Fixed on this branch (not applied) |
| E-02 | Medium | Employer revocation | Fixed on this branch (not applied) |
| S-01 | Low | SMTP reply buffer | Open, accepted risk |
| — | — | SMTP envelope / AUTH capability / native callback | Reviewed, no defect |

### E-01: consumer and institution domains accepted as employer domains

- **Root cause:** the request checks only that the domain matches the applicant's confirmed address. Gmail, web.de, GMX and `gisma-student.com` addresses all pass.
- **Impact:** a student or a private mailbox can ask to represent any company name, for example "Google" with `gmail.com`. The only safeguard is the reviewer reading `work_email` correctly, and the server never enforces the "work email" requirement.
- **Fix:** migration `20261212130000_employer_review_hardening.sql` adds a `BEFORE INSERT OR UPDATE OF domain` trigger on `private.employer_requests`. It rejects with `22023`:
  - consumer mailbox providers;
  - `gisma-student.com`;
  - every domain registered in `public.institution_email_domains`, including subdomains where `include_subdomains` is set;
  - bare public suffixes.
- **Regression test:** `Audit E-01 …` in `tests/database-gismate.test.mjs`. It fails without the migration and passes with it.
- **Remaining risk:** an attacker who owns a real look-alike domain still relies on human review. That review is the intended control.

### E-02: revoked employers' vacancies stay published

- **Root cause:** revocation (by `decide_employer`, or by the email-change trigger) changes only `employer_requests.state`. Approved listings remain `active` and `approved` under the company name. Only the badge disappears.
- **Impact:** an employer whose grant was withdrawn for cause keeps live vacancies, and students keep applying to them.
- **Fix:** an `AFTER UPDATE OF state` trigger returns every approved listing linked to that grant to `review_status = 'pending'`. That hides the listing from other members and puts it back into moderation. The existing publication check then refuses re-approval while the grant is not current.
- **Why this approach:** nothing is deleted or closed, applications are preserved, and a moderator can still reject.
- **Regression tests:** `Audit E-02 …` (administrator revocation, and email change). Both fail without the migration and pass with it.
- **Rollback:** `supabase/rollback/20261212130000_employer_review_hardening.down.sql`. It is non-destructive: it drops the two triggers, and withdrawn listings stay pending.

### S-01 (low): SMTP reply buffer grows until a terminal line arrives

- `smtpSend` checks the 16 KiB cap only when a final reply line is parsed. A relay that streams continuation lines indefinitely could grow memory until the function timeout.
- The relay is owner-configured, and TLS on port 465 only, so the risk is accepted.
- Suggested hardening: check `pending.length` after every read.

### Reviewed without defect

SMTP:
- the sender is validated in both `smtpConfig` and `encodeMessage`;
- control characters are rejected in recipient, subject, username and password;
- `MAIL FROM` uses the validated address;
- `AUTH PLAIN` must be advertised before credentials are sent;
- replies must be complete, single-code and unpipelined;
- writes of zero bytes fail.

Also reviewed:
- The native callback regex is anchored before URL normalisation.
- Ticketmaster responses fail closed on malformed or truncated responses.
- Employer RPCs fail closed outside the window, and self-approval is blocked.
- Stale request IDs cannot be reused, and the export omits reviewer identity.

## Test results (local, isolated)

| Suite | Result |
|---|---|
| Node suites incl. PGlite DB (`node --test tests/*.test.mjs`) | 213/213 pass (210 before, plus 3 new) |
| Removing the new migration | All 3 new tests fail |
| Full rollback chain test | Passes, with the new rollback included |
| `tsc --noEmit` | Passes |

## Access-control evidence (GitHub, read via API, 12 Dec 2026)

| Check | Result |
|---|---|
| `berkehanyercizen` permission on stanleymay20/Stuora- | **read**. They cannot push, merge, deploy or change settings. |
| Rulesets | Two: "Owner merge control for main and releases" and "Only the owner can create release and production branches" (created 12 Dec). |
| Deployments | Only `vercel[bot]` Preview deployments are visible (last 30). |

These could not be read through this session's proxy:
- collaborator list, invitations, webhooks, deploy keys;
- environments, Actions secrets and permissions;
- branch protection details, app installations.

Stanley must check them at github.com/stanleymay20/Stuora-/settings (Collaborators, Webhooks, Deploy keys, Environments, Secrets, GitHub Apps).

Supabase, Vercel, Cloudflare, Expo, Apple and Google Play need owner sign-in and were not inspected in this pass.
