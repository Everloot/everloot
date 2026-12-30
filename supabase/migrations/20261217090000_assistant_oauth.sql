-- Hosted assistant grants are separate from account keys and scoped to one character.
create table if not exists public.assistant_oauth_clients (
  id uuid primary key default gen_random_uuid(),
  redirect_uri text not null,
  auth_method text not null check (auth_method in ('none', 'client_secret_post', 'client_secret_basic')),
  secret_hash text,
  check ((auth_method = 'none') = (secret_hash is null))
);

create table if not exists public.assistant_oauth_grants (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.assistant_oauth_clients(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  link_id uuid not null references public.character_links(id) on delete cascade,
  resource text not null,
  expires_at timestamptz not null default now() + interval '30 days',
  code_hash text unique,
  code_challenge text,
  code_expires_at timestamptz not null default now() + interval '5 minutes',
  access_hash text unique,
  access_expires_at timestamptz,
  refresh_hash text,
  used_refresh_hashes text[] not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists assistant_oauth_grants_user_idx on public.assistant_oauth_grants(user_id);
create index if not exists assistant_oauth_grants_link_idx on public.assistant_oauth_grants(link_id);
alter table public.assistant_oauth_clients enable row level security;
alter table public.assistant_oauth_grants enable row level security;
revoke all on public.assistant_oauth_clients, public.assistant_oauth_grants from public, anon, authenticated, service_role;
grant select, insert on public.assistant_oauth_clients to service_role;
grant select, delete on public.assistant_oauth_grants to service_role;

create or replace function public.approve_assistant_grant(
  p_client_id uuid, p_user_id uuid, p_link_id uuid, p_resource text, p_code_hash text, p_challenge text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  -- The link lock serializes two approvals of the same character with inventory consent or unlinking.
  perform 1 from public.character_links where id = p_link_id and user_id = p_user_id and status = 'linked' for update;
  if not found or not exists (
    select 1 from public.character_inventory_grants where link_id = p_link_id and enabled
  ) then return false; end if;
  delete from public.assistant_oauth_grants where user_id = p_user_id and expires_at <= now();
  -- One live approval per registered client and character. Reconnecting replaces any previous approval.
  delete from public.assistant_oauth_grants
    where user_id = p_user_id and link_id = p_link_id and client_id = p_client_id;
  insert into public.assistant_oauth_grants (client_id, user_id, link_id, resource, code_hash, code_challenge)
    values (p_client_id, p_user_id, p_link_id, p_resource, p_code_hash, p_challenge);
  return true;
end;
$$;

-- Lock a refresh family so concurrent exchanges cannot both issue credentials.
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
    floor(extract(epoch from access_deadline - now()))::integer);
end;
$$;

revoke all on function public.approve_assistant_grant(uuid, uuid, uuid, text, text, text),
  public.exchange_assistant_grant(uuid, text, text, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.approve_assistant_grant(uuid, uuid, uuid, text, text, text),
  public.exchange_assistant_grant(uuid, text, text, text, uuid, text, text, text) to service_role;

create or replace function public.assistant_stock_characters(p_user_id uuid)
returns table(id uuid, name text, realm text) language sql stable security definer set search_path = '' as $$
  select l.id, l.name, l.realm from public.character_links l
    join public.character_inventory_grants g on g.link_id = l.id and g.enabled
    where l.user_id = p_user_id and l.status = 'linked'
    order by l.name, l.realm, l.id;
$$;
revoke all on function public.assistant_stock_characters(uuid) from public, anon, authenticated;
grant execute on function public.assistant_stock_characters(uuid) to service_role;

create or replace function public.disconnect_assistants_on_inventory_opt_out()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not new.enabled then
    delete from public.assistant_oauth_grants where link_id = new.link_id;
  end if;
  return new;
end;
$$;
revoke all on function public.disconnect_assistants_on_inventory_opt_out() from public, anon, authenticated;
drop trigger if exists disconnect_assistants_on_inventory_opt_out on public.character_inventory_grants;
create trigger disconnect_assistants_on_inventory_opt_out
  after update of enabled on public.character_inventory_grants for each row
  execute function public.disconnect_assistants_on_inventory_opt_out();
