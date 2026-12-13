-- Minimal stand-in for the Supabase platform objects GISMATE migrations rely on.
-- Copied from tests/database.test.mjs (keep in step). For ISOLATED LOCAL databases only:
-- the backup restore drill and other local checks. Never run against a hosted project.
do $$ declare r text; begin
  foreach r in array array['anon','authenticated','service_role','supabase_auth_admin'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email character varying(255), email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

-- Supabase Storage is platform-managed in hosted projects. Model only the
-- contract our migrations depend on so PGlite exercises the real policies.
create schema storage;
create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null,
  name text not null,
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select case
    when array_length(string_to_array(name, '/'), 1) > 1
      then (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
    else array[]::text[]
  end
$$;
create function storage.filename(name text) returns text language sql immutable as $$
  select (string_to_array(name, '/'))[array_length(string_to_array(name, '/'), 1)]
$$;

grant usage on schema public, auth, storage to anon, authenticated;
grant usage on schema public to service_role;
grant execute on function auth.uid() to anon, authenticated;
grant execute on function storage.foldername(text), storage.filename(text) to anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
