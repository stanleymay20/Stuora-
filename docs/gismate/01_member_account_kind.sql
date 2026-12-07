-- Candidate only: generate a controlled Supabase migration before deployment.
-- Commit this transaction before referencing the new enum value.
alter type public.account_kind add value if not exists 'member';
