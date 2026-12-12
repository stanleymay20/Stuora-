-- GISMATE rebrand, server side: user-visible error messages and moderation
-- notices. DRAFT FOR STAGING REVIEW. Requires 20261209110000 (listings.audience).
-- Each function is its live definition (pg_get_functiondef) with "Stuora"
-- replaced; the approval notice now names the audience that can see the post.
-- create or replace keeps every grant. Historical notices are records and stay as sent.
begin;

CREATE OR REPLACE FUNCTION private.guard_activity_review()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := (select auth.uid());
  trusted boolean := current_user = pg_catalog.pg_get_userbyid(
    (select relowner from pg_catalog.pg_class where oid = tg_relid));
begin
  if tg_op = 'INSERT' then
    new.review_status := case when new.kind in ('job', 'trip', 'event') then 'pending' else 'not_required' end;
    new.reviewed_at := null;
    return new;
  end if;

  if actor is not null and not trusted
     and (new.review_status, new.reviewed_at) is distinct from (old.review_status, old.reviewed_at) then
    raise exception 'Only GISMATE moderators can review activities' using errcode = '42501';
  end if;

  -- The author changed what was reviewed: review it again.
  if old.review_status in ('approved', 'rejected') and actor is not null and actor = old.owner_id
     and (new.title, new.description, new.city, new.price_cents)
         is distinct from (old.title, old.description, old.city, old.price_cents) then
    new.review_status := 'pending';
    new.reviewed_at := null;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION private.reject_suspended_actor()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if (select auth.uid()) is not null and private.is_suspended((select auth.uid())) then
    raise exception 'Your GISMATE account is suspended' using errcode = '42501';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.reject_suspended_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from private.suspended_identities s where s.email_sha256 = private.email_fingerprint(new.id)) then
    raise exception 'This email address is suspended from GISMATE' using errcode = '42501';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.require_published_activity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_listing uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
