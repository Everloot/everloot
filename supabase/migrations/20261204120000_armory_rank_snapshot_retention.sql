-- The scheduled purge also caps armory_rank_snapshots, at the window its reader uses.
--
-- armory_rank_history reads captured_on between today - 7 and yesterday, and armory_snapshot_ranks deletes rows older
-- than today - 7, but only when it captures for that region: a crawl that stops, or a region it no longer captures,
-- would otherwise keep rank snapshots forever. The same 7-day cutoff in armory_purge keeps the cap when that path
-- stops, without cutting into anything a reader asks for.
--
-- Safe to apply twice: the function is replaced.
set lock_timeout = '3s';

create or replace function public.armory_purge()
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
declare n integer := 0; removed integer;
begin
  update public.armory_characters set addon_seen=null where addon_seen<current_date-30;
  update public.armory_queue set addon_seen=null where addon_seen<current_date-30;
  -- Optional sections have independent capture dates; refreshing the base profile must not extend them.
  with expired as (
    select c.region,c.slug,array_agg(section.key) as keys
    from public.armory_characters c cross join lateral jsonb_each(c.details) section
    where c.details_oldest<to_char(now() at time zone 'UTC'-interval '30 days','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      and section.key in ('statistics','talents','professions','avatar','achievements','reputations','quests','playHistory')
      and section.value->>'asOf'<to_char(now() at time zone 'UTC'-interval '30 days','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    group by c.region,c.slug
  )
  update public.armory_characters c set details=c.details-e.keys from expired e where c.region=e.region and c.slug=e.slug;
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

-- Rollback: apply public.armory_purge() from 20261122100000_armory_details_columns.sql again.
