-- Pin the Blizzard ID when the owner makes an explicit association.
-- Previous associations can still serve regular Armory fields after identity checks.
alter table public.armory_links add column blizzard_character_id bigint;

create or replace function public.armory_associate(p_user_id uuid,p_link_id uuid,p_region text,p_slug text)
returns boolean language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
declare l public.character_links%rowtype; c public.armory_characters%rowtype;
begin
  perform pg_advisory_xact_lock(71409120000);
  select * into l from public.character_links where id=p_link_id and user_id=p_user_id for update;
  if not found or l.status<>'linked' then return false; end if;
  if p_slug is null then delete from public.armory_links where link_id=p_link_id; return true; end if;
  select * into c from public.armory_characters where region=p_region and slug=p_slug;
  if not found or exists(select 1 from public.armory_hides where region=p_region and slug=p_slug)
    or exists(select 1 from public.character_suppressions s where public.link_realm_key(s.realm)=l.realm_key and s.character=l.name_key)
    or lower(c.name)<>l.name_key or c.faction<>l.faction
    or upper(replace(c.class,' ',''))<>l.class
    or lower(replace(c.race,' ',''))<>(case lower(l.race) when 'scourge' then 'undead' else lower(l.race) end)
    or l.realm !~* ('(^|[ -])' || p_region || '[0-9]*([ -]|$)')
    or c.ruleset_id<>(case when l.realm ~* '(rp[ -]?pvp|roleplay[ -]pvp)$' then 15 when l.realm ~* '[ -]pvp$' then 1 when l.realm ~* '[ -](pve|normal)$' then 2 when l.realm ~* '[ -](rp|roleplay)$' then 3 else -1 end)
  then return false; end if;
  if exists(select 1 from public.armory_links where region=p_region and slug=p_slug and link_id<>p_link_id) then return false; end if;
  insert into public.armory_links(link_id,region,slug,blizzard_character_id) values(p_link_id,p_region,p_slug,c.character_id)
  on conflict(link_id) do update set region=excluded.region,slug=excluded.slug,blizzard_character_id=excluded.blizzard_character_id;
  return true;
end $$;
revoke all on function public.armory_associate(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.armory_associate(uuid,uuid,text,text) to service_role;

create function public.armory_own_character(p_user_id uuid, p_link_id uuid)
returns table(region text, slug text, character_id bigint, owner_progress boolean)
language sql stable security definer set search_path = '' set lock_timeout = '3s'
as $$
  select a.region, a.slug, c.character_id, a.blizzard_character_id is not null
  from public.armory_links a
  join public.character_links l on l.id = a.link_id
  join public.armory_characters c on c.region = a.region and c.slug = a.slug
  where a.link_id = p_link_id and l.user_id = p_user_id and l.status = 'linked'
    and (a.blizzard_character_id is null or a.blizzard_character_id = c.character_id)
    and lower(c.name) = l.name_key and upper(replace(c.class,' ','')) = l.class and c.faction = l.faction
    and lower(replace(c.race,' ','')) = (case lower(l.race) when 'scourge' then 'undead' else lower(l.race) end)
    and l.realm ~* ('(^|[ -])' || a.region || '[0-9]*([ -]|$)')
    and c.ruleset_id = (case when l.realm ~* '(rp[ -]?pvp|roleplay[ -]pvp)$' then 15 when l.realm ~* '[ -]pvp$' then 1 when l.realm ~* '[ -](pve|normal)$' then 2 when l.realm ~* '[ -](rp|roleplay)$' then 3 else -1 end)
    and not exists(select 1 from public.armory_hides h where h.region = a.region and h.slug = a.slug)
    and not exists(select 1 from public.character_suppressions s where public.link_realm_key(s.realm) = l.realm_key and s.character = l.name_key);
$$;
revoke all on function public.armory_own_character(uuid,uuid) from public,anon,authenticated;
grant execute on function public.armory_own_character(uuid,uuid) to service_role;
create index if not exists armory_owner_details_oldest on public.armory_characters
  ((least(details #>> '{activeQuests,asOf}', details #>> '{mounts,asOf}')))
  where least(details #>> '{activeQuests,asOf}', details #>> '{mounts,asOf}') is not null;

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
    where (c.details_oldest<to_char(now() at time zone 'UTC'-interval '30 days','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      or least(c.details #>> '{activeQuests,asOf}', c.details #>> '{mounts,asOf}')<to_char(now() at time zone 'UTC'-interval '30 days','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
      and section.key in ('statistics','talents','professions','avatar','achievements','reputations','quests','playHistory','activeQuests','mounts')
      and section.value->>'asOf'<to_char(now() at time zone 'UTC'-interval '30 days','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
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
