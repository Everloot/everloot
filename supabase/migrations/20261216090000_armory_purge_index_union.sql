-- armory_purge reads its candidate rows through indexes again (Refresh armory failing nightly since 2026-12-13).
-- Production application requires the owner's explicit OK.
--
-- Why: 20261122100000 moved the section expiry onto the stored details_oldest column and its index, so the purge
-- stopped unpacking every row's details. 20261207184000 added activeQuests and mounts to the expiry with
-- `details_oldest < cutoff OR least(activeQuests, mounts) < cutoff`. With the OR, the planner reads and unpacks every
-- row again, and with today's details that runs past the API's 8 s statement timeout ("Armory RPC HTTP 500").
--
-- Change: the candidate rows are a UNION of two selects, each matching one partial index
-- (armory_characters_details_oldest and armory_owner_details_oldest), and only those rows are unpacked. Every other
-- step is the 20261207184000 body unchanged. The cutoff string is computed once.
--
-- No table rewrite, no new column, no new index: applying it needs no workflow pause. Safe to apply twice.
-- kb/test/armory-purge-sql.test.ts explains the candidate select between the markers below; keep them in place.
set lock_timeout = '3s';

create or replace function public.armory_purge()
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
declare
  n integer := 0; removed integer;
  v_cutoff text := to_char(now() at time zone 'UTC'-interval '30 days','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  update public.armory_characters set addon_seen=null where addon_seen<current_date-30;
  update public.armory_queue set addon_seen=null where addon_seen<current_date-30;
  -- Optional sections have independent capture dates; refreshing the base profile must not extend them.
  with candidates as (
    -- candidates:begin
    select c.region,c.slug from public.armory_characters c
      where c.details_oldest<v_cutoff
    union
    select c.region,c.slug from public.armory_characters c
      where least(c.details #>> '{activeQuests,asOf}', c.details #>> '{mounts,asOf}')<v_cutoff
    -- candidates:end
  ), expired as (
    select c.region,c.slug,array_agg(section.key) as keys
    from candidates k
    join public.armory_characters c on c.region=k.region and c.slug=k.slug
    cross join lateral jsonb_each(c.details) section
    where section.key in ('statistics','talents','professions','avatar','achievements','reputations','quests','playHistory','activeQuests','mounts')
      and section.value->>'asOf'<v_cutoff
    group by c.region,c.slug
  )
  update public.armory_characters c set details = c.details - e.keys
    - case when e.keys && array['activeQuests','mounts'] then array['ownerProgressChecked'] else array[]::text[] end
    from expired e where c.region=e.region and c.slug=e.slug;
  -- armory_rank_history reads 7 days; armory_snapshot_ranks trims the same window when it captures. This holds the
  -- cap when the crawl, or a region's capture, stops. One delete for both regions: captured_on is the same UTC day.
  delete from public.armory_rank_snapshots
    where captured_on<(now() at time zone 'UTC')::date-7;
  get diagnostics removed = row_count; n:=n+removed;
  delete from public.armory_members where fetched_at<now()-interval '30 days';
  delete from public.armory_characters where fetched_at<now()-interval '30 days';
  get diagnostics removed = row_count; n:=n+removed;
  delete from public.armory_guilds where fetched_at<now()-interval '30 days';
  get diagnostics removed = row_count; n:=n+removed;
  delete from public.armory_queue where tries>=3 and added_at<now()-interval '90 days';
  get diagnostics removed = row_count;
  return n+removed;
end;
$$;
revoke all on function public.armory_purge() from public, anon, authenticated;
grant execute on function public.armory_purge() to service_role;

notify pgrst, 'reload schema';
