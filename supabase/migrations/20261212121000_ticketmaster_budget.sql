begin;
-- One deployment per provider key. No user identifiers, search text or keys stored.
create table private.ticketmaster_slots (issued_at timestamptz primary key);
alter table private.ticketmaster_slots enable row level security;
revoke all on private.ticketmaster_slots from public, anon, authenticated;
create function public.take_ticketmaster_slot() returns boolean
language plpgsql security definer set search_path='' as $$
declare stamp timestamptz;
begin
  if not pg_try_advisory_xact_lock(20261212,1210) then return false; end if;
  stamp:=clock_timestamp();
  if exists(select from private.ticketmaster_slots where issued_at>stamp-interval '510 milliseconds') then
    return false;
  end if;
  delete from private.ticketmaster_slots where issued_at<=stamp-interval '24 hours';
  if (select count(*) from private.ticketmaster_slots)>=4500 then return false; end if;
  insert into private.ticketmaster_slots values(stamp);
  return true;
end $$;
revoke all on function public.take_ticketmaster_slot() from public,anon,authenticated;
grant execute on function public.take_ticketmaster_slot() to service_role;
commit;
