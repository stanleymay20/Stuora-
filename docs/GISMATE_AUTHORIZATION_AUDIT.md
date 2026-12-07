# GISMATE authorization audit — 2026-12-06

Read-only inspection of hosted stuora-staging (PostgreSQL 17). No production or staging schema mutations. PR #55 is based on PR #54.

## Observed database contract
- public.hook_require_gisma_signup(jsonb) rejects all domains except gisma-student.com. Function existence does not prove that the hosted Auth hook is enabled.
- private.has_gisma_student_email(uuid) checks the confirmed auth.users email; private.is_gisma_student_account additionally requires a student profile and non-rejected status.
- private.reject_non_student_actor() is a shared write guard for profiles, listings/details, conversations, conversation_members, messages, saves, reports, benefit redemptions, publisher requests, group tables and activity responses. Never change its predicate globally.
- private.require_community_student() is called by publish_student_activity, close_student_activity, student_activity_response and require_external_student.
- Eleven tables have explicit GISMA predicates in RLS: event_participants, job_applications, listings, messages, profiles, student_benefits, student_group_files, student_group_members, student_group_messages, student_groups, trip_participants. Several restrictive policies named a_student_only_read are ANDed with existing permissive ownership/participation policies; preserve that structure.
- account_kind enum: student, employer, partner. student_status: unverified, pending, verified, rejected. Profile default account_kind=student. Authenticated clients have no INSERT/UPDATE grants for account_kind or student_status.
- Profile visibility is consented and private by default. Existing consent was collected for a student audience, not all general members.
- Storage objects policies restrict access to owner paths; photo admission and group-file RPCs require separate review.

## Implementation order
A. Add member enum in a separate committed migration (Postgres enum values must be committed before use). A trusted server-side profile insert guard assigns member for personal emails; leave GISMA legacy records and privileged partner/employer roles unchanged. Profile creation and edits require verified email, and existing suspension safeguards remain. General profiles initially private; discovery expansion is a separate consent change.
B. Replace or disable the domain-only hook in staging, not production, after confirming hosted hook and SMTP configuration. Keep email confirmation, abuse limits and age/terms controls. Verify real email delivery and callback.
C. Introduce explicit listing audience (legacy student scope by default; newly published general listings by explicit author choice), then separate general catalogue and write guards per table/RPC. Do not silently expose existing listings to new audiences. Existing messages remain participant-only. Preserve moderation, rate limits, report/block and ownership.
D. Add optional institution verification with trusted server-controlled entitlements; no client-supplied roles or user_metadata claims. Keep student benefits and existing campus groups student-only unless explicitly redesigned.
E. Update frontend catalogue access to distinguish general member and verified student only after server enforcement exists. Update edge functions, tests, privacy notice and provider terms for new audience.
F. Run all old tests, then add personal signup, no verification spoof, consent scope, ownership and participant isolation, suspension, anonymous/unconfirmed denial, legacy data protection, native recovery and real-email acceptance.

## Blockers
CLI unavailable in current runtime; no migration generated or applied. Existing staged data must not be used for destructive experimentation. Existing production paused. Public mail delivery and hook activation still unverified. Keep PR draft until completion.
