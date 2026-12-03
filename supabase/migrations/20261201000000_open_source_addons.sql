-- A player's choice is tied to the actual GitHub sign-in row. Unlink deletes the
-- choice and linking a new GitHub account never inherits permission to publish.
create table if not exists public.open_source_credit (
  user_id uuid primary key references public.user_profiles(user_id) on delete cascade,
  auth_account_id uuid not null unique references public.auth_account(id) on delete cascade,
  github_login text not null check (github_login ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,38}$'),
  character_id uuid references public.character_links(id) on delete set null
);

create table if not exists public.open_source_seasons (
  project_id text not null check (project_id ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  season text not null check (season ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  computed_at timestamptz not null,
  recent jsonb not null check (jsonb_typeof(recent) = 'array'),
  primary key (project_id, season)
);

-- Only bots and opted-in users have stored scores. An unlink, opt-out or
-- account change deletes the old scores from every season by foreign key.
create table if not exists public.open_source_scores (
  project_id text not null,
  season text not null,
  github_id text not null check (github_id ~ '^[1-9][0-9]{0,18}$'),
  auth_account_id uuid references public.open_source_credit(auth_account_id) on delete cascade,
  score jsonb not null check (jsonb_typeof(score) = 'object'),
  check ((auth_account_id is null) = (jsonb_typeof(score -> 'botLogin') = 'string')),
  primary key (project_id, season, github_id),
  foreign key (project_id, season) references public.open_source_seasons(project_id, season) on delete cascade
);
create index if not exists open_source_scores_credit_idx on public.open_source_scores(auth_account_id);

alter table public.open_source_credit enable row level security;
alter table public.open_source_seasons enable row level security;
alter table public.open_source_scores enable row level security;
revoke all on public.open_source_credit, public.open_source_seasons, public.open_source_scores from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.open_source_credit, public.open_source_seasons, public.open_source_scores to service_role;

-- The view is requested only by server code. Every read checks current profile,
-- sign-in and character visibility, including for old season scores.
create or replace view public.open_source_public_credit with (security_invoker = true) as
select
  login.account_id as github_id,
  credit.github_login,
  profile.handle,
  profile.display_name,
  case when profile.show_characters and visibility.page_public then character.name end as character_name,
  case when profile.show_characters and visibility.page_public then character.realm end as character_realm
from public.open_source_credit credit
join public.auth_account login
  on login.id = credit.auth_account_id and login.user_id = credit.user_id and login.provider_id = 'github'
join public.user_profiles profile on profile.user_id = credit.user_id and profile.public_profile
left join public.character_links character
  on character.id = credit.character_id and character.user_id = credit.user_id and character.status = 'linked'
left join public.character_visibility visibility on visibility.link_id = character.id;

revoke all on public.open_source_public_credit from public, anon, authenticated, service_role;
grant select on public.open_source_public_credit to service_role;

create or replace function public.save_open_source_credit(
  p_user_id uuid, p_auth_account_id uuid, p_github_login text, p_character_id uuid
) returns boolean
language plpgsql security invoker set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 166201));
  if p_auth_account_id is null then
    delete from public.open_source_credit where user_id = p_user_id;
    return true;
  end if;

  -- Serialise two saves for the same profile and validate before clearing an
  -- existing choice. Deleting it on an account change also discards its XP.
  if not exists (
    select 1 from public.user_profiles profile
    join public.auth_account login
      on login.user_id = profile.user_id and login.id = p_auth_account_id and login.provider_id = 'github'
    where profile.user_id = p_user_id and profile.public_profile
      and (p_character_id is null or (profile.show_characters and exists (
        select from public.character_links l
        join public.character_visibility v on v.link_id = l.id and v.page_public
        where l.id = p_character_id and l.user_id = p_user_id and l.status = 'linked'
      )))
  ) then return false; end if;

  delete from public.open_source_credit where user_id = p_user_id and auth_account_id <> p_auth_account_id;
  insert into public.open_source_credit (user_id, auth_account_id, github_login, character_id)
    values (p_user_id, p_auth_account_id, p_github_login, p_character_id)
    on conflict (user_id) do update set
      github_login = excluded.github_login, character_id = excluded.character_id;
  return found;
end;
$$;

-- Only a newer complete refresh wins. Update the display login for current
-- consent rows only, so an unlinked account cannot reappear after a refresh.
create or replace function public.save_open_source_season(
  p_project_id text, p_season text, p_computed_at timestamptz, p_scores jsonb, p_recent jsonb, p_logins jsonb
) returns boolean
language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.open_source_seasons as s (project_id, season, computed_at, recent)
    values (p_project_id, p_season, p_computed_at, p_recent)
    on conflict (project_id, season) do update set
      computed_at = excluded.computed_at, recent = excluded.recent
    where s.computed_at < excluded.computed_at;
  if not found then return false; end if;

  delete from public.open_source_scores where project_id = p_project_id and season = p_season;
  insert into public.open_source_scores (project_id, season, github_id, auth_account_id, score)
    select p_project_id, p_season, entry ->> 'githubId', c.auth_account_id, entry - 'githubId'
    from pg_catalog.jsonb_array_elements(p_scores) as entry
    left join public.auth_account a on a.provider_id = 'github' and a.account_id = entry ->> 'githubId'
      and pg_catalog.jsonb_typeof(entry -> 'botLogin') = 'null'
    left join public.open_source_credit c on c.auth_account_id = a.id and c.user_id = a.user_id
    where c.auth_account_id is not null or pg_catalog.jsonb_typeof(entry -> 'botLogin') = 'string';

  -- An old season can contain an outdated login. Refresh it from current-season activity only.
  if p_season = to_char(p_computed_at at time zone 'UTC', 'YYYY-MM') then
    update public.open_source_credit c
    set github_login = p_logins ->> a.account_id
    from public.auth_account a
    where a.id = c.auth_account_id and a.user_id = c.user_id and a.provider_id = 'github'
      and p_logins ->> a.account_id ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,38}$'
      and c.github_login is distinct from p_logins ->> a.account_id;
  end if;
  return true;
end;
$$;

revoke all on function public.save_open_source_credit(uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.save_open_source_season(text, text, timestamptz, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_open_source_credit(uuid, uuid, text, uuid) to service_role;
grant execute on function public.save_open_source_season(text, text, timestamptz, jsonb, jsonb, jsonb) to service_role;

create or replace function public.read_open_source_board(p_project_id text, p_season text, p_bots boolean)
returns table (computed_at timestamptz, recent jsonb, entries jsonb)
language sql stable security invoker set search_path = ''
as $$
  select season.computed_at, season.recent, coalesce(board.entries, '[]'::jsonb)
  from public.open_source_seasons season
  cross join lateral (
    select jsonb_agg(
      jsonb_build_object('score', s.score, 'credit', to_jsonb(c) - 'github_id')
      order by (s.score ->> 'xp')::integer desc, (s.score ->> 'merges')::integer desc, s.github_id
    ) as entries
    from public.open_source_scores s
    left join public.open_source_public_credit c on c.github_id = s.github_id
    where s.project_id = season.project_id and s.season = season.season
      and (case when p_bots then s.auth_account_id is null else s.auth_account_id is not null and c.github_id is not null end)
  ) board
  where season.project_id = p_project_id and season.season = p_season
$$;
revoke all on function public.read_open_source_board(text, text, boolean) from public, anon, authenticated;
grant execute on function public.read_open_source_board(text, text, boolean) to service_role;
