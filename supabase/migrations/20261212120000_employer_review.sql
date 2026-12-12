begin;
-- Only the migration owner can open a bounded trial. Empty means off.
create table private.employer_window (
  singleton boolean primary key default true check(singleton),
  starts_at timestamptz not null default statement_timestamp(),
  ends_at timestamptz not null,
  check (isfinite(starts_at) and isfinite(ends_at) and ends_at > starts_at
    and ends_at - starts_at <= interval '24 hours')
);
alter table private.employer_window enable row level security;
revoke all on private.employer_window from public, anon, authenticated, service_role;
create function private.employer_enabled() returns boolean
language sql stable security invoker set search_path='' as $$
  select exists(select from private.employer_window
    where starts_at <= statement_timestamp() and statement_timestamp() < ends_at);
$$;
revoke all on function private.employer_enabled() from public, anon, authenticated, service_role;

-- One application per member. The confirmed work address is read from Auth
-- at review time, never copied to the directory or submitted by the client.
create table private.employer_requests (
  applicant uuid primary key references auth.users(id) on delete cascade,
  request_id uuid not null unique default gen_random_uuid(),
  company text not null,
  domain text not null,
  state text not null default 'pending' check (state in ('pending','approved','rejected','revoked')),
  submitted timestamptz not null default now(),
  decided timestamptz,
  reviewer uuid references auth.users(id) on delete set null,
  check (reviewer is distinct from applicant)
);
create index employer_reviewers on private.employer_requests(reviewer);
create table private.employer_jobs (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  request_id uuid not null references private.employer_requests(request_id) on delete cascade
);
create index employer_job_requests on private.employer_jobs(request_id);
alter table private.employer_requests enable row level security;
alter table private.employer_jobs enable row level security;
revoke all on private.employer_requests, private.employer_jobs from public, anon, authenticated;

-- An email change invalidates existing authorisation permanently, including
-- if the account later switches back to the original domain.
-- After a rollback this function and its trigger remain (only supabase_auth_admin
-- may drop a trigger on auth.users), so reinstalling replaces the function body
-- and creates the trigger only when it is absent.
create or replace function private.end_employer_access() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update private.employer_requests set state='revoked', decided=now(), reviewer=null
   where applicant=new.id and state in ('pending','approved');
  return new;
end $$;
revoke all on function private.end_employer_access() from public, anon, authenticated;
-- A retained trigger is accepted only if it is exactly this trigger. Compare its
-- catalogue properties, not pg_get_triggerdef text: Supabase declares
-- auth.users.email as varchar(255), so the WHEN clause deparses with ::text casts.
do $$
declare t record; expected_cols int2[];
begin
  select array_agg(attnum order by attnum) into expected_cols from pg_catalog.pg_attribute
   where attrelid = 'auth.users'::regclass and attname in ('email', 'email_confirmed_at') and not attisdropped;
  -- int2vector is zero-based; rebuild it as a normal array so the bounds match.
  select tr.oid, tr.tgfoid, tr.tgtype, tr.tgnargs, tr.tgenabled, array(select a from unnest(tr.tgattr) a order by a) as cols,
         regexp_replace(lower(substring(pg_catalog.pg_get_triggerdef(tr.oid) from ' WHEN (.*) EXECUTE ')),
                        '::(text|character varying)|[()[:space:]]', '', 'g') as qual
    into t from pg_catalog.pg_trigger tr
   where tr.tgrelid = 'auth.users'::regclass and tr.tgname = 'employer_address_changed' and not tr.tgisinternal;
  if not found then
    create trigger employer_address_changed after update of email, email_confirmed_at on auth.users
    for each row when (old.email is distinct from new.email or new.email_confirmed_at is null)
    execute function private.end_employer_access();
  elsif t.tgfoid <> 'private.end_employer_access()'::regprocedure
     or t.tgtype <> 17          -- ROW | UPDATE, AFTER
     or t.tgnargs <> 0
     or t.cols is distinct from expected_cols
     or t.qual is distinct from 'old.emailisdistinctfromnew.emailornew.email_confirmed_atisnull' then
    raise exception 'auth.users trigger employer_address_changed exists with an unexpected definition';
  elsif t.tgenabled <> 'O' then
    -- Disabled ('D') or replica/always ('R'/'A') would silently stop revocation.
    -- Re-enabling needs ownership of auth.users, so refuse and leave it to the owner.
    raise exception 'auth.users trigger employer_address_changed is not enabled (tgenabled=%); ask supabase_auth_admin to enable it', t.tgenabled;
  end if;
end $$;

create function public.request_employer_review(p_company text,p_domain text) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); d text:=lower(btrim(p_domain)); rid uuid;
begin
  if not private.employer_enabled() then raise insufficient_privilege; end if;
  perform 1 from auth.users where id=actor for update;
  if not private.is_member(actor) then raise insufficient_privilege; end if;
  if p_company is null or length(btrim(p_company)) not between 2 and 160 or p_company ~ '[[:cntrl:]]'
    or d is null or length(d)>253 or d !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z]{2,63}$'
    or not exists(select 1 from auth.users where id=actor and email ~ '^[^@[:space:]]+@[^@[:space:]]+$' and lower(split_part(email,'@',2))=d)
    then raise exception 'Check legal name and confirmed work domain' using errcode='22023'; end if;
  -- New request ID prevents a stale administrator decision applying to a replacement.
  delete from private.employer_requests where applicant=actor and state='rejected'
    and decided <= now()-interval '1 day';
  insert into private.employer_requests(applicant,company,domain) values(actor,btrim(p_company),d)
    on conflict(applicant) do nothing returning request_id into rid;
  if rid is null then raise insufficient_privilege; end if;
  return rid;
