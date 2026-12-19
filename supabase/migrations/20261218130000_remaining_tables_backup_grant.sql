-- The nightly backup reads the eleven public tables that no migration had covered yet.
--
-- Owner decision 2026-12-18 (issue #2089): back up every table that was pending a decision, except the two sign-in
-- tables assistant_oauth_clients and assistant_oauth_grants, which stay out of the dump on purpose (sign-in
-- secrets/tokens). Each table gets what 20261110180000_backup_exporter_role.sql asks of a new table: GRANT SELECT to
-- backup_exporter and the read-all policy. backup_exporter is NOBYPASSRLS, so a grant without the policy would read
-- zero rows on a table with row level security. Same pattern as 20261218120000_character_inventory_backup_grant.sql.
--
-- SELECT only, to backup_exporter only. Grants and policies for anon, authenticated and service_role are unchanged.
-- No BYPASSRLS, no LOGIN, no default privileges, no row is read or changed. Does nothing where the role does not
-- exist. Safe to apply twice.
--
-- A table that does not exist yet is skipped with a NOTICE, not an error. Production on 2026-12-19 lacked the six
-- tables from 20261112184615_operations_attribution.sql, 20261112185248_operations_activity.sql and
-- 20261208120000_owner_combat_history.sql, which are dated earlier but were not applied there. Those migrations do not
-- grant backup_exporter themselves, so apply this file again after they land (it is safe twice); until then the
-- nightly backup reports a closed table as failed rather than skipping it.
--
-- Rollback (by hand; drops no table or row): for each table t in the list below,
--   drop policy if exists backup_exporter_select on public.<t>;
--   revoke select on public.<t> from backup_exporter;
do $$
declare
  t text;
begin
  if exists (select 1 from pg_roles where rolname = 'backup_exporter') then
    foreach t in array array[
      'armory_lookup_misses', 'character_combat_history', 'character_combat_history_settings', 'data_revisions',
      'guild_editors', 'guild_profiles', 'ops_daily_totals', 'ops_install_days', 'ops_state',
      'ops_upload_attributions', 'player_reports'
    ] loop
      if to_regclass(format('public.%I', t)) is null then
        raise notice 'backup_exporter grant skipped for public.%: table does not exist yet', t;
        continue;
      end if;
      execute format('grant select on public.%I to backup_exporter', t);
      execute format('drop policy if exists backup_exporter_select on public.%I', t);
      execute format('create policy backup_exporter_select on public.%I for select to backup_exporter using (true)', t);
    end loop;
  end if;
end $$;

-- Readback after apply (every row t, 11 rows; where a table is missing, drop it from the list first, because
-- has_table_privilege errors on a missing table):
--   select t, has_table_privilege('backup_exporter', 'public.' || t, 'SELECT') as exporter_reads,
--     not has_table_privilege('backup_exporter', 'public.' || t, 'INSERT,UPDATE,DELETE,TRUNCATE') as exporter_cannot_write,
--     exists (select 1 from pg_policies where schemaname = 'public' and tablename = t
--       and policyname = 'backup_exporter_select' and cmd = 'SELECT' and roles = array['backup_exporter']::name[]
--       and qual = 'true') as policy
--   from unnest(array['armory_lookup_misses', 'character_combat_history', 'character_combat_history_settings',
--     'data_revisions', 'guild_editors', 'guild_profiles', 'ops_daily_totals', 'ops_install_days', 'ops_state',
--     'ops_upload_attributions', 'player_reports']) t;
--
-- And the sign-in tables stay closed (both rows f):
--   select t, has_table_privilege('backup_exporter', 'public.' || t, 'SELECT')
--   from unnest(array['assistant_oauth_clients', 'assistant_oauth_grants']) t;
