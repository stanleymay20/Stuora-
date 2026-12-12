-- Keep profile deletion and dataset cleanup from scanning referencing tables.
-- Refuse to queue behind long-running writers.
set local lock_timeout = '2s';
create index geo_place_names_place_fk_idx on private.geo_place_names (dataset_version, geonameid);
create index account_suspensions_actor_fk_idx on public.account_suspensions (suspended_by);
create index student_group_bans_actor_fk_idx on public.student_group_bans (banned_by);
create index student_group_bans_user_fk_idx on public.student_group_bans (user_id);
