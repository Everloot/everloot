-- Disposable database, all migrations applied, dblink available, run as its superuser. Run
-- armory_hidden_reads.sql first, in the same session.
-- Two real sessions, which PGlite cannot run: this one holds the daily rank copy open, session b hides and cleans up.
-- When dblink needs more than the database name: set test.dblink = 'host=127.0.0.1 password=...' first.
create extension if not exists dblink;
select dblink_connect('b', 'dbname=' || current_database() || ' user=' || current_user || ' port=' || current_setting('port')
  || ' ' || coalesce(current_setting('test.dblink', true), ''));
do $$
declare missing text;
begin
  select string_agg(read_name, ', ') into missing from pg_temp.armory_shown() where not shown;
  if missing is not null then raise exception 'FAIL: the test character is not in: %', missing; end if;
end $$;

begin;
do $$ begin
  if public.armory_snapshot_ranks('us') < 3 then raise exception 'FAIL: the copy saved too little'; end if;
end $$;
-- The copy is not committed and holds the characters' rows. The hide neither fails nor waits for it.
do $$
declare started timestamptz := clock_timestamp(); showing text;
begin
  perform dblink_exec('b', 'do $b$ begin perform public.armory_hide(''us'',''hide-first''); end $b$');
  if clock_timestamp() - started > interval '2 seconds' then raise exception 'FAIL: the hide waited for the copy'; end if;
  if not exists (select 1 from public.armory_hides where region='us' and slug='hide-first') then raise exception 'FAIL: the hide was not saved'; end if;
  select string_agg(read_name, ', ') into showing from pg_temp.armory_shown() where shown;
  if showing is not null then raise exception 'FAIL: a hidden character is shown during the copy: %', showing; end if;
  if exists (select 1 from public.armory_members where character_slug='hide-first')
    or exists (select 1 from public.armory_queue where slug='hide-first') then raise exception 'FAIL: roster or queue row left'; end if;
  if not exists (select 1 from public.armory_characters where slug='hide-first') then raise exception 'FAIL: this test needs the row to be held'; end if;
  -- The cleanup skips the held row, without a wait or an error.
  started := clock_timestamp();
  if (select n from dblink('b','select public.armory_purge_hidden()') t(n integer)) <> 0 then raise exception 'FAIL: the cleanup counted a held row'; end if;
  if clock_timestamp() - started > interval '1 second' then raise exception 'FAIL: the cleanup waited for the copy'; end if;
end $$;
commit;

do $$ begin
  if not exists (select 1 from public.armory_rank_snapshots where slug='hide-first' and captured_on=(now() at time zone 'UTC')::date)
    then raise exception 'FAIL: this test needs the copy to have saved the hidden character'; end if;
end $$;
-- After the copy: another transaction holds one rank row, which keeps back that character and no other.
select dblink_exec('b', 'do $b$ begin perform public.armory_hide(''us'',''other-second''); end $b$');
insert into public.armory_characters(region,slug,character_id,name,surname,level,ruleset_id,ruleset,race_id,race,class_id,class,faction,equipment,fetched_at,checked_at)
  values ('us','other-second',990002,'Othercopy','Second',60,2,'Normal',1,'Human',8,'Mage','Alliance','[]',now(),now());
begin;
select 1 from public.armory_rank_snapshots where slug='hide-first' for update;
do $$ begin
  if (select n from dblink('b','select public.armory_purge_hidden()') t(n integer)) <> 1 then raise exception 'FAIL: a held rank row stopped the rest'; end if;
end $$;
commit;
do $$ begin
  if exists (select 1 from public.armory_characters where slug='other-second') then raise exception 'FAIL: the free row was not removed'; end if;
  if (select n from dblink('b','select public.armory_purge_hidden()') t(n integer)) <> 1 then raise exception 'FAIL: the row was not taken the next time'; end if;
  if exists (select 1 from public.armory_characters where slug in ('hide-first','other-second')) or exists (select 1 from public.armory_rank_snapshots where slug in ('hide-first','other-second'))
    or exists (select 1 from public.armory_members where character_slug in ('hide-first','other-second')) then raise exception 'FAIL: stored data left behind'; end if;
  if (select count(*) from public.armory_hides where slug in ('hide-first','other-second')) <> 2 then raise exception 'FAIL: a hide was lost'; end if;
  if (select count(*) from public.armory_rank_snapshots where slug='stay-third') <> 2 then raise exception 'FAIL: another character lost ranks'; end if;
  if (select n from dblink('b','select public.armory_purge_hidden()') t(n integer)) <> 0 then raise exception 'FAIL: a second cleanup found rows'; end if;
end $$;
-- The mark itself cannot be saved: the hide fails and says so.
begin;
lock table public.armory_hides in share mode;
do $$ begin
  begin
    perform dblink_exec('b', 'do $b$ begin perform public.armory_hide(''us'',''stay-third''); end $b$');
  exception when others then
    if sqlerrm not like '%lock timeout%' then raise; end if;
    return;
  end;
  raise exception 'FAIL: a hide that was not saved did not fail';
end $$;
rollback;
do $$ begin
  if exists (select 1 from public.armory_hides where slug='stay-third') or not exists (select 1 from public.armory_character('us','stay-third'))
    then raise exception 'FAIL: a failed hide changed something'; end if;
end $$;
select dblink_disconnect('b');
