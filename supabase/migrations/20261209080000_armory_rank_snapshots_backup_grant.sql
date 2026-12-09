-- The nightly backup reads armory_rank_snapshots.
--
-- 20261203104500_armory_rank_snapshots.sql created the table with row level security and revoked every API role,
-- but left out the follow-up that 20261110180000_backup_exporter_role.sql asks of each new table: GRANT SELECT to
-- backup_exporter and its read-all policy. Every export since has stopped at this table. A grant alone is not
-- enough: backup_exporter is NOBYPASSRLS, so without the policy it would read zero rows and the dump would look
-- complete without them. anon, authenticated and service_role stay closed.
--
-- Safe to apply twice.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'backup_exporter') then
    grant select on public.armory_rank_snapshots to backup_exporter;
    drop policy if exists backup_exporter_select on public.armory_rank_snapshots;
    create policy backup_exporter_select on public.armory_rank_snapshots
      for select to backup_exporter using (true);
  end if;
end $$;