end $$;

create function public.employer_requests(p_review boolean default false)
returns table(request_id uuid,company text,domain text,state text,work_email text)
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if not private.employer_enabled() then raise insufficient_privilege; end if;
  if not private.is_member(actor) or (p_review and not private.is_platform_admin(actor))
    then raise insufficient_privilege; end if;
  return query select e.request_id,e.company,e.domain,e.state,
    case when p_review then u.email::text end
    from private.employer_requests e join auth.users u on u.id=e.applicant
    where case when p_review then e.applicant<>actor and e.state in ('pending','approved')
       else e.applicant=actor end order by e.state desc,e.submitted;
end $$;

create function public.decide_employer(p_request uuid,p_action text) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if not private.employer_enabled() then raise insufficient_privilege; end if;
  if not private.is_platform_admin(actor) or not private.is_member(actor)
    then raise insufficient_privilege; end if;
  update private.employer_requests e set state=p_action,reviewer=actor,decided=now()
    where e.request_id=p_request and e.applicant<>actor and
    ((e.state='pending' and (p_action='rejected' or (p_action='approved' and private.is_member(e.applicant))))
       or (e.state='approved' and p_action='revoked'));
  if not found then raise insufficient_privilege; end if;
end $$;

create function public.submit_employer_job(p_request uuid,p_audience public.content_audience,
  p_title text,p_city text,p_description text,p_pay text,p_mode text) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); company_name text; job uuid;
begin
  if not private.employer_enabled() then raise insufficient_privilege; end if;
  if not private.is_member(actor) then raise insufficient_privilege; end if;
  select e.company into company_name from private.employer_requests e
    where e.applicant=actor and e.request_id=p_request and e.state='approved' for update;
  if not found then raise insufficient_privilege; end if;
  job:=public.publish_student_activity_for_audience(p_audience,'job',p_title,p_city,p_description,
    jsonb_build_object('company_name',company_name,'compensation_text',p_pay,'workplace_mode',p_mode));
  insert into private.employer_jobs values(job,p_request);
  return job;
end $$;

-- A pending job can outlive both the trial and the employer grant.
-- Revalidate when the shared moderator workflow would make it visible.
create function private.check_employer_publication() returns trigger
language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
  select request_id into rid from private.employer_jobs where listing_id=new.id;
  if not found then return new; end if;
  perform 1 from private.employer_requests e
    join public.job_details d on d.listing_id=new.id and d.company_name=e.company
    where e.request_id=rid and e.applicant=new.owner_id and e.state='approved'
      and private.is_member(e.applicant) for share of e;
  if not found or not private.employer_enabled() then
    raise insufficient_privilege;
  end if;
  return new;
end $$;
revoke all on function private.check_employer_publication() from public, anon, authenticated, service_role;
create trigger employer_publication_check after update on public.listings
  for each row when (new.kind='job' and new.review_status='approved'
    and old.review_status is distinct from new.review_status)
  execute function private.check_employer_publication();

-- Only confer a badge for a visible, moderated vacancy with a current grant.
create function public.is_employer_job(p_listing uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select private.employer_enabled() and private.is_member(auth.uid()) and exists (
    select 1 from private.employer_jobs j join private.employer_requests e using(request_id)
      join public.listings l on l.id=j.listing_id join public.job_details d on d.listing_id=l.id
    where j.listing_id=p_listing and e.state='approved' and e.applicant=l.owner_id
      and d.company_name=e.company and private.is_member(e.applicant)
      and l.status='active' and l.review_status='approved' and private.current_user_can_see(l.audience)
      and private.is_eligible_listing_owner(l.owner_id));
$$;
revoke all on function public.request_employer_review(text,text),public.employer_requests(boolean),
 public.decide_employer(uuid,text),public.submit_employer_job(uuid,public.content_audience,text,text,text,text,text),
 public.is_employer_job(uuid) from public,anon;
grant execute on function public.request_employer_review(text,text),public.employer_requests(boolean),
 public.decide_employer(uuid,text),public.submit_employer_job(uuid,public.content_audience,text,text,text,text,text),
 public.is_employer_job(uuid) to authenticated;
-- Reuse the current export and its rate limit without granting a second
-- endpoint to clients. Never expose the reviewer identifier to the applicant.
alter function public.export_my_data() set schema private;
revoke all on function private.export_my_data() from public, anon, authenticated;
create function public.export_my_data() returns jsonb language sql security definer set search_path='' as $$
  select private.export_my_data() || jsonb_build_object('employer_request',
    (select to_jsonb(e) - 'applicant' - 'reviewer' from private.employer_requests e where e.applicant=auth.uid()),
    'employer_jobs',coalesce((select jsonb_agg(j.listing_id) from private.employer_jobs j
      join private.employer_requests e using(request_id) where e.applicant=auth.uid()),'[]'::jsonb));
$$;
revoke all on function public.export_my_data() from public,anon;
grant execute on function public.export_my_data() to authenticated;
commit;
