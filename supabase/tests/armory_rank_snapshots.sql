-- Isolated database: snapshots use the same ties and board populations as the live ranks.
begin;
select public.armory_upsert_characters('us','[
 {"slug":"ember-vale","character_id":9001,"name":"Ember","surname":"Vale","level":60,"ruleset_id":1,"ruleset":"PvP","race_id":8,"race":"Troll","class_id":9,"class":"Warlock","faction":"Horde","item_level":50,"honorable_kills":1},
 {"slug":"ash-wood","character_id":9002,"name":"Ash","surname":"Wood","level":60,"ruleset_id":1,"ruleset":"PvP","race_id":8,"race":"Troll","class_id":1,"class":"Warrior","faction":"Horde","item_level":50,"honorable_kills":0},
 {"slug":"reed-moss","character_id":9003,"name":"Reed","surname":"Moss","level":60,"ruleset_id":2,"ruleset":"Normal","race_id":1,"race":"Human","class_id":2,"class":"Paladin","faction":"Alliance","item_level":60}
]');

do $$ begin
  if public.armory_snapshot_ranks('us') <> 3 then raise exception 'one snapshot per ranked character'; end if;
  if public.armory_snapshot_ranks('us') <> 0 then raise exception 'recaptured the same day'; end if;
  if not exists(select 1 from public.armory_rank_snapshots where region='us' and slug='ember-vale'
      and placements->'item_level'=jsonb_build_array(1,2) and placements->'honorable_kills'=jsonb_build_array(1,2)) then
    raise exception 'wrong tie, ruleset, or population in snapshot';
  end if;
  -- The day is an input: today is already saved, and only today and yesterday (UTC) can be saved at all.
  if public.armory_snapshot_ranks('us',(now() at time zone 'UTC')::date) <> 0 then raise exception 'today saved again'; end if;
  begin
    perform public.armory_snapshot_ranks('us',(now() at time zone 'UTC')::date-2);
    raise exception 'filled an old day';
  exception when invalid_parameter_value then null; end;
  if has_function_privilege('anon','public.armory_snapshot_ranks(text,date)','execute')
      or not has_function_privilege('service_role','public.armory_snapshot_ranks(text,date)','execute') then
    raise exception 'rank copy grants';
  end if;
  if (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname='armory_snapshot_ranks'
      and 'statement_timeout=45s'=any(proconfig)) <> 2 then
    raise exception 'rank copy time limit';
  end if;
  update public.armory_rank_snapshots set captured_on=captured_on-1;
  update public.armory_characters set item_level=60 where slug='ash-wood';
  if not exists(select 1 from public.armory_rank_history('us','ember-vale') where metric='item_level' and position=1 and population=2) then
    raise exception 'previous rank missing';
  end if;
  if exists(select 1 from public.armory_rank_history('eu','ember-vale')) then raise exception 'rank history crossed regions'; end if;
  update public.armory_characters set ruleset_id=2 where slug='ember-vale';
  if exists(select 1 from public.armory_rank_history('us','ember-vale')) then raise exception 'rank history mixed rulesets'; end if;
  perform public.armory_hide('us','ember-vale');
  if exists(select 1 from public.armory_rank_snapshots where slug='ember-vale') then raise exception 'hide left rank history'; end if;
  if (select count(*) from public.armory_rank_days where region='us') <> 1 then raise exception 'finished rank day not noted once'; end if;
  if has_table_privilege('anon','public.armory_rank_days','select,insert,update,delete')
      or has_table_privilege('authenticated','public.armory_rank_days','select,insert,update,delete')
      or has_table_privilege('service_role','public.armory_rank_days','select,insert,update,delete') then
    raise exception 'an API role can touch armory_rank_days';
  end if;
  if not (select relrowsecurity from pg_class where oid='public.armory_rank_days'::regclass) then raise exception 'armory_rank_days without row level security'; end if;
  if has_function_privilege('anon','public.armory_rank_history(text,text)','execute') then raise exception 'public history RPC bypass'; end if;
end $$;

-- The scheduled purge keeps the same 7-day window armory_rank_history reads, even when no crawl or capture runs.
do $$
declare n integer;
begin
  update public.armory_rank_snapshots set captured_on=(now() at time zone 'UTC')::date-8;
  n := public.armory_purge();
  if exists(select 1 from public.armory_rank_snapshots) then raise exception 'armory_purge kept rank snapshots past 7 days'; end if;
  if n < 2 then raise exception 'armory_purge counted no rank snapshots'; end if;
  -- A row exactly inside the window survives; the cutoff is the same one armory_snapshot_ranks uses.
  insert into public.armory_rank_snapshots(region,slug,captured_on,ruleset_id,placements)
    values ('us','ash-wood',(now() at time zone 'UTC')::date-7,1,'{"item_level":[1,2]}'::jsonb);
  perform public.armory_purge();
  if not exists(select 1 from public.armory_rank_snapshots where slug='ash-wood') then raise exception 'armory_purge cut the 7-day window'; end if;
end $$;
rollback;
