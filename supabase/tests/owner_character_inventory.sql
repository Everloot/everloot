-- Disposable local database only, with all migrations applied. Synthetic records roll back at the end.
begin;

insert into public.users (id, name, email) values
  ('00000000-0000-4000-8000-0000000000a8', 'Ilyra', 'ilyra@users.everloot.invalid'),
  ('00000000-0000-4000-8000-0000000000b8', 'Sanna', 'sanna@users.everloot.invalid');
insert into public.character_links (id, user_id, link_key, ruleset, realm_key, name_key, realm, name, race, class, faction, level, completion_ref) values
  ('30000000-0000-4000-8000-000000000081', '00000000-0000-4000-8000-0000000000a8', repeat('a', 64), 'forever', 'forever pioneer', 'ilyra', 'Forever Pioneer', 'Ilyra', 'Gnome', 'MAGE', 'Alliance', 60, repeat('b', 64)),
  ('30000000-0000-4000-8000-000000000082', '00000000-0000-4000-8000-0000000000b8', repeat('c', 64), 'forever', 'forever', 'ilyra', 'Forever', 'Ilyra', 'Gnome', 'MAGE', 'Alliance', 60, repeat('d', 64));

create function pg_temp.check_it(ok boolean, label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %', label; end if; end $$;

do $$
declare caller text;
begin
  perform pg_temp.check_it((select relrowsecurity from pg_class where oid = 'public.character_inventory_grants'::regclass), 'grants use row-level security');
  perform pg_temp.check_it((select relrowsecurity from pg_class where oid = 'public.character_inventory_locations'::regclass), 'counts use row-level security');
  foreach caller in array array['anon', 'authenticated', 'service_role'] loop
    perform pg_temp.check_it(not has_table_privilege(caller, 'public.character_inventory_grants', 'select,insert,update,delete'), caller || ' cannot access grants directly');
    perform pg_temp.check_it(not has_table_privilege(caller, 'public.character_inventory_locations', 'select,insert,update,delete'), caller || ' cannot access counts directly');
    perform pg_temp.check_it(has_function_privilege(caller, 'public.set_character_inventory_consent(uuid,uuid,boolean)', 'execute') = (caller = 'service_role'), caller || ' consent RPC privilege');
    perform pg_temp.check_it(has_function_privilege(caller, 'public.own_character_inventory(uuid,uuid)', 'execute') = (caller = 'service_role'), caller || ' owner read RPC privilege');
    perform pg_temp.check_it(has_function_privilege(caller, 'public.exchange_character_inventory(uuid,text,text,text,text,timestamptz,jsonb)', 'execute') = (caller = 'service_role'), caller || ' exchange RPC privilege');
  end loop;
end $$;

set local role service_role;
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000000a8';
  b constant uuid := '00000000-0000-4000-8000-0000000000b8';
  l constant uuid := '30000000-0000-4000-8000-000000000081';
  ref constant text := repeat('b', 64);
  grant_at timestamptz;
  new_grant_at timestamptz;
  captured_at timestamptz;
  bags jsonb;
  bank jsonb;
  answer jsonb;
begin
  answer := public.exchange_character_inventory(a, 'forever', 'forever-pioneer', 'Ilyra', ref, null, null);
  perform pg_temp.check_it(answer = '{"grantedAt":null}', 'preflight starts off');
  perform pg_temp.check_it(public.own_character_inventory(a,l) = '{"grantedAt":null,"locations":[]}', 'owner sees disabled stock');
  perform pg_temp.check_it(public.set_character_inventory_consent(b,l,true) = 'not_found', 'another account cannot grant');
  perform pg_temp.check_it(public.set_character_inventory_consent(a,l,true) = 'done', 'owner grants');
  answer := public.exchange_character_inventory(a, 'forever', 'forever-pioneer', 'Ilyra', ref, null, null);
  grant_at := (answer ->> 'grantedAt')::timestamptz;
  perform pg_temp.check_it(grant_at is not null, 'preflight has a grant');
  perform pg_temp.check_it(public.own_character_inventory(a,l) -> 'locations' = '[]', 'no capture yet is distinguishable');
  perform pg_temp.check_it(public.set_character_inventory_consent(a,l,true) = 'done', 'repeated grant is harmless');
  perform pg_temp.check_it((public.own_character_inventory(a,l) ->> 'grantedAt')::timestamptz = grant_at, 'repeated grant preserves its epoch');
  perform pg_temp.check_it(public.own_character_inventory(b,l) is null, 'other account has no stock');

  captured_at := grant_at + interval '2 seconds';
  bags := jsonb_build_array(jsonb_build_object('location', 'bags', 'capturedAt', captured_at,
    'items', '[{"itemId":159,"count":2,"sender":"ignored"}]'::jsonb, 'position', 'ignored'));
  bank := jsonb_build_array(jsonb_build_object('location', 'bank', 'capturedAt', captured_at + interval '1 second',
    'items', '[]'::jsonb));
  perform pg_temp.check_it(public.exchange_character_inventory(b, 'forever', 'Forever Pioneer', 'Ilyra', ref, grant_at, bags) = '{"grantedAt":null}', 'other account cannot exchange');
  perform pg_temp.check_it(public.exchange_character_inventory(a, 'forever', 'Forever', 'Ilyra', ref, grant_at, bags) = '{"grantedAt":null}', 'wrong realm cannot exchange');
  perform pg_temp.check_it(public.exchange_character_inventory(a, 'forever', 'Forever Pioneer', 'Ilyra', repeat('e', 64), grant_at, bags) = '{"grantedAt":null}', 'wrong character completion reference cannot exchange');
  perform pg_temp.check_it(public.exchange_character_inventory(a, 'forever', 'Forever Pioneer', 'Ilyra', ref, null, bags) = '{"grantedAt":null}', 'write requires the grant token');

  answer := public.exchange_character_inventory(a, 'forever', 'Forever Pioneer', 'Ilyra', ref, grant_at, bags);
  perform pg_temp.check_it(answer #>> '{outcomes,bags}' = 'stored', 'first stock stored');
  answer := public.own_character_inventory(a,l);
  perform pg_temp.check_it(jsonb_array_length(answer -> 'locations') = 1, 'unopened bank absent');
  perform pg_temp.check_it(answer #> '{locations,0,items}' = '[{"itemId":159,"count":2}]', 'stored rows allow only item ID and count');
  perform pg_temp.check_it(not ((answer #> '{locations,0}') ? 'position'), 'location metadata excluded');
  answer := public.exchange_character_inventory(a, 'forever', 'Forever Pioneer', 'Ilyra', ref, grant_at, bags);
  perform pg_temp.check_it(answer #>> '{outcomes,bags}' = 'duplicate', 'identical retry deduplicated');
  answer := public.exchange_character_inventory(a, 'forever', 'Forever Pioneer', 'Ilyra', ref, grant_at,
    jsonb_set(bags, '{0,items,0,count}', '999'));
  perform pg_temp.check_it(answer #>> '{outcomes,bags}' = 'older', 'equal timestamp cannot overwrite');
  answer := public.exchange_character_inventory(a, 'forever', 'Forever Pioneer', 'Ilyra', ref, grant_at,
    jsonb_set(bags, '{0,capturedAt}', to_jsonb(captured_at - interval '1 second')));
  perform pg_temp.check_it(answer #>> '{outcomes,bags}' = 'older', 'older capture cannot overwrite');
  answer := public.exchange_character_inventory(a, 'forever', 'Forever Pioneer', 'Ilyra', ref, grant_at, bank);
  perform pg_temp.check_it(answer #>> '{outcomes,bank}' = 'stored', 'observed empty bank stored separately');
  answer := public.own_character_inventory(a,l);
  perform pg_temp.check_it(answer #> '{locations,0,items}' = '[{"itemId":159,"count":2}]', 'bank does not change bags');
  perform pg_temp.check_it(answer #> '{locations,1,items}' = '[]', 'observed empty bank is present');

  begin
    perform public.exchange_character_inventory(a, 'forever', 'Forever Pioneer', 'Ilyra', ref, grant_at,
      jsonb_set(bags, '{0,capturedAt}', to_jsonb(captured_at + interval '3 seconds'))
        || jsonb_set(bank, '{0,location}', '"mail"'));
    raise exception 'A request with mail was accepted';
  exception when raise_exception then
    if sqlerrm is distinct from 'Invalid inventory capture' then raise; end if;
  end;
  perform pg_temp.check_it((public.own_character_inventory(a,l) #>> '{locations,0,capturedAt}')::timestamptz = captured_at,
    'request with mail is rejected atomically');

  perform pg_temp.check_it(public.set_character_inventory_consent(a,l,false) = 'done', 'owner revokes');
  perform pg_temp.check_it(public.own_character_inventory(a,l) = '{"grantedAt":null,"locations":[]}', 'withdrawal deletes all counts');
  perform pg_temp.check_it(public.set_character_inventory_consent(a,l,true) = 'done', 'owner regrants');
  new_grant_at := (public.own_character_inventory(a,l) ->> 'grantedAt')::timestamptz;
  perform pg_temp.check_it(new_grant_at > grant_at, 'recreated grant has a later epoch');
  perform pg_temp.check_it(public.exchange_character_inventory(a, 'forever', 'Forever Pioneer', 'Ilyra', ref, grant_at, bags) = '{"grantedAt":null}', 'old queued capture cannot use new grant');
  perform pg_temp.check_it(public.own_character_inventory(a,l) -> 'locations' = '[]', 'old grant cannot restore data');
  answer := public.exchange_character_inventory(a, 'forever', 'Forever Pioneer', 'Ilyra', ref, new_grant_at,
    jsonb_set(bags, '{0,capturedAt}', to_jsonb(new_grant_at + interval '2 seconds')));
  perform pg_temp.check_it(answer #>> '{outcomes,bags}' = 'stored', 'new epoch accepts a new capture');
end $$;

reset role;
-- Simulate a database clock moving backwards, which also makes the same-millisecond case deterministic.
insert into public.character_inventory_grants (link_id, granted_at)
  values ('30000000-0000-4000-8000-000000000082', date_trunc('milliseconds', clock_timestamp()) + interval '5 minutes');
set local role service_role;
do $$
declare
  b constant uuid := '00000000-0000-4000-8000-0000000000b8';
  l constant uuid := '30000000-0000-4000-8000-000000000082';
  old_epoch timestamptz;
begin
  old_epoch := (public.own_character_inventory(b,l) ->> 'grantedAt')::timestamptz;
  perform pg_temp.check_it(public.set_character_inventory_consent(b,l,false) = 'done', 'owner revokes the grant');
  perform pg_temp.check_it(public.set_character_inventory_consent(b,l,true) = 'done', 'owner restores the grant');
  perform pg_temp.check_it((public.own_character_inventory(b,l) ->> 'grantedAt')::timestamptz > old_epoch,
    'the grant epoch advances even if the database clock has not');
end $$;

reset role;
update public.character_links set status = 'frozen' where id = '30000000-0000-4000-8000-000000000081';
set local role service_role;
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000000a8';
  l constant uuid := '30000000-0000-4000-8000-000000000081';
begin
  perform pg_temp.check_it(public.own_character_inventory(a,l) is null, 'frozen link hides owner stock');
  perform pg_temp.check_it(public.set_character_inventory_consent(a,l,true) = 'frozen', 'frozen link cannot grant');
  perform pg_temp.check_it(public.set_character_inventory_consent(a,l,false) = 'done', 'frozen owner can revoke and delete stock');
  perform pg_temp.check_it(public.exchange_character_inventory(a, 'forever', 'Forever Pioneer', 'Ilyra', repeat('b', 64), null, null) = '{"grantedAt":null}', 'frozen preflight has no grant');
end $$;
reset role;
delete from public.character_links where id = '30000000-0000-4000-8000-000000000081';
select pg_temp.check_it(not exists (select 1 from public.character_inventory_grants where link_id = '30000000-0000-4000-8000-000000000081'), 'unlink deletes grant');
select pg_temp.check_it(not exists (select 1 from public.character_inventory_locations where link_id = '30000000-0000-4000-8000-000000000081'), 'unlink deletes counts');
rollback;
