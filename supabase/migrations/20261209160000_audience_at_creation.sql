-- GISMATE: create content already limited to verified students.
-- DRAFT FOR STAGING REVIEW. Requires 20261209110000 (audience columns, guards).
--
-- New content defaults to all members. A verified student may limit a new
-- listing, job, trip, event or group to verified students. Doing that with a
-- second call after creation would leave the post briefly visible to every
-- member, so these wrappers create and narrow in ONE transaction: no other
-- session can see the row before it commits with its final audience.
-- They are SECURITY INVOKER: creation runs with the caller's rights (RLS and
-- write guards), and the narrowing goes through the existing owner-checked
-- set_listing_audience / set_student_group_audience, where
-- private.guard_content_audience refuses 'verified_students' from anyone who
-- is not a verified student.
-- On refusal the whole call rolls back and nothing is created.
begin;

create function public.save_student_listing_for_audience(
  p_audience public.content_audience, p_kind public.listing_kind, p_title text, p_description text, p_city text,
  p_price_cents integer, p_housing_type text, p_furnished boolean, p_bills_included boolean,
  p_condition public.marketplace_condition)
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  if p_audience is null then raise exception 'Choose who can see this' using errcode = '22023'; end if;
  v_id := public.save_student_listing(null, p_kind, p_title, p_description, p_city, p_price_cents,
                                      p_housing_type, p_furnished, p_bills_included, p_condition);
  if p_audience <> 'members' then
    perform public.set_listing_audience(v_id, p_audience);
  end if;
  return v_id;
end $$;

create function public.publish_student_activity_for_audience(
  p_audience public.content_audience, p_kind public.listing_kind, p_title text, p_city text,
  p_description text, p_details jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  if p_audience is null then raise exception 'Choose who can see this' using errcode = '22023'; end if;
  v_id := public.publish_student_activity(p_kind, p_title, p_city, p_description, p_details);
  if p_audience <> 'members' then
    perform public.set_listing_audience(v_id, p_audience);
  end if;
  return v_id;
end $$;

create function public.create_student_group_for_audience(
  p_audience public.content_audience, p_name text, p_description text, p_city text, p_topic text)
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  if p_audience is null then raise exception 'Choose who can see this' using errcode = '22023'; end if;
  v_id := public.create_student_group(p_name, p_description, p_city, p_topic);
  if p_audience <> 'members' then
    perform public.set_student_group_audience(v_id, p_audience);
  end if;
  return v_id;
end $$;

revoke all on function
  public.save_student_listing_for_audience(public.content_audience, public.listing_kind, text, text, text, integer, text, boolean, boolean, public.marketplace_condition),
  public.publish_student_activity_for_audience(public.content_audience, public.listing_kind, text, text, text, jsonb),
  public.create_student_group_for_audience(public.content_audience, text, text, text, text)
  from public, anon;
grant execute on function
  public.save_student_listing_for_audience(public.content_audience, public.listing_kind, text, text, text, integer, text, boolean, boolean, public.marketplace_condition),
  public.publish_student_activity_for_audience(public.content_audience, public.listing_kind, text, text, text, jsonb),
  public.create_student_group_for_audience(public.content_audience, text, text, text, text)
  to authenticated;

commit;
