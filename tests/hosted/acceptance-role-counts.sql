-- Staging only. Counts establish necessary role separation, never consent or account access.
begin read only;
with eligible as (
  select private.is_verified_student(id) as student,
         private.is_moderator(id) as moderator,
         private.is_platform_admin(id) as admin
  from public.profiles where private.is_member(id)
)
select count(*) filter(where student and not moderator and not admin) as ordinary_students,
       count(*) filter(where moderator and not admin) as independent_moderators,
       count(*) filter(where admin) as admins
from eligible;
commit;
