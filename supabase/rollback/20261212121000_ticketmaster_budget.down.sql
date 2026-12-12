-- Revert the consuming Edge Function first. Keep recent accounting intact.
begin;
drop function public.take_ticketmaster_slot();
do $$ begin
  if exists(select from private.ticketmaster_slots where issued_at>now()-interval '24 hours') then
    raise exception 'Wait for the rolling budget to expire';
  end if;
end $$;
drop table private.ticketmaster_slots;
commit;
