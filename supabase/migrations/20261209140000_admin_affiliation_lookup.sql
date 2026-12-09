-- GISMATE administration: find a verified university address so it can be
-- revoked. DRAFT FOR STAGING REVIEW. Requires 20261209100000.
--
-- Affiliations are readable only by their owner (RLS), so without this an
-- administrator had no way to obtain the id that admin_revoke_student_affiliation
-- needs (found by the staging role-matrix test, 9 Dec 2026). Platform
-- administrators only; moderators and members are refused. At least three
-- characters, at most 50 rows, and LIKE wildcards are matched literally.
begin;

create function public.admin_find_student_affiliations(p_query text)
returns table (id uuid, user_id uuid, display_name text, institution text, email text,
               grants_student boolean, verified_at timestamptz, expires_at timestamptz,
               revoked_at timestamptz, revoked_by_admin boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_query text := lower(btrim(coalesce(p_query, '')));
begin
  if not private.is_platform_admin((select auth.uid())) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if char_length(v_query) not between 3 and 320 then
    raise exception 'Search with 3 to 320 characters' using errcode = '22023';
  end if;
  v_query := replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_');
  return query
    select a.id, a.user_id, p.display_name, i.name, a.email, a.grants_student,
           a.verified_at, a.expires_at, a.revoked_at, a.revoked_by_admin
      from public.student_affiliations a
      join public.institutions i on i.id = a.institution_id
      left join public.profiles p on p.id = a.user_id
     where lower(a.email) like '%' || v_query || '%' escape '\'
     order by a.verified_at desc
     limit 50;
end $$;
revoke all on function public.admin_find_student_affiliations(text) from public, anon;
grant execute on function public.admin_find_student_affiliations(text) to authenticated;

commit;
