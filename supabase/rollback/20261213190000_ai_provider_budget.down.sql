begin;
drop function if exists public.settle_ai_provider_call(text, integer, integer);
drop function if exists public.reserve_ai_provider_call(text, integer);
drop table if exists private.ai_provider_budget;
drop table if exists private.ai_provider_limits;
commit;
