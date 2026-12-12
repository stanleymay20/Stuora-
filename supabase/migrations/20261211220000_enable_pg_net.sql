-- Outbound HTTP from the database (Supabase pg_net), used to schedule the
-- group-file cleanup worker and for rollback-only end-to-end probes of Edge
-- Functions on staging. Skipped where the extension is unavailable (PGlite tests).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
end $$;
