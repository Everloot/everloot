-- Short-lived ranks read from the same regional boards as armory_rank.
begin;

create table if not exists public.armory_rank_snapshots (
  region text not null,
  slug text not null,
  captured_on date not null,
  ruleset_id smallint not null,
  placements jsonb not null,
  primary key (region, slug, captured_on),
  foreign key (region, slug) references public.armory_characters (region, slug) on delete cascade
);
create index if not exists armory_rank_snapshots_region_day on public.armory_rank_snapshots (region, captured_on);
alter table public.armory_rank_snapshots enable row level security;
revoke all on table public.armory_rank_snapshots from public, anon, authenticated, service_role;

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

create or replace function public.armory_rank_history(p_region text, p_slug text)
returns table (metric text, "position" integer, population integer, captured_on date)
language sql stable security definer set search_path = '' set lock_timeout = '3s'
as $$
  select distinct on (m.key)
    m.key, (m.value->>0)::integer, (m.value->>1)::integer, s.captured_on
  from public.armory_rank_snapshots s
  join public.armory_characters c using (region, slug, ruleset_id)
  cross join lateral jsonb_each(s.placements) m
  where s.region = p_region and s.slug = p_slug
    and s.captured_on between (now() at time zone 'UTC')::date - 7 and (now() at time zone 'UTC')::date - 1
    and not exists (select 1 from public.armory_hides h where h.region = s.region and h.slug = s.slug)
  order by m.key, s.captured_on desc;
$$;

revoke all on function public.armory_snapshot_ranks(text), public.armory_rank_history(text, text) from public, anon, authenticated;
grant execute on function public.armory_snapshot_ranks(text), public.armory_rank_history(text, text) to service_role;

commit;
