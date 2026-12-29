-- Disposable database, all migrations applied, dblink available, run with psql as its superuser from the repo root:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/armory_hidden_reads.sql -f supabase/tests/armory_hide_races.sql
-- Real sessions, which PGlite cannot run: a hide taken back while rows are being deleted, and the undo of
-- 20261229130000 while a hide runs. When dblink needs more than the database name: set test.dblink first.
\set undo `cat supabase/rollbacks/20261229130000_armory_hide_during_rank_copy.sql`
\set redo `cat supabase/migrations/20261229130000_armory_hide_during_rank_copy.sql`
select set_config('test.undo', :'undo', false), set_config('test.redo', :'redo', false);
create extension if not exists dblink;
select dblink_connect(s, 'dbname=' || current_database() || ' user=' || current_user || ' port=' || current_setting('port')
  || ' application_name=race_' || s || ' ' || coalesce(current_setting('test.dblink', true), '')) from unnest(array['b','c','d']) s;

-- The pause: a delete of the named table, or the first function change of the undo, waits while this session holds 2353.
create table public.test_pause(what text primary key);
create function public.test_pause_row() returns trigger language plpgsql as $$ begin
  if exists (select 1 from public.test_pause where what = tg_table_name) then
    perform set_config('lock_timeout', '0', true);
    perform pg_advisory_xact_lock_shared(2353);
  end if;
  return old;
end $$;
create trigger test_pause before delete on public.armory_members for each row execute function public.test_pause_row();
create trigger test_pause before delete on public.armory_queue for each row execute function public.test_pause_row();
create trigger test_pause before delete on public.armory_characters for each row execute function public.test_pause_row();
create function public.test_pause_ddl() returns event_trigger language plpgsql as $$ begin
  if exists (select 1 from public.test_pause where what = 'undo') then
    perform set_config('lock_timeout', '0', true);
    perform pg_advisory_xact_lock_shared(2353);
  end if;
end $$;
create event trigger test_pause_ddl on ddl_command_start when tag in ('CREATE FUNCTION') execute function public.test_pause_ddl();

-- Waits until session s waits for a lock (waiting) or has its answer (not waiting).
create function pg_temp.until(s text, waiting boolean) returns void language plpgsql as $$ begin
  for i in 1..400 loop
    if waiting and exists (select 1 from pg_locks l join pg_stat_activity a using (pid) where a.application_name = 'race_' || s
      and a.datname = current_database() and not l.granted) then return; end if;
    if not waiting and dblink_is_busy(s) = 0 then return; end if;
    perform pg_sleep(0.025);
  end loop;
  raise exception 'FAIL: session % did not get there', s;
end $$;
-- Reads the answers of session s and returns its error, or an empty text.
create function pg_temp.answer(s text) returns text language plpgsql as $$ declare e text := ''; m text; begin
  perform pg_temp.until(s, false);
  loop
    begin
      perform * from dblink_get_result(s) t(a text);
      exit when not found;
    exception when others then e := sqlerrm;
    end;
  end loop;
  return e;
end $$;
-- What is stored for the test character: roster, queue, character, ranks, mark.
create function pg_temp.stored() returns text language sql as $$ select concat_ws(' ',
  (select count(*) from public.armory_members where character_slug='hide-first'), (select count(*) from public.armory_queue where slug='hide-first'),
  (select count(*) from public.armory_characters where slug='hide-first'), (select count(*) from public.armory_rank_snapshots where slug='hide-first'),
  (select count(*) from public.armory_hides where slug='hide-first')) $$;
-- The rows of the test character again, and its mark or not.
create table public.test_c as select * from public.armory_characters where slug='hide-first';
create table public.test_m as select * from public.armory_members where character_slug='hide-first';
create table public.test_r as select * from public.armory_rank_snapshots where slug='hide-first';
create function public.test_again(marked boolean, pause text) returns void language plpgsql as $$ declare cols text; begin
  delete from public.test_pause; delete from public.armory_hides where slug='hide-first';
  select string_agg(quote_ident(attname), ',') into cols from pg_attribute
    where attrelid='public.armory_characters'::regclass and attnum > 0 and not attisdropped and attgenerated = '';
  execute format('insert into public.armory_characters(%1$s) select %1$s from public.test_c on conflict do nothing', cols);
  insert into public.armory_members select * from public.test_m on conflict do nothing;
  insert into public.armory_rank_snapshots select * from public.test_r on conflict do nothing;
  insert into public.armory_queue(region,kind,slug,source) values ('us','character','hide-first','players') on conflict do nothing;
  if marked then insert into public.armory_hides(region,slug) values ('us','hide-first'); end if;
  if pause is not null then insert into public.test_pause values (pause); end if;
end $$;

-- For the two undo tests. Either the undo stops or the hide fails: a saved mark never keeps rows that nothing cleans up.
create function pg_temp.undo_result(undone text, hidden text) returns void language plpgsql as $$ begin
  if to_regprocedure('public.armory_purge_hidden()') is null and pg_temp.stored() not in ('1 1 1 1 0', '0 0 0 0 1') then
    raise exception 'FAIL: the undo is saved and left rows of a hidden character: % (undo: %, hide: %)', pg_temp.stored(), undone, hidden;
  end if;
  if undone <> '' or hidden not like '%lock timeout%' then raise exception 'FAIL: undo: %, hide: %', undone, hidden; end if;
