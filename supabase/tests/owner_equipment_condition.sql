-- Run against a disposable database with the repository migrations applied.
begin;

insert into public.users (id, name, email) values
  ('00000000-0000-4000-8000-0000000000e1', 'Ilyra', 'ilyra-condition@users.everloot.invalid'),
  ('00000000-0000-4000-8000-0000000000e2', 'Sanna', 'sanna-condition@users.everloot.invalid');
insert into public.character_links (id, user_id, link_key, ruleset, realm_key, name_key, realm, name, race, class, faction, level, completion_ref)
values ('30000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e1', repeat('e', 64), 'forever',
  'forever pioneer', 'ilyra', 'Forever Pioneer', 'Ilyra', 'Gnome', 'MAGE', 'Alliance', 60, repeat('f', 64));
insert into public.character_visibility (link_id, page_public, show_gear, show_raids)
values ('30000000-0000-4000-8000-0000000000e1', true, true, true)
on conflict (link_id) do update set page_public = true, show_gear = true, show_raids = true;

create function pg_temp.assert_condition(ok boolean, label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %', label; end if; end $$;

set local role service_role;
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000000e1';
  b constant uuid := '00000000-0000-4000-8000-0000000000e2';
  l constant uuid := '30000000-0000-4000-8000-0000000000e1';
  ref constant text := repeat('e', 64);
  category_name constant text := 'equipment_condition';
  capture jsonb;
  older jsonb;
  slots jsonb;
  raids jsonb;
begin
  select jsonb_agg(jsonb_build_object('slot', n) || case when n = 1 then
    '{"itemId":1234,"current":0,"maximum":35,"link":"private"}'::jsonb else '{}'::jsonb end order by n)
  into slots from generate_series(0, 19) n;
  capture := jsonb_build_array(jsonb_build_object('category', category_name, 'captured_at', now() + interval '1 second',
    'completion_ref', repeat('f', 64), 'data', jsonb_build_object('slots', slots)));
  older := jsonb_set(capture, '{0,captured_at}', to_jsonb(now() - interval '1 second'));
  perform pg_temp.assert_condition((select outcome = 'no_consent' from public.sync_character_facts(a,'forever','Forever Pioneer','Ilyra','MAGE',ref,capture)), 'starts off');
  perform pg_temp.assert_condition(public.set_sync_consent(b,l,category_name,true) = 'not_found', 'grant requires owner');
  perform pg_temp.assert_condition(public.set_sync_consent(a,l,category_name,true) is null, 'grant succeeds');
  perform pg_temp.assert_condition((select outcome = 'no_consent' from public.sync_character_facts(a,'forever','Forever Pioneer','Ilyra','MAGE',ref,older)), 'old capture cannot satisfy grant');
  perform pg_temp.assert_condition((select outcome = 'no_consent' from public.sync_character_facts(a,'forever','Forever Pioneer','Ilyra','MAGE',ref,
    jsonb_set(capture, '{0,completion_ref}', to_jsonb(repeat('a', 64))))), 'same display identity from another save cannot sync condition');
  perform pg_temp.assert_condition((select outcome = 'not_linked' from public.sync_character_facts(b,'forever','Forever Pioneer','Ilyra','MAGE',ref,capture)), 'write requires owner');
  perform pg_temp.assert_condition((select outcome = 'stored' from public.sync_character_facts(a,'forever','Forever Pioneer','Ilyra','MAGE',ref,capture)), 'owner capture stored');
  perform pg_temp.assert_condition((select outcome = 'duplicate' from public.sync_character_facts(a,'forever','Forever Pioneer','Ilyra','MAGE',ref,capture)), 'retry is a duplicate');
  perform pg_temp.assert_condition((select consented and data #> '{slots,1}' = '{"slot":1,"itemId":1234,"current":0,"maximum":35}'::jsonb
    from public.own_character_facts(a,l) where category = category_name), 'owner reads zero durability and no raw link');
  perform pg_temp.assert_condition(not exists (select from public.own_character_facts(b,l)), 'another account cannot read');
  perform pg_temp.assert_condition(not exists (select from public.public_character_facts('forever','forever-pioneer','Ilyra') where category = category_name), 'public gear switch cannot expose condition');
  perform pg_temp.assert_condition(public.set_sync_consent(a,l,category_name,false) is null, 'owner withdraws');
  perform pg_temp.assert_condition((select not consented and data is null from public.own_character_facts(a,l) where category = category_name), 'withdrawal removes stored condition');
  raids := jsonb_build_array(jsonb_build_object('category', 'raids', 'captured_at', now(), 'completion_ref', repeat('f', 64),
    'data', '{"lockouts":[{"instance":"Molten Core","killed":1,"total":1,"bosses":[{"name":"Ragnaros","killed":true}]}]}'::jsonb));
  perform pg_temp.assert_condition(public.set_sync_consent(a,l,'raids',true) is null, 'owner grants raids');
  perform pg_temp.assert_condition((select outcome = 'stored' from public.sync_character_facts(a,'forever','Forever Pioneer','Ilyra','MAGE',ref,raids)), 'owner raid stored');
  perform pg_temp.assert_condition((select (data #> '{lockouts,0}') ? 'bosses' from public.own_character_facts(a,l) where category = 'raids'), 'owners see detailed boss flags');
  perform pg_temp.assert_condition((select (data #> '{lockouts,0}') = '{"instance":"Molten Core","killed":1,"total":1}'::jsonb
    from public.public_character_facts('forever','Forever Pioneer','Ilyra') where category = 'raids'), 'public raid facts contain only the previous summary');
end $$;

rollback;
