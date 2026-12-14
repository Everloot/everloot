-- Disposable database only. A reused Blizzard slug must not reuse the former character's authorization.
begin;
insert into public.users (id, name, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'Ilyra', 'ilyra-armory@users.everloot.invalid'),
  ('00000000-0000-4000-8000-0000000000a2', 'Sanna', 'sanna-armory@users.everloot.invalid');
insert into public.character_links (id, user_id, link_key, ruleset, realm_key, name_key, realm, name, race, class, faction, level, completion_ref)
values ('30000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a1', repeat('a', 64), 'forever',
  public.link_realm_key('Forever EU1 PvP'), 'ilyra', 'Forever EU1 PvP', 'Ilyra', 'Gnome', 'MAGE', 'Alliance', 60, repeat('b', 64));
insert into public.armory_characters (region, slug, character_id, name, surname, level, ruleset_id, ruleset,
    race_id, race, class_id, class, faction, fetched_at, checked_at)
values ('eu','ilyra-vale',100,'Ilyra','Vale',60,1,'PvP',7,'Gnome',8,'Mage','Alliance',now(),now());
insert into public.armory_links (link_id, region, slug) values ('30000000-0000-4000-8000-0000000000a1','eu','ilyra-vale');

set local role service_role;
do $$
declare
  owner constant uuid := '00000000-0000-4000-8000-0000000000a1';
  other constant uuid := '00000000-0000-4000-8000-0000000000a2';
  link constant uuid := '30000000-0000-4000-8000-0000000000a1';
begin
  if not exists(select from public.armory_own_character(owner,link) where character_id = 100 and not owner_progress)
    then raise exception 'Legacy may read matching regular data only'; end if;
  if exists(select from public.armory_own_character(other,link)) then raise exception 'Another account read the character'; end if;
  if not public.armory_associate(owner,link,'eu','ilyra-vale') then raise exception 'Explicit association failed'; end if;
  if not exists(select from public.armory_own_character(owner,link) where character_id = 100 and owner_progress)
    then raise exception 'Explicit association did not pin private reads'; end if;
end $$;
reset role;

update public.armory_characters set character_id = 200 where region = 'eu' and slug = 'ilyra-vale';
set local role service_role;
do $$ begin
  if exists(select from public.armory_own_character('00000000-0000-4000-8000-0000000000a1','30000000-0000-4000-8000-0000000000a1'))
    then raise exception 'Reused slug inherited the association'; end if;
end $$;
reset role;
update public.armory_characters set details = jsonb_build_object('revision', 1, 'ownerProgressChecked', true,
  'activeQuests', jsonb_build_object('asOf', to_char(now() at time zone 'UTC' - interval '31 days','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'rows', '[]'::jsonb),
  'mounts', jsonb_build_object('asOf', to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'rows', '[]'::jsonb))
where region = 'eu' and slug = 'ilyra-vale';
select public.armory_purge();
do $$ begin
  if not exists(select from public.armory_characters where region = 'eu' and slug = 'ilyra-vale'
    and details ? 'mounts' and not (details ? 'activeQuests') and not (details ? 'ownerProgressChecked'))
    then raise exception 'Expired private history was retained or fresh mounts were removed'; end if;
end $$;
rollback;
