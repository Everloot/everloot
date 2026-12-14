-- After 20261209080000_armory_rank_snapshots_backup_grant.sql on the disposable backup database (backup-role.yml):
-- backup_exporter reads every row through its policy, and the API roles stay closed. Everything is rolled back.
begin;

do $$ begin
  if not has_table_privilege('backup_exporter', 'public.armory_rank_snapshots', 'SELECT') then
    raise exception 'backup_exporter cannot select armory_rank_snapshots';
  end if;
  if has_table_privilege('backup_exporter', 'public.armory_rank_snapshots', 'INSERT,UPDATE,DELETE') then
    raise exception 'backup_exporter can write armory_rank_snapshots';
  end if;
  if has_table_privilege('anon', 'public.armory_rank_snapshots', 'SELECT,INSERT,UPDATE,DELETE')
      or has_table_privilege('authenticated', 'public.armory_rank_snapshots', 'SELECT,INSERT,UPDATE,DELETE')
      or has_table_privilege('service_role', 'public.armory_rank_snapshots', 'SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'an API role can touch armory_rank_snapshots';
  end if;
  if (select count(*) from pg_policies where schemaname = 'public' and tablename = 'armory_rank_snapshots'
      and policyname = 'backup_exporter_select' and cmd = 'SELECT' and roles = array['backup_exporter']::name[]) <> 1 then
    raise exception 'backup_exporter_select policy is missing or wrong';
  end if;
end $$;

set local role backup_exporter;
do $$ begin
  if (select count(*) from public.armory_rank_snapshots) <> 1 then
    raise exception 'backup_exporter does not read the fixture row through row level security';
  end if;
end $$;
reset role;

rollback;
