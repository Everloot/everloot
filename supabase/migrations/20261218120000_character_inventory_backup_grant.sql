-- The nightly backup reads character_inventory_grants and character_inventory_locations.
--
-- 20261207180000_owner_character_inventory.sql created both tables with row level security and revoked every API
-- role, but left out the follow-up that 20261110180000_backup_exporter_role.sql asks of each new table: GRANT SELECT
-- to backup_exporter and its read-all policy. The export has stopped at these tables since they went live
-- ("permission denied"). A grant alone is not enough: backup_exporter is NOBYPASSRLS, so without the policy it would
-- read zero rows and the dump would look complete without them. Same fix as
-- 20261209080000_armory_rank_snapshots_backup_grant.sql.
--
-- SELECT only, to backup_exporter only. anon, authenticated and service_role stay closed. No BYPASSRLS, no LOGIN,
-- no default privileges. Does nothing where the role does not exist. Safe to apply twice.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'backup_exporter') then
    grant select on public.character_inventory_grants, public.character_inventory_locations to backup_exporter;
    drop policy if exists backup_exporter_select on public.character_inventory_grants;
    create policy backup_exporter_select on public.character_inventory_grants
      for select to backup_exporter using (true);
    drop policy if exists backup_exporter_select on public.character_inventory_locations;
    create policy backup_exporter_select on public.character_inventory_locations
      for select to backup_exporter using (true);
  end if;
end $$;

-- Readback after apply (every row t):
--   select t, has_table_privilege('backup_exporter', 'public.' || t, 'SELECT') as exporter_reads,
--     not has_table_privilege('backup_exporter', 'public.' || t, 'INSERT,UPDATE,DELETE,TRUNCATE') as exporter_cannot_write,
--     not has_table_privilege('anon', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE')
--       and not has_table_privilege('authenticated', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE')
--       and not has_table_privilege('service_role', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE') as api_roles_closed,
--     exists (select 1 from pg_policies where schemaname = 'public' and tablename = t
--       and policyname = 'backup_exporter_select' and cmd = 'SELECT' and roles = array['backup_exporter']::name[]) as policy
--   from unnest(array['character_inventory_grants', 'character_inventory_locations']) t;
--
-- Rollback (by hand; drops no table or row):
--   drop policy if exists backup_exporter_select on public.character_inventory_grants;
--   drop policy if exists backup_exporter_select on public.character_inventory_locations;
--   revoke select on public.character_inventory_grants, public.character_inventory_locations from backup_exporter;
