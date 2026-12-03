-- Disposable database with the guild directory, 20261126110000_armory_honest_ranks.sql and
-- 20261203150000_guilds_find_fast.sql applied. Invented identities only.
begin;

-- Four guilds: two start with "Ash", one with "Ashen" in another region, one elsewhere in the alphabet; one disbanded.
select public.armory_upsert_characters('us', jsonb_build_array(
  jsonb_build_object('slug','ari-ash','character_id',41,'name','Ari','surname','Ash','level',60,'ruleset_id',1,'ruleset','PvP',
    'race_id',1,'race','Human','class_id',8,'class','Mage','faction','Alliance','guild_slug','ash-guard','guild_name','Ash Guard','item_level',70,'equipment','[]'::jsonb),
  jsonb_build_object('slug','bel-ash','character_id',42,'name','Bel','surname','Ash','level',50,'ruleset_id',1,'ruleset','PvP',
    'race_id',1,'race','Human','class_id',8,'class','Mage','faction','Alliance','guild_slug','ash-guard','guild_name','Ash Guard','item_level',50,'equipment','[]'::jsonb),
  jsonb_build_object('slug','cor-ash','character_id',43,'name','Cor','surname','Ash','level',60,'ruleset_id',1,'ruleset','PvP',
    'race_id',1,'race','Human','class_id',8,'class','Mage','faction','Alliance','guild_slug','ash-guard','guild_name','Ash Guard','item_level',90,'equipment','[]'::jsonb),
  jsonb_build_object('slug','dun-ashfall','character_id',44,'name','Dun','surname','Fall','level',60,'ruleset_id',1,'ruleset','PvP',
    'race_id',2,'race','Orc','class_id',3,'class','Hunter','faction','Horde','guild_slug','ashfall','guild_name','Ashfall','item_level',80,'equipment','[]'::jsonb),
  jsonb_build_object('slug','eda-birch','character_id',45,'name','Eda','surname','Birch','level',60,'ruleset_id',1,'ruleset','PvP',
    'race_id',2,'race','Orc','class_id',3,'class','Hunter','faction','Horde','guild_slug','birch-hall','guild_name','Birch Hall','item_level',99,'equipment','[]'::jsonb)
));
select public.armory_upsert_characters('eu', jsonb_build_array(
  jsonb_build_object('slug','fay-ashen','character_id',46,'name','Fay','surname','Ashen','level',30,'ruleset_id',2,'ruleset','Normal',
    'race_id',1,'race','Human','class_id',2,'class','Paladin','faction','Alliance','guild_slug','ashen-way','guild_name','Ashen Way','equipment','[]'::jsonb)
));
select public.armory_upsert_guild('us','{"slug":"ash-guard","guild_id":41,"name":"Ash Guard","faction":"Alliance","ruleset_id":1,"ruleset":"PvP","member_count":30}','[]');
select public.armory_upsert_guild('us','{"slug":"ashfall","guild_id":42,"name":"Ashfall","faction":"Horde","ruleset_id":1,"ruleset":"PvP","member_count":8}','[]');
select public.armory_upsert_guild('us','{"slug":"birch-hall","guild_id":43,"name":"Birch Hall","faction":"Horde","ruleset_id":1,"ruleset":"PvP","member_count":5}','[]');
select public.armory_upsert_guild('eu','{"slug":"ashen-way","guild_id":44,"name":"Ashen Way","faction":"Alliance","ruleset_id":2,"ruleset":"Normal","member_count":3}','[]');
select public.armory_upsert_guild('us','{"slug":"ash-gone","guild_id":45,"name":"DELETED","faction":"Alliance","ruleset_id":1,"ruleset":"PvP","member_count":0}','[]');

do $$
declare r record;
begin
  -- A prefix lists only its guilds, with their counts and a total of those guilds.
  if (select array_agg(slug order by n) from (select slug, row_number() over() as n
      from public.armory_guild_directory('ash',null,null,'members',10,0)) x) <> array['ash-guard','ashen-way','ashfall'] then
    raise exception 'prefix order %', (select array_agg(slug) from public.armory_guild_directory('ash',null,null,'members',10,0));
  end if;
  select * into r from public.armory_guild_directory('ASH',null,null,'members',10,0) where slug='ash-guard';
  if r.members_read<>3 or r.level_60<>2 or r.average_item_level<>70.0 or r.total<>3 then raise exception 'ash guard %', r; end if;
  if (select count(*) from public.armory_guild_directory('ashe',null,null,'members',10,0))<>1 then raise exception 'longer prefix'; end if;
  if (select count(*) from public.armory_guild_directory('ash','us',null,'members',10,0))<>2 then raise exception 'prefix and region'; end if;
  if (select count(*) from public.armory_guild_directory('ash',null,2::smallint,'members',10,0))<>1 then raise exception 'prefix and ruleset'; end if;
  if (select min(total) from public.armory_guild_directory('ash',null,null,'members',1,1))<>3 then raise exception 'total on a later page'; end if;
  if exists(select 1 from public.armory_guild_directory('de',null,null,'members',10,0)) then raise exception 'disbanded found'; end if;
  if exists(select 1 from public.armory_guild_directory('a',null,null,'members',10,0)) then raise exception 'one letter'; end if;
  if exists(select 1 from public.armory_guild_directory('a_',null,null,'members',10,0)) then raise exception 'wildcard'; end if;
  if exists(select 1 from public.armory_guild_directory('zz',null,null,'members',10,0)) then raise exception 'no match'; end if;
  -- No prefix: every listed guild; the total counts guilds, not characters.
  if (select min(total) from public.armory_guild_directory(null,null,null,'members',2,0))<>4 then raise exception 'total without prefix'; end if;
  if (select slug from public.armory_guild_directory(null,null,null,'item_level',1,0))<>'birch-hall' then raise exception 'item level order'; end if;
  -- The minimum of members read counts before the limit and the total, with or without a prefix.
  if (select array_agg(slug) from public.armory_guild_directory(null,null,null,'item_level',10,0,2))<>array['ash-guard'] then raise exception 'min read'; end if;
  if (select min(total) from public.armory_guild_directory('ash',null,null,'members',10,0,1))<>3 then raise exception 'min read 1 total'; end if;
  if (select min(total) from public.armory_guild_directory('ash',null,null,'members',10,0,2))<>1 then raise exception 'min read 2 total'; end if;
  -- The six-argument form answers as the seven-argument one with no minimum.
  if exists((select * from public.armory_guild_directory('ash',null,null,'item_level',10,0)
      except select * from public.armory_guild_directory('ash',null,null,'item_level',10,0,null))
    union all (select * from public.armory_guild_directory(null,null,null,'members',10,0,null)
      except select * from public.armory_guild_directory(null,null,null,'members',10,0))) then raise exception 'forms differ'; end if;
