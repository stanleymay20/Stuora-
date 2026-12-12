-- Rollback for 20261209160000_audience_at_creation.sql (staging only).
-- Run before the 20261209150000 ... 20261209100000 rollbacks. Content already
-- created keeps its audience; only the creation shortcuts are removed.
begin;
drop function if exists public.save_student_listing_for_audience(public.content_audience, public.listing_kind, text, text, text, integer, text, boolean, boolean, public.marketplace_condition);
drop function if exists public.publish_student_activity_for_audience(public.content_audience, public.listing_kind, text, text, text, jsonb);
drop function if exists public.create_student_group_for_audience(public.content_audience, text, text, text, text);
commit;
