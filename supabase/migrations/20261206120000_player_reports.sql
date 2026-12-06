-- Everloot: player reports from the /report form.
-- A report is what a player typed on everloot.app/report: where, which tool, what happened, how to make it happen
-- again, the block /everloot report printed or the page, and an optional email for one follow-up question. The
-- filing job (scripts/file_player_reports.py) turns each row into a public GitHub issue and records its number; the
-- email, the address hash and the user agent never leave this table. RLS is on with no policies: only the service
-- role (the site's server route and the job) reads or writes, through the three functions below.

create table public.player_reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  area text not null check (area in ('addon', 'site', 'desktop', 'data')),
  tool text not null check (length(tool) between 1 and 80),
  what text not null check (length(what) between 20 and 4000),
  steps text not null default '' check (length(steps) <= 4000),
  status_block text not null default '' check (length(status_block) <= 8000),
  page text not null default '' check (length(page) <= 500),
  email text check (email is null or (length(email) <= 200 and email ~ '^[^[:space:]@]+@[^[:space:]@.]+(\.[^[:space:]@.]+)+$')),
  ip_hash text not null default '',
  user_agent text not null default '' check (length(user_agent) <= 300),
  issue_number integer check (issue_number is null or issue_number > 0),
  filed_at timestamptz
);
create index player_reports_unfiled_idx on public.player_reports (created_at) where filed_at is null;
alter table public.player_reports enable row level security;

-- Stores one report after the same checks the route makes; the empty strings and a blank email become their
-- defaults so a row never carries ''. Returns the new id.
create or replace function public.submit_player_report(
  p_area text, p_tool text, p_what text, p_steps text, p_status_block text, p_page text,
  p_email text, p_ip_hash text, p_user_agent text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if p_area is null or p_area not in ('addon', 'site', 'desktop', 'data') then
    raise exception 'unknown area' using errcode = '22023';
  end if;
  if p_tool is null or length(trim(p_tool)) not between 1 and 80 then
    raise exception 'unknown tool' using errcode = '22023';
  end if;
  if p_what is null or length(trim(p_what)) not between 20 and 4000 then
    raise exception 'what happened must be 20 to 4000 characters' using errcode = '22023';
  end if;
  if length(coalesce(p_steps, '')) > 4000 or length(coalesce(p_status_block, '')) > 8000 or length(coalesce(p_page, '')) > 500 then
    raise exception 'a field is too long' using errcode = '22023';
  end if;
  if p_email is not null and length(trim(p_email)) > 0
     and not (length(p_email) <= 200 and p_email ~ '^[^[:space:]@]+@[^[:space:]@.]+(\.[^[:space:]@.]+)+$') then
    raise exception 'invalid email' using errcode = '22023';
  end if;
  insert into public.player_reports (area, tool, what, steps, status_block, page, email, ip_hash, user_agent)
  values (p_area, trim(p_tool), trim(p_what), coalesce(trim(p_steps), ''), coalesce(p_status_block, ''), coalesce(trim(p_page), ''),
          nullif(trim(coalesce(p_email, '')), ''), coalesce(p_ip_hash, ''), left(coalesce(p_user_agent, ''), 300))
  returning id into v_id;
  return v_id;
end;
$$;

-- The oldest reports no issue was filed for, for the filing job; the email, the address hash and the user agent
-- are not returned.
create or replace function public.unfiled_player_reports(p_limit integer default 20)
returns table (id uuid, created_at timestamptz, area text, tool text, what text, steps text, status_block text, page text)
language sql security definer set search_path = public stable as $$
  select r.id, r.created_at, r.area, r.tool, r.what, r.steps, r.status_block, r.page
  from public.player_reports r
  where r.filed_at is null
  order by r.created_at
  limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;

-- Records the issue a report became. True when the row was unfiled and is now marked; false when it was already
-- filed, so a job that runs twice never files twice.
create or replace function public.mark_player_report_filed(p_id uuid, p_issue integer)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  if p_issue is null or p_issue <= 0 then
    raise exception 'issue number required' using errcode = '22023';
  end if;
  update public.player_reports set issue_number = p_issue, filed_at = now()
  where id = p_id and filed_at is null;
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.submit_player_report(text, text, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.unfiled_player_reports(integer) from public, anon, authenticated;
revoke all on function public.mark_player_report_filed(uuid, integer) from public, anon, authenticated;
grant execute on function public.submit_player_report(text, text, text, text, text, text, text, text, text) to service_role;
grant execute on function public.unfiled_player_reports(integer) to service_role;
grant execute on function public.mark_player_report_filed(uuid, integer) to service_role;