end $$;

-- A hidden character leaves the counts of a prefixed read; a guild hide removes the guild from it and from the total.
select public.armory_hide('us','cor-ash');
insert into public.guild_suppressions(realm_key,guild_key) values('camwow us1 realm 4 pvp','ashfall');
do $$
declare r record;
begin
  select * into r from public.armory_guild_directory('ash',null,null,'members',10,0) where slug='ash-guard';
  if r.members_read<>2 or r.average_item_level<>60.0 or r.total<>2 then raise exception 'hidden in prefix %', r; end if;
  if exists(select 1 from public.armory_guild_directory('ash',null,null,'members',10,0) where slug='ashfall') then raise exception 'hidden guild listed'; end if;
end $$;

-- A name with the last Unicode character right after the prefix still starts with it: the like finds it, as before.
select public.armory_upsert_guild('us',jsonb_build_object('slug','ash-grove','guild_id',46,'name','Ash'||chr(1114111)||' Grove',
  'faction','Alliance','ruleset_id',1,'ruleset','PvP','member_count',4),'[]');
do $$
begin
  if not exists(select 1 from public.armory_guild_directory('ASh',null,null,'members',10,0) where slug='ash-grove') then raise exception 'last character'; end if;
  if (select min(total) from public.armory_guild_directory('ASh',null,null,'members',10,0))<>3 then raise exception 'last character total'; end if;
  if (select min(total) from public.armory_guild_directory('ash'||chr(1114111),null,null,'members',10,0))<>1 then raise exception 'prefix ending in the last character'; end if;
end $$;

-- guild_member_counts: one row per guild asked for, in order, by guild_members' rules.
insert into public.players(ruleset,realm,realm_key,name,name_key,race,class,level,guild,last_seen)
select 'forever','Forever Pioneer',public.link_realm_key('Forever Pioneer'),n,lower(n),'Orc','SHAMAN',20,g,'2026-12-01'
from (values ('Ama','Night Watch'),('Bor','Night Watch'),('Cid','night watch'),('Dov','Ember'),('Eli','Gone Band')) v(n,g);
insert into public.guild_suppressions(realm_key,guild_key) values(public.link_realm_key('Forever Pioneer'),'gone band');
do $$
begin
  if (select array_agg(members order by ord) from (select members, row_number() over() as ord from public.guild_member_counts('forever',
      '[{"realm":"Forever Pioneer","guild":"Night Watch"},{"realm":"forever pioneer","guild":"Ember"},{"realm":"Forever Pioneer","guild":"Gone Band"},{"realm":"Elsewhere","guild":"Night Watch"}]'::jsonb)) x)
      <> array[3,1,0,0] then raise exception 'member counts %', (select array_agg(c::text) from public.guild_member_counts('forever',
      '[{"realm":"Forever Pioneer","guild":"Night Watch"},{"realm":"forever pioneer","guild":"Ember"},{"realm":"Forever Pioneer","guild":"Gone Band"},{"realm":"Elsewhere","guild":"Night Watch"}]'::jsonb) c);
  end if;
  if (select members from public.guild_member_counts('forever','[{"realm":"Forever Pioneer","guild":"Night Watch"}]'::jsonb))
      <> (select count(*) from public.guild_members('forever','Forever Pioneer','Night Watch')) then raise exception 'differs from guild_members'; end if;
  if exists(select 1 from public.guild_member_counts('forever','{}'::jsonb)) then raise exception 'not an array'; end if;
  if (select count(*) from public.guild_member_counts('forever',(select jsonb_agg(jsonb_build_object('realm','R','guild','G'||i)) from generate_series(1,60) i)))<>50 then
    raise exception 'cap 50';
  end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.guild_member_counts(text,jsonb)','public.armory_guild_directory(text,text,smallint,text,integer,integer)',
      'public.armory_guild_directory(text,text,smallint,text,integer,integer,integer)'] loop
    if has_function_privilege('anon',f,'EXECUTE') or has_function_privilege('authenticated',f,'EXECUTE') then raise exception 'public access %', f; end if;
    if not has_function_privilege('service_role',f,'EXECUTE') then raise exception 'missing server access %', f; end if;
    if not (select prosecdef and proconfig @> array['search_path=""','lock_timeout=3s'] from pg_proc where oid=f::regprocedure) then raise exception 'unsafe %', f; end if;
  end loop;
end $$;
rollback;