end $$;
create table public.test_holds as select * from (values
  ('select 1 from public.armory_queue where slug=''hide-first'' for update'),
  ('select 1 from public.armory_members where character_slug=''hide-first'' for update')) h(hold);

-- TEST unhide-before: the hide is being taken back, not committed yet, when the cleanup runs. It leaves every row.
select public.test_again(true, null);
begin;
delete from public.armory_hides where region='us' and slug='hide-first';
do $$ declare n integer; begin
  select t.n into n from dblink('b','select public.armory_purge_hidden()') t(n integer);
  if n <> 0 then raise exception 'FAIL: the cleanup deleted % rows of a character whose hide was taken back', n; end if;
end $$;
commit;
do $$ begin if pg_temp.stored() <> '1 1 1 1 0' then raise exception 'FAIL: %', pg_temp.stored(); end if; end $$;

-- TEST unhide-during: the cleanup, or a second hide, is deleting from each table when the hide is taken back. That has to
-- wait, so no row of a character that is shown again is deleted.
do $$ declare call text; tab text; begin
  foreach call in array array['select public.armory_purge_hidden()::text', 'select public.armory_hide(''us'',''hide-first'')::text'] loop
    foreach tab in array array['armory_members','armory_queue','armory_characters'] loop
      perform pg_advisory_lock(2353);
      perform * from dblink('d', format('select public.test_again(true, %L)::text', tab)) t(a text);
      perform dblink_send_query('b', call);
      perform pg_temp.until('b', true);
      begin
        perform dblink_exec('c', $q$do $d$ begin perform set_config('lock_timeout','300ms',true);
          delete from public.armory_hides where region='us' and slug='hide-first'; end $d$ $q$);
        perform pg_advisory_unlock(2353);
        raise exception 'FAIL: the hide was taken back while % was deleting from %', call, tab;
      exception when others then
        if sqlerrm not like '%lock timeout%' then raise; end if;
      end;
      perform pg_advisory_unlock(2353);
      if pg_temp.answer('b') <> '' then raise exception 'FAIL: the delete failed'; end if;
      -- Free again: now it can be taken back.
      perform dblink_exec('c', $q$delete from public.armory_hides where region='us' and slug='hide-first'$q$);
      if pg_temp.stored() <> '0 0 0 0 0' then raise exception 'FAIL: %', pg_temp.stored(); end if;
    end loop;
  end loop;
end $$;

-- TEST undo-between: no rank copy runs. Another session holds the queue row or the roster row, and a hide arrives after
-- the undo looked for leftover rows and before it drops the cleanup.
do $$ declare hold text; undone text; hidden text; begin
  for hold in select h.hold from public.test_holds h loop
    perform * from dblink('d', 'select public.test_again(false, ''undo'')::text') t(a text);
    perform dblink_exec('d', 'begin'); perform * from dblink('d', hold) t(a integer);
    perform pg_advisory_lock(2353);
    perform dblink_send_query('b', current_setting('test.undo'));
    perform pg_temp.until('b', true);
    perform dblink_send_query('c', 'select public.armory_hide(''us'',''hide-first'')::text');
    -- The hide is done, or waits for the undo.
    for i in 1..60 loop exit when dblink_is_busy('c') = 0; perform pg_sleep(0.025); end loop;
    perform pg_advisory_unlock(2353);
    undone := pg_temp.answer('b'); hidden := pg_temp.answer('c');
    perform dblink_exec('d', 'commit');
    perform pg_temp.undo_result(undone, hidden);
    perform * from dblink('d', 'select public.test_again(false, null)::text') t(a text);
    perform dblink_exec('d', current_setting('test.redo'));
  end loop;
end $$;

-- TEST undo-waiting: the hide has started and waits for its turn when the undo runs, and goes on after the undo is saved.
do $$ declare hold text; undone text; hidden text; begin
  for hold in select h.hold from public.test_holds h loop
    perform * from dblink('d', 'select public.test_again(false, null)::text') t(a text);
    perform dblink_exec('d', current_setting('test.redo'));
    perform dblink_exec('d', 'begin'); perform * from dblink('d', hold) t(a integer);
    perform dblink_exec('b', 'begin'); perform * from dblink('b', 'select pg_advisory_xact_lock(71409120000)::text') t(a text);
    perform dblink_send_query('c', 'select public.armory_hide(''us'',''hide-first'')::text');
    perform pg_temp.until('c', true);
    perform dblink_send_query('b', current_setting('test.undo'));
    undone := pg_temp.answer('b'); hidden := pg_temp.answer('c');
    perform dblink_exec('d', 'commit');
    perform pg_temp.undo_result(undone, hidden);
  end loop;
end $$;

drop event trigger test_pause_ddl;
select dblink_disconnect(s) from unnest(array['b','c','d']) s;
