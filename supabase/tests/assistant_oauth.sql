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
end $$;

rollback;
