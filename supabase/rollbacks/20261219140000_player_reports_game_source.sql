-- Everloot: rollback for migrations/20261219140000_player_reports_game_source.sql. Never applied automatically;
-- run it by hand, with the owner's yes, like the migration itself, as one file (psql -f). It may run more than once.
--
-- Safe at any time. Step 1 stops new game reports and triage at once. A game report that is waiting or was
-- dismissed is never released to the filing job by this rollback: the filing read keeps its filter for as long as a
-- game row exists.
--
-- Step 2 reverses the table change only when no game report was ever stored. Once game rows exist, the columns and
-- the filtered filing read stay, form reports keep filing exactly as before, and the step only reports that it kept
-- them. Removing game rows to allow the full reversal is a deletion and needs its own owner approval.

-- One transaction. The lock comes first: SHARE ROW EXCLUSIVE waits for every report write already in flight (form or
-- game) to commit, and holds off new ones and triage updates until the commit, so the zero-game check and the
-- reversal see the same rows. Readers are not blocked until the column drop. Writers wait for the few milliseconds
-- the rollback takes; a form report sent meanwhile is stored right after it.
begin;
lock table public.player_reports in share row exclusive mode;

-- Step 1: no new game reports, no triage decisions.
drop function if exists public.submit_game_report(text, text, text, text, text, text, text);
drop function if exists public.game_reports_to_triage(integer);
drop function if exists public.triage_game_report(uuid, text);

-- Step 2: the full reversal, guarded on zero game rows.
do $$
declare
  v_has_game boolean;
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'player_reports' and column_name = 'source') then
    return; -- already reversed
  end if;
  execute 'select exists (select 1 from public.player_reports where source = ''game'')' into v_has_game;
  if v_has_game then
    raise notice 'game reports exist: kept the source and triage columns and the filtered filing read';
    return;
  end if;

  drop function if exists public.unfiled_player_reports(integer);
  execute $f$
    create function public.unfiled_player_reports(p_limit integer default 20)
    returns table (id uuid, created_at timestamptz, area text, tool text, what text, steps text, status_block text, page text)
    language sql security definer set search_path = public stable as $body$
      select r.id, r.created_at, r.area, r.tool, r.what, r.steps, r.status_block, r.page
      from public.player_reports r
      where r.filed_at is null
      order by r.created_at
      limit greatest(1, least(coalesce(p_limit, 20), 50));
    $body$
  $f$;
  revoke all on function public.unfiled_player_reports(integer) from public, anon, authenticated;
  grant execute on function public.unfiled_player_reports(integer) to service_role;

  drop index if exists public.player_reports_game_report_key;
  drop index if exists public.player_reports_game_install_idx;
  drop index if exists public.player_reports_untriaged_idx;
  alter table public.player_reports
    drop constraint if exists player_reports_source_check,
    drop constraint if exists player_reports_client_report_id_check,
    drop constraint if exists player_reports_triage_check,
    drop constraint if exists player_reports_install_hash_check,
    drop column if exists source,
    drop column if exists install_hash,
    drop column if exists client_report_id,
    drop column if exists triage,
    drop column if exists triaged_at;
end $$;

commit;
