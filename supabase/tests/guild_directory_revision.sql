-- Disposable database, all migrations applied, roles anon/authenticated/service_role present.
-- The in-game guild directory (20261203160000): the shared revision every hide moves, the roster read date, and the
-- 'guild-directory' quota scope.
begin;

do $$
declare
  f regprocedure;
  r record;
  n integer;
  rev bigint;
  revision_now constant text := 'select revision from public.data_revisions where scope = ''guild-directory''';
begin
  foreach f in array array['public.armory_guild_roster_reads(text,text[])'::regprocedure, 'public.suppress_guild(text,text)'::regprocedure,
    'public.armory_hide(text,text)'::regprocedure, 'public.consume_intake_quota(text,text)'::regprocedure] loop
    if has_function_privilege('anon',f,'EXECUTE') or has_function_privilege('authenticated',f,'EXECUTE') then raise exception '% is public', f; end if;
    if not has_function_privilege('service_role',f,'EXECUTE') then raise exception 'server cannot call %', f; end if;
    if not (select prosecdef and proconfig @> array['search_path=""','lock_timeout=3s'] from pg_proc where oid=f) then raise exception 'unsafe %', f; end if;
  end loop;
  f := 'public.bump_guild_directory_revision()'::regprocedure;
  if has_function_privilege('anon',f,'EXECUTE') or has_function_privilege('authenticated',f,'EXECUTE') then raise exception 'trigger function is public'; end if;
  -- The server reads the revision and nothing else may touch it.
  if not has_table_privilege('service_role','public.data_revisions','SELECT') then raise exception 'server cannot read the revision'; end if;
  if has_table_privilege('service_role','public.data_revisions','INSERT,UPDATE,DELETE') or has_table_privilege('anon','public.data_revisions','SELECT')
    or has_table_privilege('authenticated','public.data_revisions','SELECT') then raise exception 'revision writable or public'; end if;

  -- Every way a guild or Armory hide is made or lifted moves the revision, the hand-run deletes included.
  execute revision_now into rev;
  if rev is null then raise exception 'no guild-directory row'; end if;
  perform public.suppress_guild('Forever US1 PvE', 'Quiet Ones');
  execute revision_now into n;
  if n <= rev then raise exception 'suppress_guild left the revision at %', n; end if;
  rev := n;
  delete from public.guild_suppressions where guild_key = 'quiet ones';
  execute revision_now into n;
  if n <= rev then raise exception 'a hand-run guild unhide left the revision'; end if;
  rev := n;
  perform public.armory_hide('us', 'nera-ashcombe');
  execute revision_now into n;
  if n <= rev then raise exception 'armory_hide left the revision'; end if;
  rev := n;
  delete from public.armory_hides where region = 'us' and slug = 'nera-ashcombe';
  execute revision_now into n;
  if n <= rev then raise exception 'a hand-run armory unhide left the revision'; end if;

  -- The roster's own read date, not the newest member read, for the asked slugs of one region only.
  insert into public.armory_guilds(region,slug,guild_id,name,faction,ruleset_id,ruleset,fetched_at,checked_at) values
    ('us','ash-pact',1,'Ash Pact','Horde',1,'PvP','2026-11-29T08:00:00Z','2026-11-29T08:00:00Z'),
    ('eu','ash-pact',2,'Ash Pact','Horde',1,'PvP','2026-11-27T08:00:00Z','2026-11-27T08:00:00Z'),
    ('us','unasked',3,'Unasked','Horde',1,'PvP','2026-11-28T08:00:00Z','2026-11-28T08:00:00Z');
  select count(*) into n from public.armory_guild_roster_reads('us', array['ash-pact','not-stored']);
  if n <> 1 then raise exception 'roster reads returned % rows', n; end if;
  if (select fetched_at from public.armory_guild_roster_reads('us', array['ash-pact'])) <> '2026-11-29T08:00:00Z'::timestamptz then
    raise exception 'wrong roster date';
  end if;
  select count(*) into n from public.armory_guild_roster_reads('us', array(select 'g' || i from generate_series(1, 201) i) || array['ash-pact']);
  if n <> 0 then raise exception 'more than 200 slugs were read'; end if;
  select count(*) into n from public.armory_guild_roster_reads('us', null);
  if n <> 0 then raise exception 'null slugs read rows'; end if;

  -- The 'guild-directory' quota: 200 an hour per address, its own global bucket, the request scope untouched.
  for i in 1..200 loop
    select * into r from public.consume_intake_quota('guild-directory', repeat('a',64));
    if not r.allowed then raise exception 'refused at %', i; end if;
  end loop;
  select * into r from public.consume_intake_quota('guild-directory', repeat('a',64));
  if r.allowed or r.retry_after < 1 then raise exception 'address limit not applied'; end if;
  select * into r from public.consume_intake_quota('guild-directory', repeat('b',64));
  if not r.allowed then raise exception 'another address refused'; end if;
  if (select count from public.intake_quota_buckets where bucket='guild_directory_global') <> 201 then raise exception 'global directory count'; end if;
  if exists(select 1 from public.intake_quota_buckets where bucket='global') then raise exception 'the request scope was spent'; end if;
  update public.intake_quota_buckets set count = 20000 where bucket='guild_directory_global';
  select * into r from public.consume_intake_quota('guild-directory', repeat('c',64));
  if r.allowed then raise exception 'global directory limit not applied'; end if;
  -- The other scopes still answer.
  select * into r from public.consume_intake_quota('request', repeat('c',64));
  if not r.allowed then raise exception 'request scope broken'; end if;
  select * into r from public.consume_intake_quota('lookup', repeat('c',64));
  if not r.allowed then raise exception 'lookup scope broken'; end if;
end;
$$;

rollback;
