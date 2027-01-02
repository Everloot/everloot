-- Undo of supabase/migrations/20261228090100_armory_rank_day_and_light_take.sql. Run it only with the owner's OK, and
-- only after the code that sends p_day is out of use. Saved ranks stay, and
-- the notes of finished days go with their table. The functions below are the earlier ones, word for word:
-- 20261203104500_armory_rank_snapshots.sql and 20261203090000_armory_request_priority.sql.
begin;

drop function if exists public.armory_snapshot_ranks(text, date);
drop table if exists public.armory_rank_days;

create or replace function public.armory_snapshot_ranks(p_region text)
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
declare
  capture_day date := (now() at time zone 'UTC')::date;
  inserted integer;
begin
  if p_region is null or p_region not in ('us', 'eu') then
    raise exception 'Invalid armory region' using errcode = '22023';
  end if;
  if not pg_try_advisory_xact_lock(42037, case when p_region = 'us' then 1 else 2 end) then
    return 0;
  end if;
  delete from public.armory_rank_snapshots s
  where s.region = p_region and s.captured_on < capture_day - 7;
  if exists (select 1 from public.armory_rank_snapshots s where s.region = p_region and s.captured_on = capture_day) then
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
  select p_region, slug, capture_day, ruleset_id,
    jsonb_object_agg(metric, jsonb_build_array(position, population))
  from board
  where value > 0
  group by slug, ruleset_id;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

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
    select t.slug from rulesets r cross join lateral (
      (select c.slug from public.armory_characters c where c.region=p_region and c.ruleset_id=r.id and c.item_level is not null
        order by c.item_level desc limit 100)
      union
      (select c.slug from public.armory_characters c where c.region=p_region and c.ruleset_id=r.id and c.gear_score is not null
        order by c.gear_score desc limit 100)
      union
      (select c.slug from public.armory_characters c where c.region=p_region and c.ruleset_id=r.id and c.honorable_kills is not null
        order by c.honorable_kills desc limit 100)
    ) t
    where r.id is not null
  ), queued as (
    select q.slug, q.tries, q.added_at, q.source,
      case q.kind when 'character' then exists(select 1 from public.armory_characters c where c.region=q.region and c.slug=q.slug)
        else exists(select 1 from public.armory_guilds g where g.region=q.region and g.slug=q.slug) end as stored
    from public.armory_queue q where q.region=p_region and q.kind=p_kind and q.next_at<=now()
      and (p_kind<>'character' or not exists(select 1 from public.armory_hides h where h.region=q.region and h.slug=q.slug))
  ), candidates as (
    select q.slug, q.tries, q.stored,
      case when q.source in ('website','refresh') then 1 else 2 end as priority,
      case when p_kind='guild' and q.stored and q.source not in ('website','refresh') then 1 else 0 end as tier,
      q.added_at as at
    from queued q
    union all
    select c.slug, 0::smallint, true, case when c.checked_at<now()-interval '25 days' then 0 else 3 end, 0, c.checked_at
    from public.armory_characters c
    where p_kind='character' and c.region=p_region and (
      c.checked_at<now()-interval '20 days'
      or (c.details_revision is distinct from '1')
      or (c.details_retry and c.checked_at<now()-interval '1 hour')
      or (c.checked_at<now()-interval '1 day' and (
        exists(select 1 from public.armory_links a where a.region=c.region and a.slug=c.slug)
        or c.last_login>now()-interval '3 days'
        or c.addon_seen>=current_date-3
        or c.slug in (select k.slug from ranked k)))
    )
      and not exists(select 1 from public.armory_queue q where q.region=c.region and q.kind=p_kind and q.slug=c.slug)
      and not exists(select 1 from public.armory_hides h where h.region=c.region and h.slug=c.slug)
    union all
    select g.slug, 0::smallint, true, case when g.checked_at<now()-interval '25 days' then 0 else 3 end, 0, g.checked_at
    from public.armory_guilds g
    where p_kind='guild' and g.region=p_region and g.checked_at<now()-interval '20 days'
      and not exists(select 1 from public.armory_queue q where q.region=g.region and q.kind=p_kind and q.slug=g.slug)
  )
  select c.slug,c.tries,c.stored from candidates c order by c.priority,c.tier,c.at,c.slug limit greatest(coalesce(p_limit,0),0);
$$;

notify pgrst, 'reload schema';

commit;
