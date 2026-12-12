# Stuora pilot moderation operations — proposed operating procedure
Date: 2 December 2026. Scope: controlled GISMA pilot. Not a GA approval.
The moderator appointment, backup coverage, support contact and legal review are outstanding. The service must not launch with an unstaffed queue.

## Assignment and preflight
- Operator names a primary and backup moderator, obtains their acceptance, verifies their identities and confirmed eligible accounts, and records coverage and a private escalation contact. No developer or service-role key is shared.
- Administrator grants only the application moderator role using the approved environment-specific procedure; record the grant, reviewer, timestamp, and revocation path privately. Do not assign arbitrary test accounts. Revoke when duties end.
- On staging, verify `am_i_moderator()` is true for the designated moderator and false for ordinary students; ordinary students must be denied queue access, decisions, and suspension lifts. Test self-review refusal and independent backup coverage. Never use live reports as test fixtures.
- Confirm support/imprint contact works and the operator has approved community rules, privacy/retention, appeal handling and incident escalation before the pilot.

## Queue operation
Proposed pilot targets, subject to operator acceptance: check the queue at least twice daily; urgent safety or credible fraud reports triaged immediately when detected, ordinary reports within one business day. No claim of 24/7 coverage. In immediate physical danger direct users to emergency services, not the queue. Pause new admissions or affected publishing if coverage is unavailable.

1. Open Profile → moderation queue. Review open reports oldest first, taking urgency into account. Use only necessary report evidence. Do not copy private content into GitHub, personal messaging, or public logs.
2. Check community rules, reported content, prior reports and conflicts of interest. If you are a party, hand off to the backup; never circumvent the server refusal.
3. Choose `dismiss`, `remove_content` or `suspend_user` according to the verified facts and approved rules. Provide a factual, proportionate reason (10–1000 characters); avoid exposing the reporter or unnecessary personal data. User-only reports cannot use remove_content.
4. Verify the decision, listing closure/content removal or suspension where applicable, the statement-of-reasons notice to the affected student and the outcome notice to the reporter. A failed operation is not a completed decision. Avoid repeated submissions; reload and verify first.
5. For pending Jobs, Trips and Events, independently verify authenticity, safety and permitted content before `approve` or `reject`. Do not review your own activity. Jobs rejected by moderation must be closed and reposted, not edited. Never approve unlicensed external feeds or fictitious offers.
6. For disputes, acknowledge through the approved contact; have a non-involved moderator review the evidence. Use `lift_suspension` only after a justified decision, with the required reason. Check that the affected account receives the notice. Do not imply removed content is restored automatically.
7. For suspected privacy/security incidents, stop the affected workflow, preserve minimum necessary evidence under access control, escalate to the operator for incident assessment, and follow approved notification/retention procedures. Do not promise legal compliance without review.

## Evidence required before activation
- Named primary and backup, recorded acceptance and approved coverage schedule.
- Staging synthetic report lifecycle: ordinary-user denial; report by A, independent moderator decision; self-decision rejection; repeat-action rejection; notices and suspension/lift verified; all tagged fixtures cleaned up.
- Separate approval and rejection of synthetic pending activities, including self-review denial.
- Approved escalation contact, appeals procedure, privacy and retention policy, and training acknowledgement.
- Signed operator decision after testing. No role grants or production changes are performed by this document.

The existing staging RPCs support these operations: `moderation_queue`, `moderate_report`, `review_student_activity`, `lift_suspension`, and `am_i_moderator`. Their presence is not evidence that a moderator has been appointed or that live operational acceptance has passed.
