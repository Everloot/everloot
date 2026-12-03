-- Serve player requests ahead of background discovery without resetting retry state.
-- Existing refresh and website rows already qualify. Keep near-expiry rows first.

create or replace function public.armory_enqueue(p_region text, p_kind text, p_slug text, p_source text)
returns boolean
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
declare written integer;
begin
  -- Serialize hide with character, roster and queue writes, including concurrent crawlers.
  perform pg_advisory_xact_lock(71409120000);
  if p_region is null or p_region not in ('us','eu') or p_kind is null or p_kind not in ('character','guild') then raise exception 'Invalid armory queue identity'; end if;
  if p_kind='character' then
    if exists(select 1 from public.armory_hides where region=p_region and slug=p_slug)
      or exists(select 1 from public.armory_characters where region=p_region and slug=p_slug and checked_at > now()-interval '20 days') then return false; end if;
  else
    if exists(select 1 from public.armory_guilds where region=p_region and slug=p_slug and checked_at > now()-interval '20 days') then return false; end if;
  end if;
  insert into public.armory_queue(region,kind,slug,source) values(p_region,p_kind,p_slug,p_source)
  on conflict(region,kind,slug) do update set source=excluded.source
    where excluded.source='website' and armory_queue.source not in ('website','refresh');
  get diagnostics written = row_count;
  return written=1;
end;
$$;
revoke all on function public.armory_enqueue(text, text, text, text) from public, anon, authenticated;
grant execute on function public.armory_enqueue(text, text, text, text) to service_role;

create or replace function public.armory_refresh(p_region text, p_slug text)
returns text language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
declare checked timestamptz;
begin
  perform pg_advisory_xact_lock(71409120000);
  select checked_at into checked from public.armory_characters where region=p_region and slug=p_slug;
  if checked is null or exists(select 1 from public.armory_hides where region=p_region and slug=p_slug) then return 'unavailable'; end if;
  if exists(select 1 from public.armory_queue where region=p_region and kind='character' and slug=p_slug) then
    update public.armory_queue set source='refresh'
      where region=p_region and kind='character' and slug=p_slug and source not in ('website','refresh');
    return 'queued-already';
  end if;
  if checked>now()-interval '1 hour' then return 'cooldown'; end if;
  insert into public.armory_queue(region,kind,slug,source) values(p_region,'character',p_slug,'refresh');
  return 'queued';
end $$;
revoke all on function public.armory_refresh(text,text) from public,anon,authenticated;
grant execute on function public.armory_refresh(text,text) to service_role;

create or replace function public.upsert_players_armory(p_ruleset text,p_rows jsonb)
returns integer language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
declare written integer; legacy_rows jsonb; r record; region_name text; character_slug text; observed date;
begin
  perform pg_advisory_xact_lock(71409120000);
  if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>1000 then raise exception 'Invalid player batch'; end if;
  -- The legacy sighting table cannot distinguish two surnames with the same first name.
  -- Full identities go only to armory discovery; never collapse them into a first-name sighting.
  select coalesce(jsonb_agg(x),'[]'::jsonb) into legacy_rows from jsonb_array_elements(p_rows) x where nullif(x->>'surname','') is null;
  written:=public.upsert_players(p_ruleset,legacy_rows);
  for r in select distinct x->>'name' as name,x->>'surname' as surname,x->>'realm' as realm,x->>'seen' as seen from jsonb_array_elements(p_rows) x loop
    if r.name is null or r.surname is null or r.name !~ '^[[:alpha:]]{2,12}$' or r.surname !~ '^[[:alpha:]]{2,24}$' then continue; end if;
    region_name:=lower((regexp_match(r.realm,'(^|[ -])(US|EU)[0-9]*([ -]|$)','i'))[2]);
    if region_name is null then continue; end if;
    if exists(select 1 from public.character_suppressions s where public.link_realm_key(s.realm)=public.link_realm_key(r.realm) and s.character=lower(r.name)) then continue; end if;
    character_slug:=lower(r.name || '-' || r.surname);
    observed:=least(r.seen::date,current_date);
    if observed is null or observed<current_date-30 then continue; end if;
    perform public.armory_enqueue(region_name,'character',character_slug,'addon');
    update public.armory_queue set addon_seen=greatest(addon_seen,observed) where region=region_name and kind='character' and slug=character_slug;
    update public.armory_characters set addon_seen=greatest(addon_seen,observed) where region=region_name and slug=character_slug
      and not exists(select 1 from public.armory_hides h where h.region=region_name and h.slug=character_slug);
    -- Named sightings can refresh a stored character without entering the visitor queue.
    insert into public.armory_queue(region,kind,slug,source,addon_seen)
    select region_name,'character',character_slug,'addon',observed
    from public.armory_characters c
    where c.region=region_name and c.slug=character_slug and c.checked_at::date<observed
      and c.checked_at<=now()-interval '1 hour'
      and not exists(select 1 from public.armory_hides h where h.region=c.region and h.slug=c.slug)
    on conflict(region,kind,slug) do nothing;
  end loop;
  return written;
end $$;
revoke all on function public.upsert_players_armory(text,jsonb) from public,anon,authenticated;
grant execute on function public.upsert_players_armory(text,jsonb) to service_role;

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
revoke all on function public.armory_take(text, text, integer) from public, anon, authenticated;
grant execute on function public.armory_take(text, text, integer) to service_role;
