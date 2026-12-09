-- Private per-link summaries. Only the service's owner RPCs can read or change these rows.
create table public.character_combat_history_settings (
  link_id uuid primary key references public.character_links(id) on delete cascade,
  enabled boolean not null,
  revision integer not null check (revision > 1),
  accept_after timestamptz not null
);

create table public.character_combat_history (
  link_id uuid not null references public.character_links(id) on delete cascade,
  source_id text not null check (source_id ~ '^[a-f0-9]{64}$'),
  observed_at timestamptz not null,
  summary jsonb not null,
  primary key (link_id, source_id)
);

create index character_combat_history_latest on public.character_combat_history (link_id, observed_at desc, source_id desc);
alter table public.character_combat_history_settings enable row level security;
alter table public.character_combat_history enable row level security;
revoke all on public.character_combat_history_settings, public.character_combat_history from public, anon, authenticated, service_role;

create function public.combat_history_state(p_link_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('enabled', coalesce(s.enabled, true), 'revision', coalesce(s.revision, 1), 'acceptAfter', s.accept_after)
    from (values (p_link_id)) l(id)
    left join public.character_combat_history_settings s on s.link_id = l.id;
$$;

create function public.find_owner_combat_history(p_user_id uuid, p_ruleset text, p_realm text, p_name text, p_completion_ref text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.combat_history_state(l.id) || jsonb_build_object('linkId', l.id)
    from public.character_links l
    where l.user_id = p_user_id and l.status = 'linked' and l.ruleset = p_ruleset
      and l.realm_key = public.link_realm_key(p_realm) and l.name_key = lower(p_name)
      and l.completion_ref = p_completion_ref;
$$;

create function public.own_character_combat_history(p_user_id uuid, p_link_id uuid, p_before_at timestamptz, p_before_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.combat_history_state(l.id) || jsonb_build_object('entries', coalesce((
    select jsonb_agg(entry.summary || jsonb_build_object('sourceId', entry.source_id, 'observedAt', entry.observed_at)
      order by entry.observed_at desc, entry.source_id desc)
    from (
      select h.source_id, h.observed_at, h.summary from public.character_combat_history h
      where h.link_id = l.id and (p_before_at is null or (h.observed_at, h.source_id) < (p_before_at, p_before_id))
      order by h.observed_at desc, h.source_id desc limit 26
    ) entry
  ), '[]'::jsonb)) from public.character_links l
  where l.id = p_link_id and l.user_id = p_user_id and l.status = 'linked';
$$;

create function public.set_owner_combat_history(p_user_id uuid, p_link_id uuid, p_enabled boolean, p_clear boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_state jsonb;
  v_enabled boolean;
begin
  -- Settings, appends, and changes to the current link serialize on this row.
  select l.status into v_status from public.character_links l where l.id = p_link_id and l.user_id = p_user_id for update;
  if not found then return null; end if;
  if v_status <> 'linked' and p_enabled is true then return '"conflict"'::jsonb; end if;

  v_state := public.combat_history_state(p_link_id);
  v_enabled := coalesce(p_enabled, (v_state ->> 'enabled')::boolean);
  if p_clear is true or v_enabled <> (v_state ->> 'enabled')::boolean then
    insert into public.character_combat_history_settings (link_id, enabled, revision, accept_after)
      values (p_link_id, v_enabled, (v_state ->> 'revision')::integer + 1, clock_timestamp())
      on conflict (link_id) do update set enabled = excluded.enabled, revision = excluded.revision,
        accept_after = greatest(excluded.accept_after, character_combat_history_settings.accept_after);
  end if;
  if p_clear is true then delete from public.character_combat_history where link_id = p_link_id; end if;
  return public.combat_history_state(p_link_id);
end;
$$;

create function public.valid_combat_history_number(p_value jsonb, p_min numeric, p_max numeric)
returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_value) = 'number' then
    (p_value::numeric between p_min and p_max and trunc(p_value::numeric) = p_value::numeric)
    else false end;
$$;

create function public.append_owner_combat_history(p_user_id uuid, p_link_id uuid, p_completion_ref text, p_revision integer, p_entries jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_state jsonb;
  v_entry jsonb;
  v_spell jsonb;
  v_field text;
  v_observed timestamptz;
  v_cutoff timestamptz;
  v_source text;
  v_stored integer := 0;
  v_duplicate integer := 0;
  v_older integer := 0;
begin
  perform 1 from public.character_links l where l.id = p_link_id and l.user_id = p_user_id
    and l.status = 'linked' and l.completion_ref = p_completion_ref for update;
  if not found then return null; end if;

  v_state := public.combat_history_state(p_link_id);
  v_cutoff := (v_state ->> 'acceptAfter')::timestamptz;
  if (v_state ->> 'enabled')::boolean is false or p_revision is distinct from (v_state ->> 'revision')::integer then
    return '"conflict"'::jsonb;
  end if;
  if jsonb_typeof(p_entries) is distinct from 'array' then raise exception 'Invalid combat history entries'; end if;
  if jsonb_array_length(p_entries) not between 1 and 25 then raise exception 'Invalid combat history entries'; end if;

  for v_entry in select value from jsonb_array_elements(p_entries) loop
    v_source := v_entry ->> 'sourceId';
    if jsonb_typeof(v_entry) is distinct from 'object' then raise exception 'Invalid combat history summary'; end if;
    if v_entry - array['sourceId', 'kind', 'observedAt', 'mapId', 'encounterId', 'elapsedMs', 'outcome',
        'damage', 'healing', 'damageTaken', 'casts', 'interrupts', 'dispels', 'deaths', 'killingBlows', 'spells'] <> '{}'::jsonb
      or jsonb_typeof(v_entry -> 'sourceId') is distinct from 'string' or v_source !~ '^[a-f0-9]{64}$'
      or coalesce(v_entry ->> 'kind', '') not in ('boss', 'arena', 'world-pvp-kill')
      or coalesce(v_entry ->> 'observedAt', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?(Z|[+-][0-9]{2}:[0-9]{2})$'
      or (v_entry ? 'outcome' and coalesce(v_entry ->> 'outcome', '') not in ('success', 'failure', 'win', 'loss', 'unknown')) then
      raise exception 'Invalid combat history summary';
    end if;
    v_observed := (v_entry ->> 'observedAt')::timestamptz;
    if v_observed < '2004-01-01T00:00:00Z'::timestamptz or v_observed > clock_timestamp() then
      raise exception 'Invalid combat history time';
    end if;

    if v_entry ? 'mapId' and v_entry -> 'mapId' <> 'null'::jsonb
      and not public.valid_combat_history_number(v_entry -> 'mapId', 0, 2000000000) then raise exception 'Invalid combat map'; end if;
    if v_entry ? 'encounterId' and v_entry -> 'encounterId' <> 'null'::jsonb
      and not public.valid_combat_history_number(v_entry -> 'encounterId', 1, 2000000000) then raise exception 'Invalid combat encounter'; end if;
    if v_entry ? 'elapsedMs' and v_entry -> 'elapsedMs' <> 'null'::jsonb
      and not public.valid_combat_history_number(v_entry -> 'elapsedMs', 0, 86400000) then raise exception 'Invalid combat duration'; end if;
    foreach v_field in array array['damage', 'healing', 'damageTaken'] loop
      if v_entry ? v_field and v_entry -> v_field <> 'null'::jsonb
        and not public.valid_combat_history_number(v_entry -> v_field, 0, 1000000000000) then raise exception 'Invalid combat total'; end if;
    end loop;
    foreach v_field in array array['casts', 'interrupts', 'dispels', 'deaths', 'killingBlows'] loop
      if v_entry ? v_field and not public.valid_combat_history_number(v_entry -> v_field, 0, 1000000) then
        raise exception 'Invalid combat count';
      end if;
    end loop;
    if v_entry ? 'spells' then
      if jsonb_typeof(v_entry -> 'spells') <> 'array' then raise exception 'Invalid combat spells'; end if;
      if jsonb_array_length(v_entry -> 'spells') > 50 then raise exception 'Invalid combat spells'; end if;
      for v_spell in select value from jsonb_array_elements(v_entry -> 'spells') loop
        if jsonb_typeof(v_spell) is distinct from 'object' then raise exception 'Invalid combat spell'; end if;
        if v_spell - array['spellId', 'damage', 'healing', 'casts', 'interrupts', 'dispels'] <> '{}'::jsonb
          or not public.valid_combat_history_number(v_spell -> 'spellId', 0, 2000000000)
          or not public.valid_combat_history_number(v_spell -> 'damage', 0, 1000000000000)
          or not public.valid_combat_history_number(v_spell -> 'healing', 0, 1000000000000)
          or not public.valid_combat_history_number(v_spell -> 'casts', 0, 1000000)
          or not public.valid_combat_history_number(v_spell -> 'interrupts', 0, 1000000)
          or not public.valid_combat_history_number(v_spell -> 'dispels', 0, 1000000) then raise exception 'Invalid combat spell'; end if;
      end loop;
      if (select count(distinct (s.value -> 'spellId')::numeric) from jsonb_array_elements(v_entry -> 'spells') s(value))
        <> jsonb_array_length(v_entry -> 'spells') then raise exception 'Repeated combat spell'; end if;
    end if;

    if v_observed <= v_cutoff then
      v_older := v_older + 1;
    else
      insert into public.character_combat_history (link_id, source_id, observed_at, summary)
        values (p_link_id, v_source, v_observed, v_entry - array['sourceId', 'observedAt'])
        on conflict (link_id, source_id) do nothing;
      if found then v_stored := v_stored + 1; else v_duplicate := v_duplicate + 1; end if;
    end if;
  end loop;

  return jsonb_build_object('stored', v_stored, 'duplicate', v_duplicate, 'older', v_older);
end;
$$;

revoke all on function public.combat_history_state(uuid), public.valid_combat_history_number(jsonb,numeric,numeric)
  from public, anon, authenticated, service_role;
revoke all on function public.find_owner_combat_history(uuid,text,text,text,text),
  public.own_character_combat_history(uuid,uuid,timestamptz,text), public.set_owner_combat_history(uuid,uuid,boolean,boolean),
  public.append_owner_combat_history(uuid,uuid,text,integer,jsonb) from public, anon, authenticated;
grant execute on function public.find_owner_combat_history(uuid,text,text,text,text),
  public.own_character_combat_history(uuid,uuid,timestamptz,text), public.set_owner_combat_history(uuid,uuid,boolean,boolean),
  public.append_owner_combat_history(uuid,uuid,text,integer,jsonb) to service_role;
