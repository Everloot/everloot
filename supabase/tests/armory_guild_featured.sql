begin;
insert into public.users(id) values ('deadbeef-0000-4000-8000-000000000001');
select public.armory_upsert_guild('us',
  '{"slug":"star-vault","guild_id":90,"name":"Star Vault","faction":"Horde","ruleset_id":1,"ruleset":"PvP","member_count":2}',
  '[{"character_slug":"ember-vale","name":"Ember","surname":"Vale","level":60,"class_id":9,"race_id":8,"rank":0},
    {"character_slug":"ash-wood","name":"Ash","surname":"Wood","level":60,"class_id":1,"race_id":8,"rank":1}]');
select public.armory_upsert_characters('us','[
 {"slug":"ember-vale","character_id":9001,"name":"Ember","surname":"Vale","level":60,"ruleset_id":1,"ruleset":"PvP","race_id":8,"race":"Troll","class_id":9,"class":"Warlock","faction":"Horde","guild_slug":"star-vault","guild_id":90,"honorable_kills":87},
 {"slug":"ash-wood","character_id":9002,"name":"Ash","surname":"Wood","level":60,"ruleset_id":1,"ruleset":"PvP","race_id":8,"race":"Troll","class_id":1,"class":"Warrior","faction":"Horde","guild_slug":"other-guild","guild_id":91,"honorable_kills":200}
]');
insert into public.character_links(id,user_id,link_key,ruleset,realm_key,name_key,realm,name,race,class,faction,level,completion_ref)
values ('deadbeef-0000-4000-8000-000000000002','deadbeef-0000-4000-8000-000000000001',repeat('a',64),
  'pvp','camwow us1 realm 2 pvp','ember','CAMWOW US1 Realm 2 PvP','Ember','Troll','WARLOCK','Horde',60,repeat('b',64));
insert into public.armory_links(link_id,region,slug) values ('deadbeef-0000-4000-8000-000000000002','us','ember-vale');

do $$
declare owner_id uuid := 'deadbeef-0000-4000-8000-000000000001';
begin
  if (select honorable_kills from public.armory_roster('us','star-vault') where character_slug='ember-vale') is distinct from 87
    or exists(select 1 from public.armory_roster('us','star-vault') where character_slug='ash-wood' and honorable_kills is not null)
    then raise exception 'guild honorable-kill scope'; end if;
  if public.save_guild_banner(owner_id,'us','star-vault','molten-core') <> 'forbidden' then raise exception 'unclaimed banner accepted'; end if;
  if not public.claim_guild(owner_id,'us','star-vault') then raise exception 'fixture master could not claim'; end if;
  if public.save_guild_banner(owner_id,'us','star-vault','https://example.com/a.png') <> 'invalid' then raise exception 'arbitrary banner accepted'; end if;
  if public.save_guild_banner(owner_id,'us','star-vault','molten-core') <> 'saved' then raise exception 'banner preset refused'; end if;
  if not exists
      (select 1 from public.guild_profiles where region='us' and slug='star-vault' and banner_preset='molten-core')
    then raise exception 'banner preset did not persist'; end if;
  perform public.armory_hide('us','ember-vale');
  if exists(select 1 from public.armory_roster('us','star-vault') where character_slug='ember-vale')
    or public.save_guild_banner(owner_id,'us','star-vault','guild-colors') <> 'forbidden'
    then raise exception 'hide did not remove roster score or edit permission'; end if;
  if has_function_privilege('authenticated','public.save_guild_banner(uuid,text,text,text)','execute')
    then raise exception 'browser role can change a banner'; end if;
end $$;
rollback;
