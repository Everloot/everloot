-- Owner-only bag and bank counts. Neither table participates in any public profile or contribution path.
create table public.character_inventory_grants (
  link_id uuid primary key references public.character_links(id) on delete cascade,
  granted_at timestamptz not null default date_trunc('milliseconds', clock_timestamp()),
  enabled boolean not null default true
);
create table public.character_inventory_locations (
  link_id uuid not null references public.character_inventory_grants(link_id) on delete cascade,
  location text not null check (location in ('bags', 'bank')),
  captured_at timestamptz not null,
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 1000),
  primary key (link_id, location)
);
alter table public.character_inventory_grants enable row level security;
alter table public.character_inventory_locations enable row level security;
revoke all on public.character_inventory_grants, public.character_inventory_locations from public, anon, authenticated, service_role;

create function public.set_character_inventory_consent(p_user_id uuid, p_link_id uuid, p_granted boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  select status into v_status from public.character_links
    where id = p_link_id and user_id = p_user_id for update;
  if not found then return 'not_found'; end if;
  if p_granted is true then
    if v_status <> 'linked' then return 'frozen'; end if;
    insert into public.character_inventory_grants (link_id) values (p_link_id)
      on conflict (link_id) do update
        set enabled = true, granted_at = greatest(excluded.granted_at, character_inventory_grants.granted_at + interval '1 millisecond')
        where not character_inventory_grants.enabled;
  elsif p_granted is false then
    update public.character_inventory_grants set enabled = false where link_id = p_link_id;
    delete from public.character_inventory_locations where link_id = p_link_id;
  else
    raise exception 'Invalid consent';
  end if;
  return 'done';
end;
$$;

create function public.own_character_inventory(p_user_id uuid, p_link_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'grantedAt', g.granted_at,
    'locations', coalesce((
      select jsonb_agg(jsonb_build_object('location', s.location, 'capturedAt', s.captured_at, 'items', s.items) order by s.location)
      from public.character_inventory_locations s where s.link_id = g.link_id
    ), '[]'::jsonb)
  )
  from public.character_links l
  left join public.character_inventory_grants g on g.link_id = l.id and g.enabled
  where l.id = p_link_id and l.user_id = p_user_id and l.status = 'linked';
$$;

create function public.exchange_character_inventory(p_user_id uuid, p_ruleset text, p_realm text, p_name text,
    p_completion_ref text, p_granted_at timestamptz, p_locations jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_link uuid;
  v_granted_at timestamptz;
  v_capture jsonb;
  v_location text;
  v_capture_at timestamptz;
  v_items jsonb;
  v_outcomes jsonb := '{}'::jsonb;
  v_previous public.character_inventory_locations%rowtype;
begin
  -- Serialize grant changes, unlink and replacement on the same owner link row.
  select l.id into v_link from public.character_links l
    where l.user_id = p_user_id and l.status = 'linked' and l.ruleset = p_ruleset
      and l.realm_key = public.link_realm_key(p_realm) and l.name_key = lower(p_name)
      and l.completion_ref = p_completion_ref
    for update;
  select granted_at into v_granted_at from public.character_inventory_grants where link_id = v_link and enabled;
  if p_locations is null or v_granted_at is null or p_granted_at is distinct from v_granted_at then
    return jsonb_build_object('grantedAt', case when p_locations is null then v_granted_at else null end);
  end if;
  if jsonb_typeof(p_locations) <> 'array' or jsonb_array_length(p_locations) not between 1 and 2 then
    raise exception 'Invalid inventory locations';
  end if;
  for v_capture in select value from jsonb_array_elements(p_locations) loop
    v_location := v_capture ->> 'location';
    v_capture_at := (v_capture ->> 'capturedAt')::timestamptz;
    v_items := v_capture -> 'items';
    if v_location is null or v_location not in ('bags', 'bank') or v_outcomes ? v_location
      or v_capture_at is null or v_capture_at < v_granted_at or v_capture_at > now() + interval '5 minutes'
      or v_items is null or jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) > 1000 then
      raise exception 'Invalid inventory capture';
    end if;
    -- The server validates the input. Reconstruct rows here too, so extra keys can never be stored by this RPC.
    select coalesce(jsonb_agg(jsonb_build_object('itemId', (r.value ->> 'itemId')::int, 'count', (r.value ->> 'count')::int)
      order by (r.value ->> 'itemId')::int), '[]'::jsonb)
      into v_items from jsonb_array_elements(v_items) r(value);
    if exists (select 1 from jsonb_array_elements(v_items) r(value)
      where coalesce((r.value ->> 'itemId')::int, 0) not between 1 and 2000000000
        or coalesce((r.value ->> 'count')::int, 0) < 1)
      or (select count(distinct r.value ->> 'itemId') from jsonb_array_elements(v_items) r(value)) <> jsonb_array_length(v_items)
    then raise exception 'Invalid inventory items'; end if;
    select * into v_previous from public.character_inventory_locations where link_id = v_link and location = v_location;
    if v_previous.captured_at >= v_capture_at then
      v_outcomes := v_outcomes || jsonb_build_object(v_location,
        case when v_previous.captured_at = v_capture_at and v_previous.items = v_items then 'duplicate' else 'older' end);
    else
      insert into public.character_inventory_locations (link_id, location, captured_at, items)
        values (v_link, v_location, v_capture_at, v_items)
        on conflict (link_id, location) do update set captured_at = excluded.captured_at, items = excluded.items;
      v_outcomes := v_outcomes || jsonb_build_object(v_location, 'stored');
    end if;
  end loop;
  return jsonb_build_object('grantedAt', v_granted_at, 'outcomes', v_outcomes);
end;
$$;

revoke all on function public.set_character_inventory_consent(uuid, uuid, boolean),
  public.own_character_inventory(uuid, uuid),
  public.exchange_character_inventory(uuid, text, text, text, text, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.set_character_inventory_consent(uuid, uuid, boolean),
  public.own_character_inventory(uuid, uuid),
  public.exchange_character_inventory(uuid, text, text, text, text, timestamptz, jsonb) to service_role;

alter table public.api_keys drop constraint api_keys_scopes_check;
alter table public.api_keys add constraint api_keys_scopes_check
  check (cardinality(scopes) > 0 and scopes <@ array['read:public', 'read:own', 'link:own', 'sync:own', 'read:characters']::text[]);
