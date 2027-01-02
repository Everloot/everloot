-- armory_take and armory_snapshot_ranks, step 2 of 2 (#2281).
-- Production application requires the owner's explicit OK.
--
-- 1. armory_snapshot_ranks takes the day as an input. The refresh chooses it once, when its run starts, so a repeat of
--    the call saves nothing new, also when midnight UTC passed in between. The call can then be retried after an outage.
--    - Only today and yesterday (UTC) are accepted: this never fills an older missing day or trims a newer one.
--    - It waits for a copy of the same region that is still running (up to lock_timeout, then an error the refresh
--      retries). It used to answer 0 at once, which a retry could not tell from "already saved".
--    - Rows are saved in one transaction as before, so a failed copy leaves nothing behind.
--    - armory_rank_days notes each finished copy in that same transaction. A copy that found nobody to rank saves no
--      rows, so without the note its repeat could save ranks that the first call did not have. Days copied before this
--      migration have rows but no note, so saved rows count as finished too.
--    - The call without a day stays, with today as the day, so the refresh that runs now keeps working.
-- 2. armory_take picks the same profiles in the same order, but finds them through one index per reason.
--
-- Apply after 20261228090000_armory_take_indexes.sql, and BEFORE the code that sends p_day is released.
-- Undo: release the code without p_day first, then supabase/rollbacks/20261228090100_armory_rank_day_and_light_take.sql.
begin;

do $$
begin
  if exists (
    select 1 from unnest(array['armory_characters_details_due', 'armory_characters_last_login']) name
    where not exists (
      select 1 from pg_index i
      where i.indexrelid = to_regclass('public.' || name) and i.indisvalid and i.indisready
    )
  ) then
    raise exception 'apply 20261228090000_armory_take_indexes.sql first';
  end if;
end $$;

-- The days whose rank copy finished, one row per region and day. No profile data. Only armory_snapshot_ranks writes
-- here; it keeps the same 7 days as the ranks. Closed to every API role, readable by the nightly backup.
create table if not exists public.armory_rank_days (
  region text not null check (region in ('us', 'eu')),
  captured_on date not null,
  primary key (region, captured_on)
);
alter table public.armory_rank_days enable row level security;
revoke all on public.armory_rank_days from public, anon, authenticated, service_role;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'backup_exporter') then
    grant select on public.armory_rank_days to backup_exporter;
    drop policy if exists backup_exporter_select on public.armory_rank_days;
    create policy backup_exporter_select on public.armory_rank_days
      for select to backup_exporter using (true);
  end if;
end $$;

create or replace function public.armory_snapshot_ranks(p_region text, p_day date)
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
declare
  today date := (now() at time zone 'UTC')::date;
  inserted integer;
begin
  if p_region is null or p_region not in ('us', 'eu') then
    raise exception 'Invalid armory region' using errcode = '22023';
  end if;
  if p_day is null or p_day not in (today, today - 1) then
    raise exception 'Invalid armory rank day' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(42037, case when p_region = 'us' then 1 else 2 end);
  delete from public.armory_rank_snapshots s
  where s.region = p_region and s.captured_on < p_day - 7;
  delete from public.armory_rank_days d
  where d.region = p_region and d.captured_on < p_day - 7;
  insert into public.armory_rank_days (region, captured_on) values (p_region, p_day) on conflict do nothing;
  if not found or exists (
    select 1 from public.armory_rank_snapshots s where s.region = p_region and s.captured_on = p_day
  ) then
    return 0;
  end if;

  with board as (
    select c.slug, c.ruleset_id, m.metric, m.value,
      (rank() over (partition by c.ruleset_id, m.metric order by m.value desc))::integer as position,
      (count(*) over (partition by c.ruleset_id, m.metric))::integer as population
    from public.armory_characters c
    cross join lateral (values
      ('item_level', c.item_level),
      ('gear_score', c.gear_score),
      ('honorable_kills', c.honorable_kills::numeric)
    ) m(metric, value)
    where c.region = p_region and m.value is not null and not exists (
      select 1 from public.armory_hides h where h.region = c.region and h.slug = c.slug
    )
  )
  insert into public.armory_rank_snapshots (region, slug, captured_on, ruleset_id, placements)
  select p_region, slug, p_day, ruleset_id,
    jsonb_object_agg(metric, jsonb_build_array(position, population))
  from board
  where value > 0
  group by slug, ruleset_id;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

create or replace function public.armory_snapshot_ranks(p_region text)
returns integer
language sql security definer set search_path = '' set lock_timeout = '3s'
as $$
  select public.armory_snapshot_ranks(p_region, (now() at time zone 'UTC')::date);
$$;

revoke all on function public.armory_snapshot_ranks(text, date) from public, anon, authenticated;
grant execute on function public.armory_snapshot_ranks(text, date) to service_role;
revoke all on function public.armory_snapshot_ranks(text) from public, anon, authenticated;
grant execute on function public.armory_snapshot_ranks(text) to service_role;

