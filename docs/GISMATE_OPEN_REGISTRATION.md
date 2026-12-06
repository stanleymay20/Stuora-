# GISMATE rebrand and open registration — draft release gates

Product direction reported by the owner on 2026-12-06: rebrand Stuora to GISMATE and allow registration with personal or institutional email. This does not establish university endorsement, trademark clearance, domain ownership, or a production launch decision.

## Draft changes
Display-name metadata, account copy, email format validation and a mocked personal-email signup test. Existing Expo project, bundle/package IDs, deep-link scheme, assets, data and deployment identifiers deliberately retained. This is not a complete rebrand or an enabled public launch.

## Access model (proposal)
- Anonymous: public information only.
- Confirmed general member: personal profile, general community features as separately approved.
- Verified student: additional eligible student and institution-specific services.
- Moderator/admin: separately granted least-privilege authorization.
- Preserve current age threshold, consent, confirmation, rate limits, privacy defaults, block/report, data deletion and participant-only messaging.
- No email-domain inference of membership outside a vetted institutional domain; no self-assigned verification.

## Required before release
1. Inspect every SQL migration and RLS/storage policy, signup hook, RPC and edge function. Separate confirmed member access from campus/student entitlements; do not broaden the GISMA predicate wholesale.
2. Remove domain-only signup hook, if active, in staging; confirm public SMTP and callback settings. Keep production untouched.
3. Migrate profile/identity rules without deleting or duplicating existing users. Design optional institution verification and affiliation privacy.
4. Update remaining visible branding, legal notices, app artwork, metadata, emails and public URLs; keep stable application IDs pending distribution review. Verify GISMATE and confusingly similar names through DPMA/EUIPO; confirm gismate.de registration and permission to use any university marks. No domain purchases or paid services without owner approval.
5. Tests: personal email signup, confirmation, login, reset, resend; institutional email regression; unconfirmed/anonymous denial; member-to-member cross-account isolation; moderator privileges; student-only offers denial to general members; block/report and private profile protection; existing accounts and native links. Audit provider terms for broader audience.
6. Run TypeScript, unit/database tests, full desktop and mobile web regression, native exports and real physical device acceptance. Verify actual mail delivery, not merely mocked signup.
7. Deploy staging only after checks; require explicit release decision before production, with rollback evidence. Existing production pause and free-slot constraints remain unresolved.

## Status
No database policy or production configuration changes made in this draft. General member feature access is not yet enabled; the frontend alone is insufficient. New tests are unexecuted at initial commit.
