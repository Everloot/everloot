-- Everloot: player reports sent from inside the game, held for triage.
-- The addon saves a report in the game's saved file; the Desktop App or the upload page sends it with the next
-- upload, and the intake stores it through `submit_game_report` below. Unlike the /report form, a game report never
-- passes a human check, so it is held: the filing job (scripts/file_player_reports.py) skips it until someone on
-- /ops/reports chooses "file". A dismissed report is never filed.
--
-- What changes for the form: nothing. `submit_player_report` is untouched; its rows get source 'form' by default and
-- file exactly as before.
--
-- New private columns, never returned to the filing job:
--   install_hash      a keyed hash of the install id (made by the site, like ip_hash), only to count the daily cap
--   client_report_id  the id the addon gave the report, so a re-sent copy is stored once

alter table public.player_reports
  add column if not exists source text not null default 'form',
  add column if not exists install_hash text not null default '',
  add column if not exists client_report_id text,
  add column if not exists triage text,
  add column if not exists triaged_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'player_reports_source_check') then
    alter table public.player_reports add constraint player_reports_source_check check (source in ('form', 'game'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'player_reports_client_report_id_check') then
    alter table public.player_reports add constraint player_reports_client_report_id_check
      check (client_report_id is null or client_report_id ~ '^[A-Za-z0-9-]{8,64}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'player_reports_triage_check') then
    alter table public.player_reports add constraint player_reports_triage_check
      check ((triage is null and triaged_at is null) or (triage in ('file', 'dismiss') and triaged_at is not null));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'player_reports_install_hash_check') then
    alter table public.player_reports add constraint player_reports_install_hash_check check (length(install_hash) <= 64);
  end if;
end $$;

-- One copy per report the addon made, per install.
create unique index if not exists player_reports_game_report_key
  on public.player_reports (install_hash, client_report_id) where client_report_id is not null;
-- The daily cap and the triage queue read game rows by install and by age.
create index if not exists player_reports_game_install_idx
  on public.player_reports (install_hash, created_at) where source = 'game';
create index if not exists player_reports_untriaged_idx
  on public.player_reports (created_at) where source = 'game' and triage is null;

-- Stores one game report after the same checks as the form, at most 5 per install in any 24 hours.
-- Returns 'stored', 'duplicate' (this install already sent that report id; nothing changes) or 'capped' (the
-- install reached the daily cap; nothing is stored). A bad field raises 22023 like the form's function.
create or replace function public.submit_game_report(
  p_install_hash text, p_client_report_id text, p_area text, p_tool text, p_what text, p_steps text, p_status_block text
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_daily_cap constant integer := 5;
  v_id uuid;
begin
  if p_install_hash is null or length(p_install_hash) not between 16 and 64 then
    raise exception 'install hash required' using errcode = '22023';
  end if;
  if p_client_report_id is null or p_client_report_id !~ '^[A-Za-z0-9-]{8,64}$' then
    raise exception 'report id required' using errcode = '22023';
  end if;
  if p_area is null or p_area not in ('addon', 'site', 'desktop', 'data') then
    raise exception 'unknown area' using errcode = '22023';
  end if;
  if p_tool is null or length(trim(p_tool)) not between 1 and 80 then
    raise exception 'unknown tool' using errcode = '22023';
  end if;
  if p_what is null or length(trim(p_what)) not between 20 and 4000 then
    raise exception 'what happened must be 20 to 4000 characters' using errcode = '22023';
  end if;
  if length(coalesce(p_steps, '')) > 4000 or length(coalesce(p_status_block, '')) > 8000 then
    raise exception 'a field is too long' using errcode = '22023';
  end if;

  -- One install at a time, so two uploads at once cannot both pass the cap.
  perform pg_advisory_xact_lock(hashtextextended('submit_game_report:' || p_install_hash, 0));

  if exists (select 1 from public.player_reports
             where install_hash = p_install_hash and client_report_id = p_client_report_id) then
    return 'duplicate';
  end if;
  if (select count(*) from public.player_reports
      where source = 'game' and install_hash = p_install_hash and created_at > now() - interval '24 hours') >= v_daily_cap then
    return 'capped';
  end if;

  insert into public.player_reports (source, install_hash, client_report_id, area, tool, what, steps, status_block)
  values ('game', p_install_hash, p_client_report_id, p_area, trim(p_tool), trim(p_what), coalesce(trim(p_steps), ''),
          coalesce(p_status_block, ''))
  on conflict (install_hash, client_report_id) where client_report_id is not null do nothing
  returning id into v_id;
  return case when v_id is null then 'duplicate' else 'stored' end;
end;
$$;

-- The filing job's read now skips game reports until triage chose "file", and says where each report came from.
-- The return shape gains `source`, so the function is dropped and made again (and its grant with it).
drop function if exists public.unfiled_player_reports(integer);
create function public.unfiled_player_reports(p_limit integer default 20)
returns table (id uuid, created_at timestamptz, area text, tool text, what text, steps text, status_block text, page text, source text)
language sql security definer set search_path = public stable as $$
  select r.id, r.created_at, r.area, r.tool, r.what, r.steps, r.status_block, r.page, r.source
  from public.player_reports r
  where r.filed_at is null
    and (r.source = 'form' or r.triage = 'file')
  order by r.created_at
  limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;

-- The /ops/reports queue: game reports nobody has triaged yet, oldest first. The hashes are not returned.
create or replace function public.game_reports_to_triage(p_limit integer default 50)
returns table (id uuid, created_at timestamptz, area text, tool text, what text, steps text, status_block text)
language sql security definer set search_path = public stable as $$
  select r.id, r.created_at, r.area, r.tool, r.what, r.steps, r.status_block
  from public.player_reports r
  where r.source = 'game' and r.triage is null
  order by r.created_at
  limit greatest(1, least(coalesce(p_limit, 50), 100));
$$;

-- Records a triage decision on a game report: 'file' lets the filing job pick it up, 'dismiss' keeps it private for
-- good. True when the report was waiting and is now decided; false when it was already decided, is a form report,
-- or does not exist, so a double click never changes a decision.
create or replace function public.triage_game_report(p_id uuid, p_decision text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  if p_decision is null or p_decision not in ('file', 'dismiss') then
    raise exception 'decision must be file or dismiss' using errcode = '22023';
  end if;
  update public.player_reports set triage = p_decision, triaged_at = now()
  where id = p_id and source = 'game' and triage is null;
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

revoke all on function public.submit_game_report(text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.unfiled_player_reports(integer) from public, anon, authenticated;
revoke all on function public.game_reports_to_triage(integer) from public, anon, authenticated;
revoke all on function public.triage_game_report(uuid, text) from public, anon, authenticated;
grant execute on function public.submit_game_report(text, text, text, text, text, text, text) to service_role;
grant execute on function public.unfiled_player_reports(integer) to service_role;
grant execute on function public.game_reports_to_triage(integer) to service_role;
grant execute on function public.triage_game_report(uuid, text) to service_role;