begin
  if v_listing is not null and exists (
    select 1 from public.listings l
    where l.id = v_listing and l.kind in ('job', 'trip', 'event') and l.review_status <> 'approved'
  ) then
    raise exception 'This activity is awaiting GISMATE review' using errcode = '42501';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.lift_suspension(p_user uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid := (select auth.uid()); v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not private.is_moderator(actor) then
    raise exception 'Moderator access required' using errcode = '42501';
  end if;
  if p_user is null or char_length(v_reason) not between 10 and 1000 then
    raise exception 'A reason of 10 to 1000 characters is required' using errcode = '22023';
  end if;
  delete from public.account_suspensions where user_id = p_user;
  if not found then raise exception 'Account is not suspended' using errcode = '22023'; end if;
  delete from private.suspended_identities where email_sha256 = private.email_fingerprint(p_user);
  insert into public.moderation_notices (user_id, kind, message)
  values (p_user, 'suspension_lifted', left('Your GISMATE account suspension was lifted. ' || v_reason, 1500));
end;
$function$;

CREATE OR REPLACE FUNCTION public.moderate_report(p_report uuid, p_action text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := (select auth.uid());
  r public.reports;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not private.is_moderator(actor) then
    raise exception 'Moderator access required' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('dismiss', 'remove_content', 'suspend_user')
     or char_length(v_reason) not between 10 and 1000 then
    raise exception 'A decision and a reason of 10 to 1000 characters are required' using errcode = '22023';
  end if;
  select * into r from public.reports where id = p_report for update;
  if not found or r.status <> 'open' then
    raise exception 'Report is missing or already decided' using errcode = '22023';
  end if;
  if r.reported_user_id = actor or r.reporter_id = actor then
    raise exception 'Moderators cannot decide reports they are party to' using errcode = '42501';
  end if;

  if p_action = 'remove_content' then
    if r.listing_id is not null then
      update public.listings set status = 'closed'::public.listing_status
       where id = r.listing_id and status <> 'closed'::public.listing_status;
    elsif r.group_message_id is not null then
      delete from public.student_group_messages where id = r.group_message_id;
    elsif r.message_id is not null then
      delete from public.messages where id = r.message_id;
    else
      raise exception 'A user report has no content to remove; suspend or dismiss instead' using errcode = '22023';
    end if;
  elsif p_action = 'suspend_user' then
    if r.reported_user_id is null then
      raise exception 'The reported account no longer exists' using errcode = '22023';
    end if;
    insert into public.account_suspensions (user_id, reason, suspended_by)
      values (r.reported_user_id, v_reason, actor)
      on conflict (user_id) do nothing;
    update public.listings set status = 'closed'::public.listing_status
     where owner_id = r.reported_user_id and status <> 'closed'::public.listing_status;
    update public.profiles set is_discoverable = false where id = r.reported_user_id;
  end if;

  update public.reports
     set status = case when p_action = 'dismiss' then 'dismissed' else 'actioned' end,
         decided_by = actor, decided_at = now(), decision = p_action, decision_reason = v_reason
   where id = p_report;

  -- Statement of reasons to the affected student (DSA Art. 17 style).
  if p_action <> 'dismiss' and r.reported_user_id is not null then
    insert into public.moderation_notices (user_id, report_id, kind, message)
    values (r.reported_user_id, r.id,
            case when p_action = 'suspend_user' then 'account_suspended' else 'content_action' end,
            left(case when p_action = 'suspend_user'
                      then 'Your GISMATE account has been suspended. Reason: '
                      else 'GISMATE moderators removed content you posted. Reason: ' end
                 || v_reason || ' You can contact GISMATE through the Imprint page to dispute this decision.', 1500));
  end if;
  -- Outcome to the reporter, without disclosing sanctions in detail.
  if r.reporter_id is not null then
    insert into public.moderation_notices (user_id, report_id, kind, message)
    values (r.reporter_id, r.id, 'report_outcome',
            case when p_action = 'dismiss'
                 then 'Thank you for your report. Moderators reviewed it and found no violation of the GISMATE rules.'
                 else 'Thank you for your report. Moderators reviewed it and took action.' end);
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.review_student_activity(p_listing uuid, p_decision text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := (select auth.uid());
  v_reason text := btrim(coalesce(p_reason, ''));
  l public.listings;
begin
  if not private.is_moderator(actor) then
    raise exception 'Moderator access required' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approve', 'reject')
     or char_length(v_reason) not between 10 and 1000 then
    raise exception 'A decision and a reason of 10 to 1000 characters are required' using errcode = '22023';
  end if;
  select * into l from public.listings where id = p_listing for update;
  if not found or l.kind not in ('job', 'trip', 'event') or l.review_status <> 'pending'
     or l.status = 'closed'::public.listing_status then
    raise exception 'Activity is missing or not awaiting review' using errcode = '22023';
  end if;
  if l.owner_id = actor then
    raise exception 'Moderators cannot review their own activities' using errcode = '42501';
  end if;
  update public.listings
     set review_status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
         reviewed_at = now()
   where id = l.id;
  insert into private.activity_reviews (listing_id, decision, reason, reviewed_by)
  values (l.id, case when p_decision = 'approve' then 'approved' else 'rejected' end, v_reason, actor);
  insert into public.moderation_notices (user_id, kind, message)
  values (l.owner_id, 'activity_review', left(case when p_decision = 'approve'
    then 'Your GISMATE ' || l.kind || ' "' || l.title || '" was approved and is now visible to ' || case when l.audience = 'verified_students' then 'verified students.' else 'GISMATE members.' end
    else 'Your GISMATE ' || l.kind || ' "' || l.title || '" was not approved. Reason: ' || v_reason
         || case when l.kind = 'job'
              then ' Jobs cannot be edited after submission: close it and post a corrected job to have it reviewed again.'
              else ' You can edit it and it will be reviewed again.' end
    end, 1500));
end $function$;

commit;