create or replace function public.armory_take(p_region text, p_kind text, p_limit integer)
returns table (slug text, tries smallint, stored boolean)
language sql stable security definer set search_path = '' set lock_timeout = '3s'
as $$
with recursive rulesets(id) as (
    -- The distinct rulesets of the region, one index probe each.
    select min(c.ruleset_id) from public.armory_characters c where p_kind='character' and c.region=p_region
    union all
    select (select min(c.ruleset_id) from public.armory_characters c where c.region=p_region and c.ruleset_id>r.id)
    from rulesets r where r.id is not null
  ), ranked as (
    select t.slug, t.checked_at from rulesets r cross join lateral (
      (select c.slug, c.checked_at from public.armory_characters c where c.region=p_region and c.ruleset_id=r.id and c.item_level is not null
        order by c.item_level desc limit 100)
      union
      (select c.slug, c.checked_at from public.armory_characters c where c.region=p_region and c.ruleset_id=r.id and c.gear_score is not null
        order by c.gear_score desc limit 100)
      union
      (select c.slug, c.checked_at from public.armory_characters c where c.region=p_region and c.ruleset_id=r.id and c.honorable_kills is not null
        order by c.honorable_kills desc limit 100)
    ) t
    where r.id is not null
  ), recent as (
    -- Profiles somebody is likely to open: due again after a day. One index read per reason.
    -- limit 1 keeps this one key lookup per linked profile, instead of a read of every stored one.
    select c.slug, c.checked_at from public.armory_links a
      cross join lateral (select p.slug, p.checked_at from public.armory_characters p
        where p.region=a.region and p.slug=a.slug limit 1) c
      where p_kind='character' and a.region=p_region
    union
    select c.slug, c.checked_at from public.armory_characters c
      where p_kind='character' and c.region=p_region and c.last_login>now()-interval '3 days'
    union
    select c.slug, c.checked_at from public.armory_characters c
      where p_kind='character' and c.region=p_region and c.addon_seen>=current_date-3
    union
    select k.slug, k.checked_at from ranked k
  ), due as (
    -- Every reason sorts by the last check, so the first p_limit rows of each are all the final order can need.
    (select c.slug, c.checked_at from public.armory_characters c
      where p_kind='character' and c.region=p_region and c.checked_at<now()-interval '20 days'
        and not exists(select 1 from public.armory_queue q where q.region=p_region and q.kind=p_kind and q.slug=c.slug)
        and not exists(select 1 from public.armory_hides h where h.region=p_region and h.slug=c.slug)
      order by c.checked_at, c.slug limit greatest(coalesce(p_limit,0),0))
    union
    (select c.slug, c.checked_at from public.armory_characters c
      where p_kind='character' and c.region=p_region
        and (c.details_revision is distinct from '1' or c.details_retry)
        and (c.details_revision is distinct from '1' or c.checked_at<now()-interval '1 hour')
        and not exists(select 1 from public.armory_queue q where q.region=p_region and q.kind=p_kind and q.slug=c.slug)
        and not exists(select 1 from public.armory_hides h where h.region=p_region and h.slug=c.slug)
      order by c.checked_at, c.slug limit greatest(coalesce(p_limit,0),0))
    union
    (select r.slug, r.checked_at from recent r
      where r.checked_at<now()-interval '1 day'
        and not exists(select 1 from public.armory_queue q where q.region=p_region and q.kind=p_kind and q.slug=r.slug)
        and not exists(select 1 from public.armory_hides h where h.region=p_region and h.slug=r.slug)
      order by r.checked_at, r.slug limit greatest(coalesce(p_limit,0),0))
  ), queued as (
    -- Only a guild's place depends on whether it is stored; a character's is looked up after the pick.
    select q.slug, q.tries, q.added_at, q.source,
      case when p_kind='guild' then exists(select 1 from public.armory_guilds g where g.region=q.region and g.slug=q.slug) end as stored
    from public.armory_queue q where q.region=p_region and q.kind=p_kind and q.next_at<=now()
      and (p_kind<>'character' or not exists(select 1 from public.armory_hides h where h.region=q.region and h.slug=q.slug))
  ), candidates as (
    select q.slug, q.tries, q.stored,
      case when q.source in ('website','refresh') then 1 else 2 end as priority,
      case when p_kind='guild' and q.stored and q.source not in ('website','refresh') then 1 else 0 end as tier,
      q.added_at as at
    from queued q
    union all
    select d.slug, 0::smallint, true, case when d.checked_at<now()-interval '25 days' then 0 else 3 end, 0, d.checked_at
    from due d
    union all
    select g.slug, 0::smallint, true, case when g.checked_at<now()-interval '25 days' then 0 else 3 end, 0, g.checked_at
    from public.armory_guilds g
    where p_kind='guild' and g.region=p_region and g.checked_at<now()-interval '20 days'
      and not exists(select 1 from public.armory_queue q where q.region=g.region and q.kind=p_kind and q.slug=g.slug)
  ), picked as (
    select * from candidates c order by c.priority,c.tier,c.at,c.slug limit greatest(coalesce(p_limit,0),0)
  )
  select p.slug, p.tries,
    -- One key lookup per picked row, again through limit 1.
    coalesce(p.stored, (select true from public.armory_characters c where c.region=p_region and c.slug=p.slug limit 1), false)
  from picked p order by p.priority,p.tier,p.at,p.slug;
$$;

revoke all on function public.armory_take(text, text, integer) from public, anon, authenticated;
grant execute on function public.armory_take(text, text, integer) to service_role;

-- The API must learn the new signature before any code sends p_day.
notify pgrst, 'reload schema';

commit;
