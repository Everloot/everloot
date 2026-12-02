-- Apply migrations in order to a disposable database first. The fixture rolls back.
begin;
insert into public.users (id, name, email) values
  ('00000000-0000-4000-8000-00000000a001', 'Open Source Alpha', 'oss-alpha@example.test'),
  ('00000000-0000-4000-8000-00000000a002', 'Open Source Bravo', 'oss-bravo@example.test');
insert into public.user_profiles (user_id, handle, public_profile) values
  ('00000000-0000-4000-8000-00000000a001', 'oss-alpha', true),
  ('00000000-0000-4000-8000-00000000a002', 'oss-bravo', false);
insert into public.auth_account (id, user_id, provider_id, account_id) values
  ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000a001', 'github', '317951'),
  ('00000000-0000-4000-8000-00000000b002', '00000000-0000-4000-8000-00000000a002', 'github', '317952');
insert into public.character_links (id, user_id, link_key, ruleset, realm_key, name_key, realm, name, race, class, faction, level, completion_ref)
 values ('10000000-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000a001', repeat('1', 64), 'forever', 'forever pioneer',
   'mossmere', 'Forever Pioneer', 'Mossmere', 'Orc', 'SHAMAN', 'Horde', 24, repeat('c', 64));
insert into public.character_visibility (link_id, page_public) values ('10000000-0000-4000-8000-00000000a001', true);

do $$
begin
  if has_table_privilege('anon', 'public.open_source_public_credit', 'SELECT')
    or has_table_privilege('authenticated', 'public.open_source_scores', 'SELECT')
    or has_function_privilege('authenticated', 'public.save_open_source_credit(uuid,uuid,text,uuid)', 'EXECUTE')
  then raise exception 'Public roles must not read raw scores or write credit'; end if;
end $$;

set local role service_role;
do $$
declare
  player uuid := '00000000-0000-4000-8000-00000000a001';
  other_player uuid := '00000000-0000-4000-8000-00000000a002';
  github uuid := '00000000-0000-4000-8000-00000000b001';
  other_github uuid := '00000000-0000-4000-8000-00000000b002';
  character uuid := '10000000-0000-4000-8000-00000000a001';
begin
  if public.save_open_source_credit(player, other_github, 'different-owner', null) then raise exception 'Accepted another player''s GitHub login'; end if;
  if public.save_open_source_credit(other_player, other_github, 'private-profile', null) then raise exception 'Accepted a private profile'; end if;
  if exists (select from public.open_source_public_credit) then raise exception 'Credit appeared before opting in'; end if;
  if not public.save_open_source_credit(player, github, 'oss-sample', character) then raise exception 'Owner could not publish credit'; end if;
  if not exists (select from public.open_source_public_credit where github_id = '317951' and character_name = 'Mossmere') then
    raise exception 'Public character credit missing';
  end if;
  if not public.save_open_source_season('polestar', '2026-12', '2026-12-02T00:00Z',
    '[{"githubId":"317951","botLogin":null,"xp":50,"merges":1},{"githubId":"317952","botLogin":null,"xp":100,"merges":2},{"githubId":"317953","botLogin":"build[bot]","xp":15,"merges":0}]', '[]', '{"317951":"renamed-oss-sample"}') then
    raise exception 'Snapshot was not stored';
  end if;
  if public.save_open_source_season('polestar', '2026-12', '2026-12-01T00:00Z', '[]', '[]', '{"317951":"old-login"}') then
    raise exception 'An older refresh overwrote the snapshot';
  end if;
  if not exists (select from public.open_source_public_credit where github_login = 'renamed-oss-sample') then raise exception 'GitHub rename lost'; end if;
  if exists (select from public.open_source_scores where github_id = '317952') then raise exception 'Stored score without consent'; end if;
  if (select jsonb_array_length(entries) from public.read_open_source_board('polestar', '2026-12', false)) <> 1
    or (select jsonb_array_length(entries) from public.read_open_source_board('polestar', '2026-12', true)) <> 1 then
    raise exception 'Bot and contributor boards did not separate';
  end if;
end $$;
reset role;

update public.character_visibility set page_public = false where link_id = '10000000-0000-4000-8000-00000000a001';
do $$ begin
  if not exists (select from public.open_source_public_credit where github_id = '317951' and character_name is null) then
    raise exception 'Hidden character still exposed or contributor disappeared';
  end if;
end $$;

update public.user_profiles set public_profile = false where handle = 'oss-alpha';
do $$ begin
  if exists (select from public.open_source_public_credit) then raise exception 'Private profile still exposed'; end if;
end $$;
update public.user_profiles set public_profile = true where handle = 'oss-alpha';

-- The narrower Better Auth role can unlink, and cascading consent never reappears on a new link row.
set local role everloot_auth;
delete from public.auth_account where id = '00000000-0000-4000-8000-00000000b001';
insert into public.auth_account (user_id, provider_id, account_id)
  values ('00000000-0000-4000-8000-00000000a001', 'github', '317951');
reset role;
do $$ begin
  if exists (select from public.open_source_public_credit) then raise exception 'Relinking restored consent without permission'; end if;
  if exists (select from public.open_source_scores where github_id = '317951') then raise exception 'Unlink retained a past score'; end if;
end $$;

rollback;
