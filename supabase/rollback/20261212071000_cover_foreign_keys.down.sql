set local lock_timeout = '2s';
drop index public.student_group_bans_user_fk_idx;
drop index public.student_group_bans_actor_fk_idx;
drop index public.account_suspensions_actor_fk_idx;
drop index private.geo_place_names_place_fk_idx;
