-- armory_purge does a bounded amount of work per call (Refresh armory failing nightly since 2026-12-13).
-- Production application requires the owner's explicit OK.
--
-- Why: the live function is the 20261204120000 body. Each nightly call runs every step over the whole backlog in one
-- statement, and the first one (clearing addon_seen older than 30 days on armory_characters) ran past the API's 8 s
-- statement timeout. addon_seen has no index, and every updated character row recomputes the three stored
-- generated columns from details. A timeout rolls the whole call back, so the backlog never shrinks.
--
-- Change: every step touches at most v_batch rows per call, picked by primary key, so a call stays bounded and each
-- nightly run removes part of the backlog until it is gone. What each step removes, the 30-day and 7-day windows, the
-- section keys and the returned count are the 20261204120000 contract unchanged.
--
-- No table rewrite, no new column, no new index: applying it needs no workflow pause. Safe to apply twice.
-- Rollback: apply public.armory_purge() from 20261204120000_armory_rank_snapshot_retention.sql again.
set lock_timeout = '3s';

create or replace function public.armory_purge()
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
declare
  n integer := 0; removed integer;
  -- Upper bound on rows each step touches per call.
  v_batch constant integer := 2000;
  v_cutoff text := to_char(now() at time zone 'UTC'-interval '30 days','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  update public.armory_characters c set addon_seen=null
    from (select region,slug from public.armory_characters where addon_seen<current_date-30 limit v_batch) s
    where c.region=s.region and c.slug=s.slug;
  update public.armory_queue q set addon_seen=null
    from (select region,kind,slug from public.armory_queue where addon_seen<current_date-30 limit v_batch) s
    where q.region=s.region and q.kind=s.kind and q.slug=s.slug;
  -- Optional sections have independent capture dates; refreshing the base profile must not extend them.
  -- details_oldest covers exactly these eight keys, so a row picked here always loses a section and is not picked again.
  with picked as (
    select region,slug from public.armory_characters where details_oldest<v_cutoff limit v_batch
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
  delete from public.armory_rank_snapshots r
    using (select region,slug,captured_on from public.armory_rank_snapshots
           where captured_on<(now() at time zone 'UTC')::date-7 limit v_batch) s
    where r.region=s.region and r.slug=s.slug and r.captured_on=s.captured_on;
  get diagnostics removed = row_count; n:=n+removed;
  delete from public.armory_members m
    using (select region,guild_slug,character_slug from public.armory_members
           where fetched_at<now()-interval '30 days' limit v_batch) s
    where m.region=s.region and m.guild_slug=s.guild_slug and m.character_slug=s.character_slug;
  -- Deleting a character cascades to its rank snapshots and links.
  delete from public.armory_characters c
    using (select region,slug from public.armory_characters where fetched_at<now()-interval '30 days' limit v_batch) s
    where c.region=s.region and c.slug=s.slug;
  get diagnostics removed = row_count; n:=n+removed;
  -- Deleting a guild cascades to its members.
  delete from public.armory_guilds g
    using (select region,slug from public.armory_guilds where fetched_at<now()-interval '30 days' limit v_batch) s
    where g.region=s.region and g.slug=s.slug;
  get diagnostics removed = row_count; n:=n+removed;
  delete from public.armory_queue q
    using (select region,kind,slug from public.armory_queue
           where tries>=3 and added_at<now()-interval '90 days' limit v_batch) s
    where q.region=s.region and q.kind=s.kind and q.slug=s.slug;
  get diagnostics removed = row_count;
  return n+removed;
end;
$$;
revoke all on function public.armory_purge() from public, anon, authenticated;
grant execute on function public.armory_purge() to service_role;

notify pgrst, 'reload schema';
