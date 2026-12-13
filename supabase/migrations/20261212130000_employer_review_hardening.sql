begin;
-- Audit E-01/E-03: one domain policy, enforced at every point an employer grant
-- could start or continue: registration, approval, vacancy publication, and
-- reclassification of a domain as an institution domain after the request.
create function private.employer_domain_allowed(p_domain text) returns boolean
language sql stable security definer set search_path='' as $$
  select p_domain is not null
    and not (p_domain = any (array['gmail.com','googlemail.com','outlook.com','outlook.de','hotmail.com','hotmail.de',
       'live.com','live.de','msn.com','yahoo.com','yahoo.de','ymail.com','icloud.com','me.com','mac.com','aol.com',
       'gmx.de','gmx.net','gmx.com','gmx.at','gmx.ch','web.de','t-online.de','freenet.de','arcor.de','posteo.de',
       'posteo.net','mailbox.org','proton.me','protonmail.com','pm.me','tutanota.com','tutanota.de','tuta.io',
       'tuta.com','zoho.com','yandex.com','yandex.ru','mail.ru','qq.com','163.com','126.com','mail.com','email.de',
       'gisma-student.com']))
    and p_domain !~ '^(co|ac|edu|gov|org|com|net|uni|sch)[.][a-z]{2}$'
    -- Any registered institution entry counts, active or not: deactivation
    -- does not turn a university domain into a company domain.
    and not exists (select 1 from public.institution_email_domains d
      where d.domain = p_domain or (d.include_subdomains and right(p_domain, length(d.domain) + 1) = '.' || d.domain));
$$;
revoke all on function private.employer_domain_allowed(text) from public, anon, authenticated, service_role;

-- Registration, domain edits and approval all pass through this row trigger.
create function private.check_employer_domain() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if (tg_op = 'INSERT' or new.domain is distinct from old.domain or new.state = 'approved')
     and new.state in ('pending','approved') and not private.employer_domain_allowed(new.domain) then
    raise exception 'Use the organisation''s own work email domain' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function private.check_employer_domain() from public, anon, authenticated, service_role;
create trigger a_employer_domain before insert or update of domain, state on private.employer_requests
  for each row execute function private.check_employer_domain();

-- E-03: a domain classified as an institution after the request ends the grant.
-- Lock order (domain row, then request rows) matches approval's (request row,
-- then a read of domains), and the update re-reads state under READ COMMITTED,
-- so a concurrent approval is either refused or revoked here: never left live.
create function private.revoke_reclassified_employers() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update private.employer_requests e set state = 'revoked', decided = now(), reviewer = null
   where e.state in ('pending','approved')
     and (e.domain = new.domain or (new.include_subdomains and right(e.domain, length(new.domain) + 1) = '.' || new.domain));
  return null;
end $$;
revoke all on function private.revoke_reclassified_employers() from public, anon, authenticated, service_role;
create trigger z_employer_reclassified after insert or update of domain, include_subdomains
  on public.institution_email_domains for each row execute function private.revoke_reclassified_employers();

-- E-02: ending a grant withdraws its vacancies back to moderation. Nothing is
-- deleted; applications are preserved; re-approval is refused while not granted.
create function private.withdraw_employer_jobs() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.listings l set review_status = 'pending', reviewed_at = null
    from private.employer_jobs j
   where j.request_id = new.request_id and l.id = j.listing_id and l.review_status = 'approved';
  return new;
end $$;
revoke all on function private.withdraw_employer_jobs() from public, anon, authenticated, service_role;
create trigger z_employer_withdraw after update of state on private.employer_requests
  for each row when (old.state = 'approved' and new.state <> 'approved')
  execute function private.withdraw_employer_jobs();
commit;
