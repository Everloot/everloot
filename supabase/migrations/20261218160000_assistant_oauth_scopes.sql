-- The player chooses which parts of one character an assistant may read. Existing grants keep item counts only.
alter table public.assistant_oauth_grants
  add column if not exists scopes text[] not null default '{read:stock}'
  constraint assistant_oauth_grants_scopes_check check (
    cardinality(scopes) between 1 and 4
    and scopes <@ array['read:stock', 'read:inventory', 'read:character', 'read:combat']::text[]
  );

create or replace function public.approve_assistant_access(
  p_client_id uuid, p_user_id uuid, p_link_id uuid, p_resource text, p_code_hash text, p_challenge text, p_scopes text[]
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_scopes text[];
begin
  select coalesce(array_agg(distinct s order by s), '{}') into v_scopes from unnest(p_scopes) s;
  if cardinality(v_scopes) = 0
    or not v_scopes <@ array['read:stock', 'read:inventory', 'read:character', 'read:combat']::text[] then
    return false;
  end if;
  -- The link lock serializes two approvals of the same character with inventory consent or unlinking.
  perform 1 from public.character_links where id = p_link_id and user_id = p_user_id and status = 'linked' for update;
  if not found then return false; end if;
  if v_scopes && array['read:stock', 'read:inventory']::text[] and not exists (
    select 1 from public.character_inventory_grants where link_id = p_link_id and enabled
  ) then return false; end if;
  delete from public.assistant_oauth_grants where user_id = p_user_id and expires_at <= now();
  -- One live approval per registered client and character. Reconnecting replaces any previous approval.
  delete from public.assistant_oauth_grants
    where user_id = p_user_id and link_id = p_link_id and client_id = p_client_id;
  insert into public.assistant_oauth_grants (client_id, user_id, link_id, resource, code_hash, code_challenge, scopes)
    values (p_client_id, p_user_id, p_link_id, p_resource, p_code_hash, p_challenge, v_scopes);
  return true;
end;
$$;
revoke all on function public.approve_assistant_access(uuid, uuid, uuid, text, text, text, text[]) from public, anon, authenticated;
grant execute on function public.approve_assistant_access(uuid, uuid, uuid, text, text, text, text[]) to service_role;

-- Same exchange as 20261217090000, now also reporting the granted scopes.
create or replace function public.exchange_assistant_grant(
  p_client_id uuid, p_resource text, p_code_hash text, p_challenge text,
  p_grant_id uuid, p_refresh_hash text, p_next_access text, p_next_refresh text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  grant_row public.assistant_oauth_grants%rowtype;
  access_deadline timestamptz;
begin
  if p_code_hash is not null then
    select * into grant_row from public.assistant_oauth_grants
      where code_hash = p_code_hash and code_challenge = p_challenge and code_expires_at > now()
        and client_id = p_client_id and resource = p_resource and expires_at > now()
      for update;
    if not found then return null; end if;
  else
    select * into grant_row from public.assistant_oauth_grants
      where id = p_grant_id and client_id = p_client_id and resource = p_resource and expires_at > now()
      for update;
    if not found or p_refresh_hash is null then return null; end if;
    if p_refresh_hash = any(grant_row.used_refresh_hashes) then
      delete from public.assistant_oauth_grants where id = grant_row.id;
      return null;
    end if;
    if grant_row.refresh_hash is distinct from p_refresh_hash then return null; end if;
  end if;
  update public.assistant_oauth_grants
    set code_hash = null, code_challenge = null, access_hash = p_next_access,
      access_expires_at = least(expires_at, now() + interval '1 hour'), refresh_hash = p_next_refresh,
      used_refresh_hashes = case when p_refresh_hash is null then used_refresh_hashes
        else array_append(used_refresh_hashes, p_refresh_hash) end
    where id = grant_row.id
    returning access_expires_at into access_deadline;
  return jsonb_build_object('id', grant_row.id, 'expires_in',
    floor(extract(epoch from access_deadline - now()))::integer, 'scope', array_to_string(grant_row.scopes, ' '));
end;
$$;

-- Every linked character the signed-in owner can approve, and whether its bag and bank sync is on.
create or replace function public.assistant_characters(p_user_id uuid)
returns table(id uuid, name text, realm text, inventory boolean) language sql stable security definer set search_path = '' as $$
  select l.id, l.name, l.realm, coalesce(g.enabled, false) from public.character_links l
    left join public.character_inventory_grants g on g.link_id = l.id
    where l.user_id = p_user_id and l.status = 'linked'
    order by l.name, l.realm, l.id;
$$;
revoke all on function public.assistant_characters(uuid) from public, anon, authenticated;
grant execute on function public.assistant_characters(uuid) to service_role;

-- Turning off bag and bank sync removes only those parts; a grant with nothing left is deleted.
create or replace function public.disconnect_assistants_on_inventory_opt_out()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not new.enabled then
    delete from public.assistant_oauth_grants
      where link_id = new.link_id and scopes <@ array['read:stock', 'read:inventory']::text[];
    update public.assistant_oauth_grants
      set scopes = array(select s from unnest(scopes) s where s <> all (array['read:stock', 'read:inventory']) order by s)
      where link_id = new.link_id and scopes && array['read:stock', 'read:inventory']::text[];
  end if;
  return new;
end;
$$;

-- A character claimed by another account is frozen: its assistant connections end.
create or replace function public.disconnect_assistants_on_link_freeze()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'linked' then
    delete from public.assistant_oauth_grants where link_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.disconnect_assistants_on_link_freeze() from public, anon, authenticated;
drop trigger if exists disconnect_assistants_on_link_freeze on public.character_links;
create trigger disconnect_assistants_on_link_freeze
  after update of status on public.character_links for each row
  execute function public.disconnect_assistants_on_link_freeze();
