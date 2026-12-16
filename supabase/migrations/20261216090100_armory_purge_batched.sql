-- armory_purge, step 2 of 2: a bounded amount of work per call (#2005).
-- Production application requires the owner's explicit OK.
--
-- Why: see 20261216090000_armory_purge_indexes.sql. Even with an index per filter, one unbounded call has to work
-- through the whole backlog inside the API's statement timeout, and a timeout rolls everything back.
--
-- Change: public.armory_purge_batch(p_limit) applies the 20261204120000 rules unchanged (same 30-day and 7-day
-- windows, same eight section keys, same count), but each update or delete touches at most p_limit rows, picked by
-- primary key through the step 1 indexes. Repeated calls drain the backlog; the hourly caller already repeats.
-- public.armory_purge() keeps its signature and grants and calls armory_purge_batch(2000). To try another size,
-- call armory_purge_batch(n) directly; to change the hourly size, replace only the one-line armory_purge() below.
-- Written against the live 20261204120000 body; depends on no migration after it except step 1.
--
-- Apply after step 1, as one transaction, so the check below stops the whole file:
--
--     psql "$SUPABASE_DB_URL" -1 -v ON_ERROR_STOP=1 -f supabase/migrations/20261216090100_armory_purge_batched.sql
--
-- The DO block raises unless all six step 1 indexes are valid; with -1, nothing below it then runs.
-- The function replacements take a brief lock (lock_timeout 3s); a re-run is safe.
-- Rollback: apply public.armory_purge() from 20261204120000_armory_rank_snapshot_retention.sql again, then
-- drop function public.armory_purge_batch(integer). Then, if wanted, the step 1 rollback.
-- kb/test/armory-purge-sql.test.ts explains every "select ... limit p_limit" line below; keep each on one line.
set lock_timeout = '3s';

do $$
declare
  missing text;
begin
  select string_agg(name, ', ') into missing
  from unnest(array['armory_characters_addon_seen', 'armory_queue_addon_seen', 'armory_members_fetched',
    'armory_guilds_fetched', 'armory_queue_given_up', 'armory_rank_snapshots_day']) name
  where not exists (
    select 1 from pg_index i
    where i.indexrelid = to_regclass('public.' || name) and i.indisvalid and i.indisready
  );
  if missing is not null then
    raise exception 'apply 20261216090000_armory_purge_indexes.sql first; missing or not valid: %', missing;
  end if;
end $$;

create or replace function public.armory_purge_batch(p_limit integer)
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
declare
  n integer := 0; removed integer;
  v_cutoff text := to_char(now() at time zone 'UTC'-interval '30 days','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if p_limit is null or p_limit < 1 then raise exception 'armory_purge_batch: p_limit must be at least 1'; end if;
  update public.armory_characters c set addon_seen=null from (
    select region,slug from public.armory_characters where addon_seen<current_date-30 limit p_limit
  ) s where c.region=s.region and c.slug=s.slug;
  update public.armory_queue q set addon_seen=null from (
    select region,kind,slug from public.armory_queue where addon_seen<current_date-30 limit p_limit
  ) s where q.region=s.region and q.kind=s.kind and q.slug=s.slug;
  -- Optional sections have independent capture dates; refreshing the base profile must not extend them.
  -- details_oldest covers exactly these eight keys, so each picked row loses a section and is not picked again.
  with picked as (
    select region,slug from public.armory_characters where details_oldest<v_cutoff limit p_limit
  ), expired as (
    select c.region,c.slug,array_agg(section.key) as keys
    from picked p
    join public.armory_characters c on c.region=p.region and c.slug=p.slug
    cross join lateral jsonb_each(c.details) section
    where section.key in ('statistics','talents','professions','avatar','achievements','reputations','quests','playHistory')
      and section.value->>'asOf'<v_cutoff
    group by c.region,c.slug
  )
  update public.armory_characters c set details=c.details-e.keys from expired e where c.region=e.region and c.slug=e.slug;
  -- armory_rank_history reads 7 days; armory_snapshot_ranks trims the same window when it captures. This holds the
  -- cap when the crawl, or a region's capture, stops. One delete for both regions: captured_on is the same UTC day.
  delete from public.armory_rank_snapshots r using (
    select region,slug,captured_on from public.armory_rank_snapshots where captured_on<(now() at time zone 'UTC')::date-7 limit p_limit
  ) s where r.region=s.region and r.slug=s.slug and r.captured_on=s.captured_on;
  get diagnostics removed = row_count; n:=n+removed;
  delete from public.armory_members m using (
    select region,guild_slug,character_slug from public.armory_members where fetched_at<now()-interval '30 days' limit p_limit
  ) s where m.region=s.region and m.guild_slug=s.guild_slug and m.character_slug=s.character_slug;
  -- Deleting a character cascades to its rank snapshots and links.
  delete from public.armory_characters c using (
    select region,slug from public.armory_characters where fetched_at<now()-interval '30 days' limit p_limit
  ) s where c.region=s.region and c.slug=s.slug;
  get diagnostics removed = row_count; n:=n+removed;
  -- Deleting a guild cascades to its members.
  delete from public.armory_guilds g using (
    select region,slug from public.armory_guilds where fetched_at<now()-interval '30 days' limit p_limit
  ) s where g.region=s.region and g.slug=s.slug;
  get diagnostics removed = row_count; n:=n+removed;
  delete from public.armory_queue q using (
    select region,kind,slug from public.armory_queue where tries>=3 and added_at<now()-interval '90 days' limit p_limit
  ) s where q.region=s.region and q.kind=s.kind and q.slug=s.slug;
  get diagnostics removed = row_count;
  return n+removed;
end;
$$;
revoke all on function public.armory_purge_batch(integer) from public, anon, authenticated;
grant execute on function public.armory_purge_batch(integer) to service_role;

create or replace function public.armory_purge()
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
begin
  return public.armory_purge_batch(2000);
end;
$$;
revoke all on function public.armory_purge() from public, anon, authenticated;
grant execute on function public.armory_purge() to service_role;

notify pgrst, 'reload schema';
