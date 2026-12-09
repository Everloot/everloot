-- Disposable local database only, with all migrations applied. Synthetic records roll back at the end.
begin;

insert into public.users (id, name, email) values
  ('00000000-0000-4000-8000-0000000000a9', 'Ilyra', 'combat-ilyra@users.everloot.invalid'),
  ('00000000-0000-4000-8000-0000000000b9', 'Sanna', 'combat-sanna@users.everloot.invalid');
insert into public.character_links (id, user_id, link_key, ruleset, realm_key, name_key, realm, name, race, class, faction, level, completion_ref) values
  ('30000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-0000000000a9', repeat('a',64), 'forever', 'forever pioneer', 'ilyra', 'Forever Pioneer', 'Ilyra', 'Gnome', 'MAGE', 'Alliance', 60, repeat('b',64)),
  ('30000000-0000-4000-8000-000000000092', '00000000-0000-4000-8000-0000000000b9', repeat('c',64), 'forever', 'forever', 'ilyra', 'Forever', 'Ilyra', 'Gnome', 'MAGE', 'Alliance', 60, repeat('d',64));

create function pg_temp.check_history(ok boolean, label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %', label; end if; end $$;

do $$
declare caller text; endpoint text; relation text;
begin
  foreach relation in array array['public.character_combat_history', 'public.character_combat_history_settings'] loop
    perform pg_temp.check_history((select relrowsecurity from pg_class where oid = relation::regclass), relation || ' uses RLS');
    foreach caller in array array['anon', 'authenticated', 'service_role'] loop
      perform pg_temp.check_history(not has_table_privilege(caller, relation, 'select,insert,update,delete'), caller || ' cannot access ' || relation);
    end loop;
  end loop;
  foreach caller in array array['anon', 'authenticated', 'service_role'] loop
    foreach endpoint in array array['find_owner_combat_history(uuid,text,text,text,text)',
      'own_character_combat_history(uuid,uuid,timestamptz,text)', 'set_owner_combat_history(uuid,uuid,boolean,boolean)',
      'append_owner_combat_history(uuid,uuid,text,integer,jsonb)'] loop
      perform pg_temp.check_history(has_function_privilege(caller, 'public.' || endpoint, 'execute') = (caller = 'service_role'), caller || ' execution of ' || endpoint);
    end loop;
    perform pg_temp.check_history(not has_function_privilege(caller, 'public.combat_history_state(uuid)', 'execute'), caller || ' cannot call the state helper');
  end loop;
end $$;

set local role service_role;
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000000a9';
  b constant uuid := '00000000-0000-4000-8000-0000000000b9';
  link constant uuid := '30000000-0000-4000-8000-000000000091';
  ref constant text := repeat('b',64);
  at_time constant timestamptz := date_trunc('milliseconds', clock_timestamp() - interval '1 day');
  spell constant jsonb := '{"spellId":0,"damage":42,"healing":0,"casts":1,"interrupts":0,"dispels":0}';
  boss constant jsonb := jsonb_build_object('sourceId', repeat('a',64), 'kind', 'boss', 'observedAt', at_time,
    'encounterId', 17, 'elapsedMs', 42, 'outcome', 'success', 'damage', 42, 'spells', jsonb_build_array(spell));
  arena constant jsonb := jsonb_build_object('sourceId', repeat('b',64), 'kind', 'arena', 'observedAt', at_time,
    'mapId', 1377, 'outcome', 'win', 'damageTaken', null);
  kill constant jsonb := jsonb_build_object('sourceId', repeat('c',64), 'kind', 'world-pvp-kill', 'observedAt', at_time,
    'mapId', 0, 'killingBlows', 1);
  more jsonb;
  answer jsonb;
  cutoff timestamptz;
  changed_at timestamptz;
begin
  answer := public.find_owner_combat_history(a, 'forever', 'Forever-Pioneer', 'Ilyra', ref);
  perform pg_temp.check_history(answer = jsonb_build_object('linkId', link, 'enabled', true, 'revision', 1, 'acceptAfter', null), 'default-on discovery through normalized linked identity');
  perform pg_temp.check_history(public.find_owner_combat_history(a, 'forever', 'Forever', 'Ilyra', ref) is null, 'same name in the wrong realm is hidden');
  perform pg_temp.check_history(public.find_owner_combat_history(b, 'forever', 'Forever-Pioneer', 'Ilyra', ref) is null, 'other account cannot discover');
  perform pg_temp.check_history(public.own_character_combat_history(b, link, null, null) is null, 'other account cannot read');
  perform pg_temp.check_history(public.set_owner_combat_history(b, link, false, true) is null, 'other account cannot pause or clear');
  perform pg_temp.check_history(public.append_owner_combat_history(b, link, ref, 1, jsonb_build_array(boss)) is null, 'other account cannot append');
  perform pg_temp.check_history(public.append_owner_combat_history(a, link, repeat('d',64), 1, jsonb_build_array(boss)) is null, 'owner cannot append with the wrong source');

  answer := public.append_owner_combat_history(a, link, ref, 1, jsonb_build_array(arena, boss, kill));
  perform pg_temp.check_history(answer = '{"stored":3,"duplicate":0,"older":0}', 'three kinds append');
  answer := public.append_owner_combat_history(a, link, ref, 1, jsonb_build_array(boss || '{"damage":900}'));
  perform pg_temp.check_history(answer = '{"stored":0,"duplicate":1,"older":0}', 'same source retries without overwriting');
  answer := public.own_character_combat_history(a, link, null, null);
  perform pg_temp.check_history(answer -> 'entries' = jsonb_build_array(kill, arena, boss), 'read preserves summaries and stable tie order');

  begin
    perform public.append_owner_combat_history(a, link, ref, 1,
      jsonb_build_array(boss || jsonb_build_object('sourceId', repeat('d',64)), kill || '{"targetName":"someone else"}'));
    raise exception 'A named opponent was accepted';
  exception when raise_exception then
    if sqlerrm is distinct from 'Invalid combat history summary' then raise; end if;
  end;
  begin
    perform public.append_owner_combat_history(a, link, ref, 1,
      jsonb_build_array(boss || jsonb_build_object('spells', jsonb_build_array(spell || '{"targetGuid":"Player-1234"}'))));
    raise exception 'A named spell target was accepted';
  exception when raise_exception then
    if sqlerrm is distinct from 'Invalid combat spell' then raise; end if;
  end;
  begin
    perform public.append_owner_combat_history(a, link, ref, 1, jsonb_build_array(boss || '{"deaths":"7"}'));
    raise exception 'A string count was accepted';
  exception when raise_exception then
    if sqlerrm is distinct from 'Invalid combat count' then raise; end if;
  end;
  begin
    perform public.append_owner_combat_history(a, link, ref, 1, jsonb_build_array(boss || '{"observedAt":"2090-01-01T00:00:00Z"}'));
    raise exception 'A future date was accepted';
  exception when raise_exception then
    if sqlerrm is distinct from 'Invalid combat history time' then raise; end if;
  end;
  perform pg_temp.check_history(jsonb_array_length(public.own_character_combat_history(a, link, null, null) -> 'entries') = 3, 'rejected batch wrote nothing');

  select jsonb_agg(boss || jsonb_build_object('sourceId', lpad(to_hex(id), 64, '0'))) into more from generate_series(1,25) id;
  perform pg_temp.check_history(public.append_owner_combat_history(a, link, ref, 1, more) ->> 'stored' = '25', 'stores a full batch');
  answer := public.own_character_combat_history(a, link, null, null);
  perform pg_temp.check_history(jsonb_array_length(answer -> 'entries') = 26, 'one extra row detects a next page');
  answer := public.own_character_combat_history(a, link, (answer #>> '{entries,24,observedAt}')::timestamptz, answer #>> '{entries,24,sourceId}');
  perform pg_temp.check_history(jsonb_array_length(answer -> 'entries') = 3 and answer #>> '{entries,0,sourceId}' = lpad('3',64,'0'), 'strict cursor avoids repetitions and gaps at a tied time');

  answer := public.set_owner_combat_history(a, link, false, false);
  perform pg_temp.check_history(answer ->> 'enabled' = 'false' and answer ->> 'revision' = '2', 'pause changes settings revision');
  perform pg_temp.check_history(public.set_owner_combat_history(a, link, false, false) = answer, 'repeated pause keeps its epoch');
  perform pg_temp.check_history(public.append_owner_combat_history(a, link, ref, 2, jsonb_build_array(boss)) = '"conflict"', 'pause blocks even a fresh revision');
  perform pg_temp.check_history(jsonb_array_length(public.own_character_combat_history(a, link, null, null) -> 'entries') = 26, 'pause preserves earlier history');
  answer := public.set_owner_combat_history(a, link, true, false);
  perform pg_temp.check_history(answer ->> 'enabled' = 'true' and answer ->> 'revision' = '3', 'resume starts a new epoch');
  perform pg_temp.check_history(public.append_owner_combat_history(a, link, ref, 1, jsonb_build_array(boss)) = '"conflict"', 'old preflight remains invalid after resume');
  perform pg_temp.check_history(public.append_owner_combat_history(a, link, ref, 3, jsonb_build_array(boss)) ->> 'older' = '1', 'refreshed preflight cannot backfill the pause window');

  answer := public.set_owner_combat_history(a, link, null, true);
  cutoff := (answer ->> 'acceptAfter')::timestamptz;
  perform pg_temp.check_history(answer ->> 'enabled' = 'true' and answer ->> 'revision' = '4' and cutoff is not null, 'clear keeps enabled and changes epoch');
  perform pg_temp.check_history(public.own_character_combat_history(a, link, null, null) -> 'entries' = '[]', 'clear deletes all three kinds');
  perform pg_temp.check_history(public.append_owner_combat_history(a, link, ref, 3, jsonb_build_array(boss)) = '"conflict"', 'clear rejects in-flight preflight revision');
  perform pg_temp.check_history(public.append_owner_combat_history(a, link, ref, 4, jsonb_build_array(boss)) ->> 'older' = '1', 'clear rejects the same file after refreshing revision');
  perform pg_sleep(0.010);
  changed_at := date_trunc('milliseconds', clock_timestamp());
  answer := public.append_owner_combat_history(a, link, ref, 4,
    jsonb_build_array(kill || jsonb_build_object('observedAt', changed_at)));
  perform pg_temp.check_history(answer ->> 'stored' = '1', 'new events after clear are accepted');
end $$;

reset role;
update public.character_links set completion_ref = repeat('f',64) where id = '30000000-0000-4000-8000-000000000091';
set local role service_role;
select pg_temp.check_history(public.find_owner_combat_history('00000000-0000-4000-8000-0000000000a9',
  'forever', 'Forever Pioneer', 'Ilyra', repeat('b',64)) is null, 'a rotated source cannot rediscover');
select pg_temp.check_history(public.append_owner_combat_history('00000000-0000-4000-8000-0000000000a9',
  '30000000-0000-4000-8000-000000000091', repeat('b',64), 4, '[]') is null, 'a rotated source cannot write to the old link');
reset role;
update public.character_links set status = 'frozen' where id = '30000000-0000-4000-8000-000000000091';
set local role service_role;
select pg_temp.check_history(public.own_character_combat_history('00000000-0000-4000-8000-0000000000a9',
  '30000000-0000-4000-8000-000000000091', null, null) is null, 'frozen link cannot read summaries');
select pg_temp.check_history(public.set_owner_combat_history('00000000-0000-4000-8000-0000000000a9',
  '30000000-0000-4000-8000-000000000091', true, false) = '"conflict"', 'frozen link cannot be enabled');
select pg_temp.check_history(public.set_owner_combat_history('00000000-0000-4000-8000-0000000000a9',
  '30000000-0000-4000-8000-000000000091', false, true) ->> 'enabled' = 'false', 'frozen link owner can pause and erase history');
reset role;
delete from public.character_links where id = '30000000-0000-4000-8000-000000000091';
select pg_temp.check_history(not exists (select 1 from public.character_combat_history_settings), 'unlink cascades its settings');

rollback;
