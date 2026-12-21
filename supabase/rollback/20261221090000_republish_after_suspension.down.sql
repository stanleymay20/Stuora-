-- Rollback of 20261221090000_republish_after_suspension: restores the reviewed function bodies.
-- Listings already republished stay as they are; the record of suspension-closed listings is dropped.
begin;
set local lock_timeout = '3s';
drop function public.republish_listing_after_suspension(uuid);
drop function public.my_republishable_listings();
drop trigger z_remember_suspension_closed on public.listings;
drop function private.remember_suspension_closed_listing();
drop table private.suspension_closed_listings;
create or replace function private.enforce_listing_integrity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.currency is distinct from 'EUR' then
    raise exception 'Only EUR listings are supported' using errcode = '23514';
  end if;
  if (select auth.uid()) is not null
     and current_user <> pg_catalog.pg_get_userbyid((select relowner from pg_catalog.pg_class where oid = tg_relid))
     and new.kind not in ('housing'::public.listing_kind,'marketplace'::public.listing_kind) then
    raise exception 'This category is not yet accepting student submissions' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
  elsif tg_op = 'UPDATE' then
    -- Students cannot unarchive a closed listing by updating status directly.
    if (select auth.uid()) is not null
       and old.status = 'closed'::public.listing_status
       and new.status <> 'closed'::public.listing_status then
      raise exception 'Archived listing cannot be reopened'
        using errcode = '42501';
    end if;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;
create or replace function public.lift_suspension(p_user uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid()); v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not private.is_moderator(actor) then
    raise exception 'Moderator access required' using errcode = '42501';
  end if;
  if p_user = actor then
    raise exception 'Moderators cannot lift their own suspension' using errcode = '42501';
  end if;
  if p_user is null or char_length(v_reason) not between 10 and 1000 then
    raise exception 'A reason of 10 to 1000 characters is required' using errcode = '22023';
  end if;
  delete from public.account_suspensions where user_id = p_user;
  if not found then raise exception 'Account is not suspended' using errcode = '22023'; end if;
  delete from private.suspended_identities where email_sha256 = private.email_fingerprint(p_user);
  delete from private.blocked_mailboxes where reason = 'suspension' and source_user = p_user;
  insert into public.moderation_notices (user_id, kind, message)
  values (p_user, 'suspension_lifted', left('Your GISMATE account suspension was lifted. ' || v_reason, 1500));
end;
$$;
commit;
