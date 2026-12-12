begin;
-- Audit E-01: an employer request must name an organisation's own mail domain.
-- Consumer mailbox providers and registered institution (student/staff) domains
-- can never be employer domains, whatever the reviewer is shown.
create function private.check_employer_domain() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.domain = any (array['gmail.com','googlemail.com','outlook.com','outlook.de','hotmail.com','hotmail.de',
       'live.com','live.de','msn.com','yahoo.com','yahoo.de','ymail.com','icloud.com','me.com','mac.com','aol.com',
       'gmx.de','gmx.net','gmx.com','gmx.at','gmx.ch','web.de','t-online.de','freenet.de','arcor.de','posteo.de',
       'posteo.net','mailbox.org','proton.me','protonmail.com','pm.me','tutanota.com','tutanota.de','tuta.io',
       'tuta.com','zoho.com','yandex.com','yandex.ru','mail.ru','qq.com','163.com','126.com','mail.com','email.de',
       'gisma-student.com'])
     or new.domain ~ '^(co|ac|edu|gov|org|com|net|uni|sch)[.][a-z]{2}$'
     or exists (select 1 from public.institution_email_domains d
       where d.domain = new.domain or (d.include_subdomains and new.domain like '%.' || d.domain)) then
    raise exception 'Use the organisation''s own work email domain' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function private.check_employer_domain() from public, anon, authenticated, service_role;
create trigger a_employer_domain before insert or update of domain on private.employer_requests
  for each row execute function private.check_employer_domain();

-- Audit E-02: revocation (by an administrator or by an email change) must also
-- withdraw the vacancies published under that grant. They return to moderation,
-- where the publication check refuses re-approval while the grant is not current.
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
