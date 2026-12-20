-- F-01. NOT APPROVED FOR STAGING: needs the owner's separate approval.
-- A member could start a conversation about a listing that the access rules hide because its owner's
-- account is not confirmed, or while a suspension or deletion of the owner was being written.
-- Now the function applies the owner rule itself and waits for such changes. Nothing else changes:
-- same signature, same grants, same errors, same limits, no table change.
begin;
set local lock_timeout = '3s';
do $do$ begin
  if (select md5(prosrc) from pg_catalog.pg_proc where oid = 'private.start_listing_conversation_impl(uuid)'::regprocedure) <> '9dd372a2a6c01583ff175b6c973522d9' then
    raise exception 'start_listing_conversation_impl is not the reviewed version; compare before replacing it' using errcode = '55000';
  end if;
end $do$;
create or replace function private.start_listing_conversation_impl(p_listing_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid();v_owner uuid;v_title text;v_conversation uuid;
begin
  if v_user is null or not exists(select 1 from public.profiles where id=v_user) then raise exception 'Complete your profile before messaging' using errcode='42501';end if;
  -- Hold the owner's account, then the listing, in the order in which deletion and suspension take them.
  -- A change that is under way finishes first; one that comes later waits until this conversation exists.
  perform 1 from public.profiles p where p.id=(select l.owner_id from public.listings l where l.id=p_listing_id) for key share;
  perform 1 from public.listings l where l.id=p_listing_id for share;
  -- The same owner rule as for reading listings. A hidden listing answers exactly like a missing one.
  select l.owner_id,l.title into v_owner,v_title from public.listings l where l.id=p_listing_id and l.status='active'
    and private.is_eligible_listing_owner(l.owner_id)
    and not private.is_suspended(l.owner_id)
    and (l.kind<>'job' or exists(select 1 from public.profiles p where p.id=l.owner_id and p.account_kind in ('employer','partner')));
  if not found then raise exception 'Listing unavailable for messaging' using errcode='22023';end if;
  if v_owner=v_user then raise exception 'You cannot message yourself' using errcode='22023';end if;
  if not private.contact_allowed(v_owner) then raise exception 'Contact unavailable' using errcode='42501';end if;
  select id into v_conversation from public.conversations where listing_id=p_listing_id and creator_id=v_user;
  if found then return v_conversation;end if;
  perform private.consume_action(v_user,'conversation',10,interval '1 hour');
  insert into public.conversations(creator_id,title,listing_id) values(v_user,left('Listing: '||v_title,160),p_listing_id)
  on conflict(listing_id,creator_id) where listing_id is not null do update set title=excluded.title returning id into v_conversation;
  insert into public.conversation_members(conversation_id,user_id) values(v_conversation,v_user),(v_conversation,v_owner) on conflict do nothing;
  return v_conversation;
end $$;
commit;
