-- Rollback for 20261209100000_institution_verification.sql (staging only).
-- Roll back 20261209110000_open_member_access.down.sql first.
-- Deletes institutions, domains, university requests, verified affiliations
-- and pending codes. Export public.student_affiliations and
-- public.institution_requests first if they hold real records.
begin;

drop function if exists public.admin_revoke_student_affiliation(uuid, text);
drop function if exists public.admin_review_institution_request(uuid, text, text, public.institution_domain_policy, boolean);
drop function if exists public.admin_upsert_institution_domain(text, text, text, text, public.institution_domain_policy, boolean, boolean);
drop function if exists public.admin_list_institution_requests();
drop function if exists public.request_institution(text, text, text, text);
drop function if exists public.my_student_verification();
drop function if exists public.remove_student_affiliation(uuid);
drop function if exists public.confirm_institution_email(text);
drop function if exists public.begin_institution_email_challenge(uuid, text, text, text);
drop function if exists private.sync_student_status(uuid);
drop function if exists private.current_user_is_verified_student();
drop function if exists private.is_verified_student(uuid);
drop function if exists private.match_institution_domain(text);
drop function if exists private.is_valid_email(text);
drop function if exists private.normalise_email(text);
drop function if exists private.is_platform_admin(uuid);

drop table if exists private.institution_email_challenges;
drop table if exists public.student_affiliations;
drop table if exists public.institution_requests;
drop table if exists private.platform_admins;
drop table if exists public.institution_email_domains;
drop table if exists public.institutions;

drop type if exists public.content_audience;
drop type if exists public.institution_domain_policy;

commit;
