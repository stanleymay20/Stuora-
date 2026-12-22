-- Undo 20261220010000. Restores the previous function exactly (the body live on staging on 20 December 2026).
-- Conversations are not touched. After this, F-01 is open again.
begin;
set local lock_timeout = '3s';
create or replace function private.start_listing_conversation_impl(p_listing_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid();v_owner uuid;v_title text;v_conversation uuid;
begin
  if v_user is null or not exists(select 1 from public.profiles where id=v_user) then raise exception 'Complete your profile before messaging' using errcode='42501';end if;
  select l.owner_id,l.title into v_owner,v_title from public.listings l where l.id=p_listing_id and l.status='active'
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
