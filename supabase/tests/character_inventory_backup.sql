-- After 20261218120000_character_inventory_backup_grant.sql on a disposable database with both inventory tables
-- (backup-role.yml style, or the real 20261207180000 migration): backup_exporter reads every row through its policy,
-- cannot write, and the API roles stay closed. Everything is rolled back.
begin;

-- One row per table, as the table owner. The link foreign key is dropped inside this transaction only, so the test
-- does not depend on the account and link tables' columns.
alter table public.character_inventory_grants drop constraint if exists character_inventory_grants_link_id_fkey;
insert into public.character_inventory_grants (link_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.character_inventory_locations (link_id, location, captured_at, items)
  values ('00000000-0000-0000-0000-0000000000a1', 'bags', now(), '[]'::jsonb);

do $$
declare
  t text;
  role_name text;
begin
  foreach t in array array['character_inventory_grants', 'character_inventory_locations'] loop
    if not has_table_privilege('backup_exporter', 'public.' || t, 'SELECT') then
      raise exception 'backup_exporter cannot select %', t;
    end if;
    if has_table_privilege('backup_exporter', 'public.' || t, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
      raise exception 'backup_exporter can write %', t;
    end if;
    foreach role_name in array array['anon', 'authenticated', 'service_role'] loop
      if has_table_privilege(role_name, 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
        raise exception '% can touch %', role_name, t;
      end if;
    end loop;
    if (select count(*) from pg_policies where schemaname = 'public' and tablename = t
        and policyname = 'backup_exporter_select' and cmd = 'SELECT' and roles = array['backup_exporter']::name[]
        and qual = 'true') <> 1 then
      raise exception 'backup_exporter_select policy on % is missing or wrong', t;
    end if;
    if (select count(*) from pg_policies where schemaname = 'public' and tablename = t) <> 1 then
      raise exception 'unexpected extra policy on %', t;
    end if;
  end loop;
end $$;

set local role backup_exporter;
do $$ begin
  if (select count(*) from public.character_inventory_grants) <> 1
      or (select count(*) from public.character_inventory_locations) <> 1 then
    raise exception 'backup_exporter does not read the inventory rows through row level security';
  end if;
  begin
    delete from public.character_inventory_locations;
    raise exception 'backup_exporter deleted inventory rows';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

rollback;
