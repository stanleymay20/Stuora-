# Approval request: staging Edge Function origin correction

**Superseded.** Revision 1 (deploy from commit `c72a545`) was withheld after Codex's independent review on 2026-12-13. It would have introduced:

- `take_ticketmaster_slot`, which is absent from staging;
- the unreviewed institution-email SMTP hardening;
- different media limits in `group-file-intake`.

Revision 1 would also have broken `group-file-download`, which is deployed with a flat layout, and it widened the file functions to the main staging site.

The current request is **revision 2: `deploy/edge-origin-20261213/README.md`**. Revision 2 is built from the live deployed sources, changes only origin lines, includes rollback packages, and is checked by CI job `edge-origin-package`.
