-- armory_purge, step 2 of 2: a bounded amount of work per call (#2005).
-- Production application requires the owner's explicit OK.
--
-- Why: see 20261216090000_armory_purge_indexes.sql. Even with an index per filter, one unbounded call has to work
-- through the whole backlog inside the API's statement timeout, and a timeout rolls everything back.
--
-- Change: public.armory_purge_batch(p_limit) applies the live purge rules unchanged (same 30-day and 7-day windows,
-- same section keys, same count once drained), in bounded steps. Each picker below selects at most p_limit rows by
-- primary key through the step 1 indexes, locks them (FOR UPDATE SKIP LOCKED) and rechecks them, so a row the crawler
-- refreshes while the purge runs is left alone, and a row another session holds is skipped and picked by a later call.
-- Children go before their parent, so cascades stay bounded too:
--   - a stale character loses at most p_limit rank snapshots per call, and is deleted only once it has none left; its
--     armory_links row (unique per character) goes with it;
--   - a stale guild loses at most p_limit members per call, and is deleted only once it has none left; its
--     guild_profiles row (one per guild) and that profile's hand-appointed guild_editors go with it.
-- The count is the 12/04 count: expired rank snapshots, characters, guilds and given-up queue rows. A stale
-- character's expired snapshots are counted when they are deleted, as the 12/04 trim counted them before the cascade.
-- Per call, with p_limit = n: at most 2n character updates (3n where 20261207184000 is applied), n character
-- deletes, 2n snapshot deletes, 2n member deletes, n guild deletes, n queue updates and n queue deletes, plus the
-- one-row cascades above. Repeated calls drain the backlog; the hourly caller already repeats.
--
-- Section retention follows the schema the function runs on:
--   - without index armory_owner_details_oldest (the live schema, 20261204120000): the eight 12/04 section keys,
--     exactly as 12/04 does; activeQuests, mounts and ownerProgressChecked stay;
--   - with it (20261207184000 applied): the 12/07 rules, ten keys, and ownerProgressChecked goes with an expired
--     activeQuests or mounts section.
-- Applying 20261207184000 AFTER this file replaces armory_purge() with its own unbounded body: re-run this file
-- after it (a re-run is safe).
-- public.armory_purge() keeps its signature and grants and calls armory_purge_batch(2000). To try another size,
-- call armory_purge_batch(n) directly; to change the hourly size, replace only the one-line armory_purge() below.
--
-- Apply after step 1, as one transaction, so the check below stops the whole file:
--
--     psql "$SUPABASE_DB_URL" -1 -v ON_ERROR_STOP=1 -f supabase/migrations/20261216090100_armory_purge_batched.sql
--
-- The DO block raises unless all six step 1 indexes are valid; with -1, nothing below it then runs.
-- The function replacements take a brief lock (lock_timeout 3s); a re-run is safe.
-- Rollback: apply public.armory_purge() from 20261204120000_armory_rank_snapshot_retention.sql again (or from
-- 20261207184000_owner_armory_identity.sql where that is applied), then
-- drop function public.armory_purge_batch(integer). Then, if wanted, the step 1 rollback.
-- kb/test/armory-purge-sql.test.ts explains every "select ... limit p_limit" picker line below; keep each on one line.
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
  v_day date := (now() at time zone 'UTC')::date-7;
  -- 20261207184000 adds this index together with its owner-section retention.
  v_owner boolean := to_regclass('public.armory_owner_details_oldest') is not null;
  v_keys text[] := array['statistics','talents','professions','avatar','achievements','reputations','quests','playHistory'];
begin
  if p_limit is null or p_limit < 1 then raise exception 'armory_purge_batch: p_limit must be at least 1'; end if;
  if v_owner then v_keys := v_keys || array['activeQuests','mounts']; end if;
  update public.armory_characters c set addon_seen=null from (
    select region,slug from public.armory_characters where addon_seen<current_date-30 limit p_limit for update skip locked
  ) s where c.region=s.region and c.slug=s.slug and c.addon_seen<current_date-30;
  update public.armory_queue q set addon_seen=null from (
    select region,kind,slug from public.armory_queue where addon_seen<current_date-30 limit p_limit for update skip locked
  ) s where q.region=s.region and q.kind=s.kind and q.slug=s.slug and q.addon_seen<current_date-30;
  -- Optional sections have independent capture dates; refreshing the base profile must not extend them.
  -- The keys are read from the locked row, so a section the crawler just refreshed is kept. details_oldest covers
  -- the eight base keys and the owner index the other two, so each picked row loses a section and is not picked again.
  update public.armory_characters c set details = c.details
      - array(select e.key from jsonb_each(c.details) e where e.key=any(v_keys) and e.value->>'asOf'<v_cutoff)
      - case when v_owner and least(c.details #>> '{activeQuests,asOf}', c.details #>> '{mounts,asOf}')<v_cutoff
          then array['ownerProgressChecked'] else array[]::text[] end
    from (
    select region,slug from public.armory_characters where details_oldest<v_cutoff limit p_limit for update skip locked
  ) s where c.region=s.region and c.slug=s.slug and c.details_oldest<v_cutoff;
  if v_owner then
    update public.armory_characters c set details = c.details
        - array(select e.key from jsonb_each(c.details) e where e.key=any(v_keys) and e.value->>'asOf'<v_cutoff)
        - array['ownerProgressChecked']
      from (
      select region,slug from public.armory_characters where least(details #>> '{activeQuests,asOf}', details #>> '{mounts,asOf}')<v_cutoff limit p_limit for update skip locked
    ) s where c.region=s.region and c.slug=s.slug
      and least(c.details #>> '{activeQuests,asOf}', c.details #>> '{mounts,asOf}')<v_cutoff;
  end if;
  -- armory_rank_history reads 7 days; armory_snapshot_ranks trims the same window when it captures. This holds the
  -- cap when the crawl, or a region's capture, stops. One delete for both regions: captured_on is the same UTC day.
  delete from public.armory_rank_snapshots r using (
    select region,slug,captured_on from public.armory_rank_snapshots where captured_on<v_day limit p_limit for update skip locked
  ) s where r.region=s.region and r.slug=s.slug and r.captured_on=s.captured_on and r.captured_on<v_day;
  get diagnostics removed = row_count; n:=n+removed;
  delete from public.armory_members m using (
    select region,guild_slug,character_slug from public.armory_members where fetched_at<now()-interval '30 days' limit p_limit for update skip locked
  ) s where m.region=s.region and m.guild_slug=s.guild_slug and m.character_slug=s.character_slug
    and m.fetched_at<now()-interval '30 days';
  -- A stale character's snapshots first, a bounded number per call. Expired ones count, as the 12/04 trim counted
  -- them before its character delete; the stale character itself stays locked, so a refresh waits for this call.
  with gone as (
    delete from public.armory_rank_snapshots r using (
      select r.region,r.slug,r.captured_on from public.armory_characters c join public.armory_rank_snapshots r on r.region=c.region and r.slug=c.slug where c.fetched_at<now()-interval '30 days' limit p_limit for update of c skip locked
    ) s where r.region=s.region and r.slug=s.slug and r.captured_on=s.captured_on
    returning r.captured_on
  ) select count(*) filter (where captured_on<v_day) into removed from gone;
  n:=n+removed;
  -- Then the stale characters with no snapshot left. Deleting one cascades to its one armory_links row.
  delete from public.armory_characters c using (
    select region,slug from public.armory_characters x where fetched_at<now()-interval '30 days' and not exists (select 1 from public.armory_rank_snapshots r where r.region=x.region and r.slug=x.slug) limit p_limit for update skip locked
  ) s where c.region=s.region and c.slug=s.slug and c.fetched_at<now()-interval '30 days';
  get diagnostics removed = row_count; n:=n+removed;
  -- A stale guild's members first, a bounded number per call; members are never counted.
  delete from public.armory_members m using (
    select m.region,m.guild_slug,m.character_slug from public.armory_guilds g join public.armory_members m on m.region=g.region and m.guild_slug=g.slug where g.fetched_at<now()-interval '30 days' limit p_limit for update of g skip locked
  ) s where m.region=s.region and m.guild_slug=s.guild_slug and m.character_slug=s.character_slug;
  -- Then the stale guilds with no member left. Deleting one cascades to its one guild_profiles row.
  delete from public.armory_guilds g using (
    select region,slug from public.armory_guilds x where fetched_at<now()-interval '30 days' and not exists (select 1 from public.armory_members m where m.region=x.region and m.guild_slug=x.slug) limit p_limit for update skip locked
  ) s where g.region=s.region and g.slug=s.slug and g.fetched_at<now()-interval '30 days';
  get diagnostics removed = row_count; n:=n+removed;
  delete from public.armory_queue q using (
    select region,kind,slug from public.armory_queue where tries>=3 and added_at<now()-interval '90 days' limit p_limit for update skip locked
  ) s where q.region=s.region and q.kind=s.kind and q.slug=s.slug and q.tries>=3 and q.added_at<now()-interval '90 days';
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
