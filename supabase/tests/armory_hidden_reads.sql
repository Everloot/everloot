-- Disposable database, all migrations applied. All names are invented. Shared by armory_hide_during_copy.sql and
-- kb/test/armory-hide-copy-sql.test.ts: run it first, in the same session.
-- One linked character, us/hide-first, that every read of the armory shows, and pg_temp.armory_shown(), which asks each
-- of those reads whether it still does. No row may be left out of a read that a hidden character can appear in.
insert into public.users(id,name,email) values ('00000000-0000-4000-8000-000000009902','Copy Owner','owner@example.test');
insert into public.armory_guilds(region,slug,guild_id,name,faction,ruleset_id,ruleset,member_count,fetched_at,checked_at)
  values ('us','copy-owls',990001,'Copy Owls','Alliance',2,'Normal',3,now(),now());
insert into public.armory_characters(region,slug,character_id,name,surname,level,ruleset_id,ruleset,race_id,race,class_id,class,
  faction,item_level,gear_score,equipment,guild_slug,guild_name,fetched_at,checked_at)
  select 'us',s,990000+i,split_part(initcap(s),'-',1)||'copy',split_part(initcap(s),'-',2),60,2,'Normal',1,'Human',8,'Mage',
    'Alliance',70-i,100-i,'[]','copy-owls','Copy Owls',now(),now()
  from unnest(array['hide-first','other-second','stay-third']) with ordinality t(s,i);
insert into public.armory_members(region,guild_slug,character_slug,name,surname,level,class_id,race_id,rank,fetched_at)
  select 'us','copy-owls',slug,name,surname,60,8,1,1,now() from public.armory_characters where guild_slug='copy-owls';
insert into public.armory_queue(region,kind,slug,source) values ('us','character','hide-first','players');
insert into public.armory_rank_snapshots(region,slug,captured_on,ruleset_id,placements)
  select 'us',slug,(now() at time zone 'UTC')::date-1,2,'{"item_level":[1,3]}' from public.armory_characters where guild_slug='copy-owls';
insert into public.character_links(id,user_id,link_key,ruleset,realm_key,name_key,realm,name,race,class,faction,level,completion_ref,status)
  values ('00000000-0000-4000-8000-000000009901','00000000-0000-4000-8000-000000009902',repeat('a',64),'forever',
    public.link_realm_key('US PvE'),'hidecopy','US PvE','Hidecopy','Human','MAGE','Alliance',60,repeat('b',64),'linked');
insert into public.armory_links(link_id,region,slug,blizzard_character_id) values ('00000000-0000-4000-8000-000000009901','us','hide-first',990001);
insert into public.character_visibility(link_id,page_public) values ('00000000-0000-4000-8000-000000009901',true)
  on conflict (link_id) do update set page_public=true;
insert into public.character_boss_kills(link_id,consented,captured_at,kills,source_ref,addon_surname,addon_identity_source)
  values ('00000000-0000-4000-8000-000000009901',true,now(),
    '[{"encounterId":2748,"instanceMapId":33,"difficulty":1,"firstKillAt":"2026-11-18T00:00:00Z","lastKillAt":"2026-11-18T00:00:00Z","killCount":1}]',
    repeat('c',64),'First',repeat('c',64));

create function pg_temp.armory_shown() returns table(read_name text, shown boolean) language plpgsql as $$
declare
  r record; n integer;
begin
  for r in select * from (values
    ('character page', $q$select * from public.armory_character('us','hide-first')$q$),
    ('rank', $q$select * from public.armory_rank('us','hide-first') where rank is not null$q$),
    ('rank history', $q$select * from public.armory_rank_history('us','hide-first')$q$),
    ('refresh button', $q$select 1 where public.armory_refresh('us','hide-first') <> 'unavailable'$q$),
    ('search', $q$select * from public.armory_search('hidecopy',25) where slug='hide-first'$q$),
    ('search by full name', $q$select * from public.armory_search('hidecopy first',25) where slug='hide-first'$q$),
    ('people search', $q$select * from public.site_people_search('hidecopy',25) where slug='hide-first'$q$),
    ('directory', $q$select * from public.armory_directory('hidecopy',null,null,null,null,null,null,null,null,'name',50,0) where slug='hide-first'$q$),
    ('directory by guild', $q$select * from public.armory_directory(null,null,null,null,'us',null,null,null,'copy',null,50,0) where slug='hide-first'$q$),
    ('leaderboard', $q$select * from public.armory_board('item_level',null,null,100) where slug='hide-first'$q$),
    ('filtered leaderboard', $q$select * from public.armory_board_filtered('item_level','us',null,'Mage',null,100) where slug='hide-first'$q$),
    ('top of each class', $q$select * from public.armory_board_top_per_class('item_level',null,null) where slug='hide-first'$q$),
    ('guild roster', $q$select * from public.armory_roster('us','copy-owls') where character_slug='hide-first'$q$),
    ('guild directory count', $q$select 1 from public.armory_guild_directory(null,'us',null,'members',50,0,1) where slug='copy-owls' and members_read=3$q$),
    ('armory counts', $q$select 1 from public.armory_counts() where region='us' and ruleset_id=2 and characters=3$q$),
    ('link to the character page', $q$select * from public.armory_public_link('us','hide-first')$q$),
    ('armory part of the character page', $q$select * from public.public_character_armory('forever','us-pve','Hidecopy')$q$),
    ('linked guild members', $q$select * from public.guild_linked_members('us','copy-owls') where character_slug='hide-first'$q$),
    ('matches for a link', $q$select * from public.armory_match_candidates('00000000-0000-4000-8000-000000009902','00000000-0000-4000-8000-000000009901')$q$),
    ('own character', $q$select * from public.armory_own_character('00000000-0000-4000-8000-000000009902','00000000-0000-4000-8000-000000009901')$q$),
    ('boss kills', $q$select * from public.public_boss_kills('[{"region":"us","slug":"hide-first"}]')$q$),
    ('boss kills by name', $q$select * from public.public_boss_kills('[{"ruleset":"forever","realm":"US PvE","name":"Hidecopy"}]')$q$),
    ('boss kill characters', $q$select * from public.public_boss_kill_characters('us') where slug='hide-first'$q$),
    ('instance clears', $q$select * from public.public_instance_clears(33) where slug='hide-first'$q$),
    ('dungeon progress', $q$select 1 where public.dungeon_progress_page('US PvE',0,array[33])->'rows' @> '[{"name":"Hidecopy"}]'$q$)
  ) q(label, query) loop
    execute 'select count(*) from (' || r.query || ') t' into n;
    read_name := r.label; shown := n > 0; return next;
  end loop;
end $$;
