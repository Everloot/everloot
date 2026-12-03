-- The in-game guild directory (/api/progression/guilds, PR #1755): a shared revision, its own quota scope and the guild
-- roster's own read date. Additive: one table, two trigger functions and two triggers, one new read function, and
-- suppress_guild, armory_hide and consume_intake_quota replaced with their bodies unchanged apart from what is noted.
-- Safe to apply twice. Apply after 20261203150000; the site works before it is applied (no revision: each isolate's
-- copies run out on their own clocks; no roster date: the addon shows the label without a date) and keeps the request
-- scope for the directory until EVERLOOT_GUILD_DIRECTORY_QUOTA_SCOPE=guild-directory is set, which is done only after
-- this is applied.

-- 1. A number per scope that rises whenever what the scope publishes must be read again. The site's isolates read
-- 'guild-directory' (a few seconds apart at most) and drop the directory and armory scans they built under a lower one,
-- so a guild or Armory hide in one isolate reaches the others on their next request.
create table if not exists public.data_revisions (
  scope text primary key check (char_length(scope) between 1 and 64),
  revision bigint not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.data_revisions enable row level security;
revoke all on public.data_revisions from public, anon, authenticated, service_role;
grant select on public.data_revisions to service_role;
insert into public.data_revisions (scope) values ('guild-directory') on conflict do nothing;

create or replace function public.bump_guild_directory_revision()
returns trigger
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
begin
  insert into public.data_revisions as d (scope, revision, updated_at) values ('guild-directory', 1, now())
    on conflict (scope) do update set revision = d.revision + 1, updated_at = now();
  return null;
end;
$$;
revoke all on function public.bump_guild_directory_revision() from public, anon, authenticated;

-- Statement triggers, so a hand-run delete (the documented way to lift a guild hide or an Armory hide) counts too.
drop trigger if exists guild_suppressions_revision on public.guild_suppressions;
create trigger guild_suppressions_revision after insert or update or delete or truncate on public.guild_suppressions
  for each statement execute function public.bump_guild_directory_revision();
drop trigger if exists armory_hides_revision on public.armory_hides;
create trigger armory_hides_revision after insert or update or delete or truncate on public.armory_hides
  for each statement execute function public.bump_guild_directory_revision();

-- 2. The two hide functions, as in 20261025120000_guilds.sql and 20261109120000_armory.sql, now also bumping the
-- revision themselves, so a hide counts even where a trigger was dropped by hand.
create or replace function public.suppress_guild(p_realm text, p_guild text)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
begin
  if p_realm is null or p_guild is null or char_length(btrim(p_realm)) not between 2 and 40 or char_length(btrim(p_guild)) not between 2 and 24 then
    raise exception 'Invalid guild';
  end if;
  insert into public.guild_suppressions (realm_key, guild_key)
    values (public.link_realm_key(p_realm), lower(btrim(p_guild))) on conflict do nothing;
  insert into public.data_revisions as d (scope, revision, updated_at) values ('guild-directory', 1, now())
    on conflict (scope) do update set revision = d.revision + 1, updated_at = now();
end;
$$;
revoke all on function public.suppress_guild(text, text) from public, anon, authenticated;
grant execute on function public.suppress_guild(text, text) to service_role;

create or replace function public.armory_hide(p_region text, p_slug text)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
begin
  -- Serialize hide with character, roster and queue writes, including concurrent crawlers.
  perform pg_advisory_xact_lock(71409120000);
  insert into public.armory_hides(region,slug) values(p_region,p_slug) on conflict do nothing;
  delete from public.armory_characters where region=p_region and slug=p_slug;
  delete from public.armory_members where region=p_region and character_slug=p_slug;
  delete from public.armory_queue where region=p_region and kind='character' and slug=p_slug;
  insert into public.data_revisions as d (scope, revision, updated_at) values ('guild-directory', 1, now())
    on conflict (scope) do update set revision = d.revision + 1, updated_at = now();
end;
$$;
revoke all on function public.armory_hide(text, text) from public, anon, authenticated;
grant execute on function public.armory_hide(text, text) to service_role;

-- 3. When Blizzard's guild roster itself was last read, for the guilds the directory shows (at most 200 a call).
-- armory_guild_directory's fetched_at is the newer of that and any member's read, which is not the roster's date.
create or replace function public.armory_guild_roster_reads(p_region text, p_slugs text[])
returns table (slug text, fetched_at timestamptz)
language sql stable security definer set search_path = '' set lock_timeout = '3s'
as $$
  select g.slug, g.fetched_at from public.armory_guilds g
  where g.region = p_region and coalesce(cardinality(p_slugs), 0) <= 200 and g.slug = any(p_slugs)
  order by g.slug;
$$;
revoke all on function public.armory_guild_roster_reads(text, text[]) from public, anon, authenticated;
grant execute on function public.armory_guild_roster_reads(text, text[]) to service_role;

-- 4. The 'guild-directory' scope: 20,000 an hour site-wide and 200 an hour per address. A Desktop App asks once per
-- realm (at most six) every 30 minutes, at most 12 an hour, so this serves about 1,600 running apps at once without
-- touching the request scope's 10,000 that uploads share. The rest is 20261117150000_armory_lookup.sql unchanged.
create or replace function public.consume_intake_quota(p_scope text, p_key text)
returns table (allowed boolean, retry_after integer)
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
declare
  keys text[];
  limits integer[];
  i integer;
  current_bucket public.intake_quota_buckets%rowtype;
  time_now timestamptz;
begin
  if p_key is null or p_key !~ '^[a-f0-9]{64}$' or p_scope is null or p_scope not in ('request', 'install', 'mcp', 'api', 'form', 'market', 'lookup', 'guild-directory') then
    raise exception 'Invalid quota scope or key';
  end if;
  if p_scope = 'request' then
    keys := array['global', 'ip:' || p_key];
    limits := array[10000, 200];
  elsif p_scope = 'mcp' then
    keys := array['mcp_global', 'mcp:' || p_key];
    limits := array[5000, 200];
  elsif p_scope = 'api' then
    keys := array['api_global', 'api:' || p_key];
    limits := array[3000, 30];
  elsif p_scope = 'form' then
    keys := array['form_global', 'form:' || p_key];
    limits := array[2000, 30];
  elsif p_scope = 'market' then
    keys := array['market_global', 'market:' || p_key];
    limits := array[5000, 200];
  elsif p_scope = 'lookup' then
    keys := array['lookup_global', 'lookup:' || p_key];
    limits := array[300, 20];
  elsif p_scope = 'guild-directory' then
    keys := array['guild_directory_global', 'guild-directory:' || p_key];
    limits := array[20000, 200];
  else
    keys := array['install:' || p_key];
    limits := array[20];
  end if;
  -- Always lock the global bucket before the IP one. Check it before creating an IP bucket so a
  -- full global quota cannot be used to create unlimited new rows with forged identities.
  for i in 1..array_length(keys, 1) loop
    time_now := clock_timestamp();
    insert into public.intake_quota_buckets values (keys[i], 0, time_now + interval '1 hour')
      on conflict (bucket) do update set bucket = excluded.bucket
      returning * into current_bucket;
    time_now := clock_timestamp();
    if current_bucket.reset_at <= time_now then
      update public.intake_quota_buckets set count = 0, reset_at = time_now + interval '1 hour' where bucket = keys[i];
      current_bucket.count := 0;
      current_bucket.reset_at := time_now + interval '1 hour';
    end if;
    if current_bucket.count >= limits[i] then
      allowed := false;
      retry_after := greatest(1, ceil(extract(epoch from current_bucket.reset_at - time_now))::integer);
      return next;
      return;
    end if;
  end loop;
  update public.intake_quota_buckets set count = count + 1 where bucket = any(keys);
  allowed := true;
  retry_after := 0;
  return next;
end;
$$;
revoke all on function public.consume_intake_quota(text, text) from public, anon, authenticated;
grant execute on function public.consume_intake_quota(text, text) to service_role;

notify pgrst, 'reload schema';

-- Rollback (run by hand; unset EVERLOOT_GUILD_DIRECTORY_QUOTA_SCOPE first):
--   re-run 20261117150000_armory_lookup.sql's consume_intake_quota, 20261025120000_guilds.sql's suppress_guild and
--   20261109120000_armory.sql's armory_hide;
--   drop function if exists public.armory_guild_roster_reads(text, text[]);
--   drop trigger if exists armory_hides_revision on public.armory_hides;
--   drop trigger if exists guild_suppressions_revision on public.guild_suppressions;
--   drop function if exists public.bump_guild_directory_revision();
--   drop table if exists public.data_revisions;
--   notify pgrst, 'reload schema';
