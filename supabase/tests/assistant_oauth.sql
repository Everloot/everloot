-- Disposable local database only. The identities and connection grants roll back.
begin;

insert into public.users (id, name, email) values
  ('00000000-0000-4000-8000-00000000aa01', 'Ilyra', 'assistant-a@users.everloot.invalid'),
  ('00000000-0000-4000-8000-00000000aa02', 'Sanna', 'assistant-b@users.everloot.invalid');
insert into public.character_links (id, user_id, link_key, ruleset, realm_key, name_key, realm, name, race, class, faction, level, completion_ref)
values ('30000000-0000-4000-8000-00000000aa01', '00000000-0000-4000-8000-00000000aa01', repeat('a',64),
  'forever', 'forever pioneer', 'ilyra', 'Forever Pioneer', 'Ilyra', 'Gnome', 'MAGE', 'Alliance', 60, repeat('b',64));

create function pg_temp.check_it(ok boolean, label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %', label; end if; end $$;

select pg_temp.check_it(not has_table_privilege('anon', 'public.assistant_oauth_grants', 'select'), 'anonymous cannot read grants');
select pg_temp.check_it(not has_function_privilege('authenticated',
  'public.exchange_assistant_grant(uuid,text,text,text,uuid,text,text,text)', 'execute'), 'a browser session cannot use issuance RPC directly');
select pg_temp.check_it(not has_function_privilege('anon', 'public.approve_assistant_access(uuid,uuid,uuid,text,text,text,text[])', 'execute')
  and not has_function_privilege('authenticated', 'public.assistant_characters(uuid)', 'execute'), 'browsers cannot approve or list directly');

set local role service_role;
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000aa01';
  b constant uuid := '00000000-0000-4000-8000-00000000aa02';
  l constant uuid := '30000000-0000-4000-8000-00000000aa01';
  resource constant text := 'https://everloot.app/mcp/character';
  client uuid;
  grant_id uuid;
  issued jsonb;
begin
  insert into public.assistant_oauth_clients (redirect_uri, auth_method) values ('https://claude.ai/api/mcp/auth_callback', 'none') returning id into client;
  perform pg_temp.check_it(not public.approve_assistant_grant(client,a,l,resource,'code1','challenge'), 'approval needs a private stock grant');
  perform pg_temp.check_it(public.set_character_inventory_consent(a,l,true) = 'done', 'owner enables private stock');
  perform pg_temp.check_it(not public.approve_assistant_grant(client,b,l,resource,'code1','challenge'), 'another account cannot approve this character');
  perform pg_temp.check_it((select count(*) from public.assistant_stock_characters(a)) = 1
    and (select count(*) from public.assistant_stock_characters(b)) = 0, 'the chooser shows eligible characters of the signed-in account');
  perform pg_temp.check_it(public.approve_assistant_grant(client,a,l,resource,'code1','challenge'), 'owner can approve a client');
  perform pg_temp.check_it(public.exchange_assistant_grant(client,resource,'code1','wrong',null,null,'at1','rt1') is null,
    'wrong PKCE verifier cannot consume the code');
  perform pg_temp.check_it(public.exchange_assistant_grant(client,'https://other.test/mcp','code1','challenge',null,null,'at1','rt1') is null,
    'the code cannot issue a credential for another resource');
  issued := public.exchange_assistant_grant(client,resource,'code1','challenge',null,null,'at1','rt1');
  grant_id := (issued ->> 'id')::uuid;
  perform pg_temp.check_it(grant_id is not null and (issued ->> 'expires_in')::int = 3600,
    'the right code issues credentials with a one-hour lifetime');
  perform pg_temp.check_it(public.exchange_assistant_grant(client,resource,'code1','challenge',null,null,'bad','bad') is null,
    'the code can be used only once');
  perform pg_temp.check_it((public.exchange_assistant_grant(client,resource,null,null,grant_id,'rt1','at2','rt2') ->> 'id')::uuid = grant_id,
    'refresh rotates both tokens');
  perform pg_temp.check_it(not exists (select 1 from public.assistant_oauth_grants where access_hash = 'at1'),
    'old access token stops working after refresh');
  perform pg_temp.check_it(public.exchange_assistant_grant(client,resource,null,null,grant_id,'bad','at3','rt3') is null
    and exists (select 1 from public.assistant_oauth_grants where id = grant_id), 'a guessed refresh token cannot revoke a grant');
  perform pg_temp.check_it(public.exchange_assistant_grant(client,resource,null,null,grant_id,'rt1','bad','bad') is null,
    'used refresh token cannot mint more credentials');
  perform pg_temp.check_it(not exists (select 1 from public.assistant_oauth_grants where id = grant_id),
    'replaying a used refresh token revokes the entire connection');
  perform pg_temp.check_it(public.approve_assistant_grant(client,a,l,resource,'code2','challenge'), 'reconnect can approve a new session');
  perform pg_temp.check_it(public.set_character_inventory_consent(a,l,false) = 'done', 'owner can turn inventory off');
  perform pg_temp.check_it(public.exchange_assistant_grant(client,resource,'code2','challenge',null,null,'bad','bad') is null,
    'turning off inventory disconnects pending and active clients');

  -- Parts: the player approves any of the sheet, bags and bank, and combat history.
  perform pg_temp.check_it(not public.approve_assistant_access(client,a,l,resource,'code3','challenge','{}'), 'an approval needs a part');
  perform pg_temp.check_it(not public.approve_assistant_access(client,a,l,resource,'code3','challenge','{write:everything}'), 'an unknown part is refused');
  perform pg_temp.check_it(not public.approve_assistant_access(client,a,l,resource,'code3','challenge','{read:character,read:inventory}'),
    'bags and bank need bag and bank sync on');
  perform pg_temp.check_it(not public.approve_assistant_access(client,b,l,resource,'code3','challenge','{read:character}'),
    'another account cannot approve this character''s sheet');
  perform pg_temp.check_it((select count(*) from public.assistant_characters(a) where not inventory) = 1
    and (select count(*) from public.assistant_characters(b)) = 0, 'the chooser lists every linked character and its sync state');
  perform pg_temp.check_it(public.approve_assistant_access(client,a,l,resource,'code3','challenge','{read:character,read:character}'),
    'the sheet alone needs no bag and bank sync');
  issued := public.exchange_assistant_grant(client,resource,'code3','challenge',null,null,'at4','rt4');
  perform pg_temp.check_it(issued ->> 'scope' = 'read:character', 'the token reports the granted parts once each');
  perform pg_temp.check_it(public.set_character_inventory_consent(a,l,true) = 'done', 'owner turns inventory back on');
  perform pg_temp.check_it(public.approve_assistant_access(client,a,l,resource,'code4','challenge','{read:inventory,read:character}'),
    'owner approves the sheet and bags and bank');
  grant_id := (public.exchange_assistant_grant(client,resource,'code4','challenge',null,null,'at5','rt5') ->> 'id')::uuid;
  perform pg_temp.check_it((select scopes from public.assistant_oauth_grants where id = grant_id) = '{read:character,read:inventory}',
    'parts are stored sorted');
  perform pg_temp.check_it(public.set_character_inventory_consent(a,l,false) = 'done', 'owner turns inventory off again');
  perform pg_temp.check_it((select scopes from public.assistant_oauth_grants where id = grant_id) = '{read:character}',
    'turning off inventory removes only bags and bank from a wider connection');
  perform pg_temp.check_it((public.exchange_assistant_grant(client,resource,null,null,grant_id,'rt5','at6','rt6') ->> 'scope') = 'read:character',
    'a refresh after the opt-out reports the remaining part');
end $$;

-- A character claimed by another account is frozen, and its assistant connections end.
reset role;
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000aa01';
  l constant uuid := '30000000-0000-4000-8000-00000000aa01';
  client uuid;
begin
  select id into client from public.assistant_oauth_clients limit 1;
  perform pg_temp.check_it(public.approve_assistant_access(client,a,l,'https://everloot.app/mcp/character','code5','challenge','{read:character}'),
    'owner approves the sheet');
  update public.character_links set status = 'frozen' where id = l;
  perform pg_temp.check_it(not exists (select 1 from public.assistant_oauth_grants where link_id = l), 'freezing the link ends its connections');
  perform pg_temp.check_it(not public.approve_assistant_access(client,a,l,'https://everloot.app/mcp/character','code6','challenge','{read:character}'),
    'a frozen character cannot be approved');
end $$;

rollback;
