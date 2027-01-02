import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

/**
 * Every ordinary public table must reach the nightly backup, or be excluded on purpose.
 *
 * backup_exporter is NOBYPASSRLS and has no default privileges (20261110180000_backup_exporter_role.sql), so each new
 * table needs its own GRANT SELECT plus a `backup_exporter_select` read-all policy. Three times a table shipped without
 * them (players, armory_rank_snapshots, the character inventory tables) and the export stopped. This applies every
 * migration in file order and fails on any table that is neither covered nor listed below.
 */

// Never backed up, with the reason. Matches supabase/tests/backup_exporter.sql.
const EXCLUDED: Record<string, string> = {
  players: "privacy: account e-mail and identity rows stay out of the dump",
  link_codes: "privacy: short-lived character link codes",
  settled_fact_voters: "privacy: who voted on which fact",
  blizzard_auction_houses: "Blizzard terms: auction data may not be kept past 30 days, and backups outlive that",
  blizzard_auction_prices: "Blizzard terms: auction data may not be kept past 30 days, and backups outlive that",
  assistant_oauth_clients: "sign-in secrets/tokens, owner decision 2026-12-18",
  assistant_oauth_grants: "sign-in secrets/tokens, owner decision 2026-12-18",
};

// Not covered by any migration and not yet decided. Each one needs the owner to choose: grant + policy, or a permanent
// exclusion. Empty since the owner decision of 2026-12-18 (20261218130000_remaining_tables_backup_grant.sql).
const PENDING_OWNER_DECISION: Record<string, string> = {};

// Decided (back them up), but not in production yet on 2026-12-19. Owner decision 2026-12-19: each gets its grant and
// read-all policy in its own later change, not in 20261218130000_remaining_tables_backup_grant.sql. Remove a table
// from here in the same PR that grants it.
const AWAITING_OWN_GRANT: Record<string, string> = {
  ops_upload_attributions: "created by 20261112184615_operations_attribution.sql; grant ships with its own change",
  ops_daily_totals: "created by 20261112185248_operations_activity.sql; grant ships with its own change",
  ops_install_days: "created by 20261112185248_operations_activity.sql; grant ships with its own change",
  ops_state: "created by 20261112185248_operations_activity.sql; grant ships with its own change",
  character_combat_history: "created by 20261208120000_owner_combat_history.sql; grant ships with its own change",
  character_combat_history_settings: "created by 20261208120000_owner_combat_history.sql; grant ships with its own change",
};

const MIGRATIONS = new URL("../../supabase/migrations/", import.meta.url);

/** File order, as a fresh database gets them. CONCURRENTLY cannot run in PGlite's per-script transaction. */
function migrations(skip: string[] = []): { name: string; sql: string }[] {
  return readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith(".sql") && !skip.includes(name))
    .sort()
    .map((name) => ({ name, sql: readFileSync(new URL(name, MIGRATIONS), "utf8").replaceAll(/\bconcurrently /gi, "") }));
}

type Coverage = { table: string; reads: boolean; rls: boolean; policy: boolean; writes: boolean };

/**
 * `policy` is true only for the canonical read-all policy: permissive, FOR SELECT, TO backup_exporter, USING (true),
 * and no restrictive policy that applies to backup_exporter (directly or through PUBLIC). A policy with the right name
 * that filters rows would leave the backup silently incomplete.
 */
async function coverage(skip: string[] = [], after = ""): Promise<Coverage[]> {
  const db = new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role; create role backup_exporter;");
    for (const { name, sql } of migrations(skip)) {
      try {
        await db.exec(sql);
      } catch (error) {
        throw new Error(`${name}: ${(error as Error).message}`);
      }
    }
    if (after) await db.exec(after);
    const { rows } = await db.query<Coverage>(`
      select c.relname as table,
        has_table_privilege('backup_exporter', c.oid, 'SELECT') as reads,
        c.relrowsecurity as rls,
        exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
          and p.policyname = 'backup_exporter_select' and p.permissive = 'PERMISSIVE' and p.cmd = 'SELECT'
          and p.roles = array['backup_exporter']::name[] and p.qual = 'true')
        and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
          and p.permissive = 'RESTRICTIVE' and p.cmd in ('SELECT', 'ALL')
          and (p.roles && array['backup_exporter', 'public']::name[])) as policy,
        has_table_privilege('backup_exporter', c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as writes
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p')
      order by c.relname`);
    return rows;
  } finally {
    await db.close();
  }
}

/** One line per problem; empty when every table is covered or listed. */
function problems(tables: Coverage[]): string[] {
  const listed = { ...EXCLUDED, ...PENDING_OWNER_DECISION, ...AWAITING_OWN_GRANT };
  const names = new Set(tables.map((t) => t.table));
  const out: string[] = [];
  for (const t of tables) {
    if (t.writes) out.push(`${t.table}: backup_exporter can write it; it must be SELECT only`);
    // Both, even with row level security off: a table that turns RLS on later would otherwise drop out of the dump.
    const covered = t.reads && t.policy;
    if (t.table in EXCLUDED && t.reads) {
      out.push(`${t.table}: excluded (${EXCLUDED[t.table]}) but backup_exporter can read it`);
    } else if (t.table in PENDING_OWNER_DECISION && t.reads) {
      out.push(
        `${t.table}: pending owner decision, but backup_exporter can now read it. Record the decision: move it out of ` +
          `PENDING_OWNER_DECISION (backed up with the read-all policy) or into EXCLUDED with a reason, in the same PR.`,
      );
    } else if (t.table in AWAITING_OWN_GRANT && t.reads) {
      out.push(`${t.table}: awaiting its own grant, but backup_exporter can now read it. Remove it from ` +
        `AWAITING_OWN_GRANT in the same PR.`);
    } else if (!covered && !(t.table in listed)) {
      out.push(
        `${t.table}: not in the nightly backup` + (t.reads ? " (SELECT is granted but the read-all policy is missing, " +
          "filtered or restricted, so the dump would miss rows)" : "") + `. Add a migration that grants SELECT to ` +
          `backup_exporter and creates the permissive backup_exporter_select policy FOR SELECT USING (true) (see ` +
          `20261218120000_character_inventory_backup_grant.sql), or add the table to EXCLUDED in ` +
          `kb/test/backup-coverage-sql.test.ts with a reason.`,
      );
    }
  }
  for (const name of Object.keys(listed)) {
    if (!names.has(name)) out.push(`${name}: on an exclusion list but no such table; remove it from the list`);
  }
  return out;
}

test("every public table is readable by backup_exporter through its policy, or excluded with a reason", async () => {
  expect(problems(await coverage())).toEqual([]);
}, 120_000);

test("the inventory backup grant applies twice and the exporter reads rows but cannot write", async () => {
  const db = new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role; create role backup_exporter;");
    for (const { sql } of migrations()) await db.exec(sql);
    await db.exec(readFileSync(new URL("20261218120000_character_inventory_backup_grant.sql", MIGRATIONS), "utf8"));
    await db.exec(readFileSync(new URL("../../supabase/tests/character_inventory_backup.sql", import.meta.url), "utf8"));
  } finally {
    await db.close();
  }
}, 120_000);

test("the guard names the character inventory tables when their backup grant is missing", async () => {
  expect(problems(await coverage(["20261218120000_character_inventory_backup_grant.sql"]))).toEqual([
    expect.stringMatching(/^character_inventory_grants: not in the nightly backup\. Add a migration that grants SELECT/),
    expect.stringMatching(/^character_inventory_locations: not in the nightly backup\. Add a migration that grants SELECT/),
  ]);
}, 120_000);

test("a backup_exporter_select policy that filters rows does not count as covered", async () => {
  const filtered = `
    drop policy backup_exporter_select on public.character_inventory_grants;
    create policy backup_exporter_select on public.character_inventory_grants for select to backup_exporter using (enabled);
    drop policy backup_exporter_select on public.character_inventory_locations;
    create policy backup_exporter_select on public.character_inventory_locations as restrictive
      for select to backup_exporter using (true);`;
  const restricted = `
    create policy hide_some on public.character_inventory_grants as restrictive for all to public using (enabled);`;
  const missesRows = (table: string) =>
    expect.stringMatching(new RegExp(`^${table}: not in the nightly backup \\(SELECT is granted but the read-all policy`));
  expect(problems(await coverage([], filtered))).toEqual([
    missesRows("character_inventory_grants"),
    missesRows("character_inventory_locations"),
  ]);
  expect(problems(await coverage([], restricted))).toEqual([missesRows("character_inventory_grants")]);
}, 120_000);

test("a table without row level security still needs the read-all policy, not SELECT alone", async () => {
  const noRls = `create table public.backup_guard_no_rls (id int primary key);
    grant select on public.backup_guard_no_rls to backup_exporter;`;
  expect(problems(await coverage([], noRls))).toEqual([
    expect.stringMatching(/^backup_guard_no_rls: not in the nightly backup \(SELECT is granted but the read-all policy/),
  ]);
  const withPolicy = `${noRls}
    create policy backup_exporter_select on public.backup_guard_no_rls for select to backup_exporter using (true);`;
  expect(problems(await coverage([], withPolicy))).toEqual([]);
}, 120_000);

test("an excluded sign-in table fails on any new SELECT grant, naming the table", async () => {
  expect(problems(await coverage([], "grant select on public.assistant_oauth_grants to backup_exporter;"))).toEqual([
    expect.stringMatching(/^assistant_oauth_grants: excluded \(sign-in secrets\/tokens, owner decision 2026-12-18\) but/),
  ]);
}, 120_000);

const REMAINING = "20261218130000_remaining_tables_backup_grant.sql";

test("the remaining-tables backup grant applies twice and stays covered", async () => {
  const again = readFileSync(new URL(REMAINING, MIGRATIONS), "utf8");
  expect(problems(await coverage([], again))).toEqual([]);
}, 120_000);

const FIVE = ["armory_lookup_misses", "data_revisions", "guild_editors", "guild_profiles", "player_reports"];

test("with all eleven tables present, the remaining-tables grant opens only the five live ones", async () => {
  const tables = await coverage();
  const byName = new Map(tables.map((t) => [t.table, t]));
  for (const t of [...FIVE, ...Object.keys(AWAITING_OWN_GRANT)]) expect(byName.has(t), t).toBe(true);
  for (const t of FIVE) expect({ t, reads: byName.get(t)?.reads, policy: byName.get(t)?.policy }).toEqual({ t, reads: true, policy: true });
  for (const t of Object.keys(AWAITING_OWN_GRANT)) {
    expect({ t, reads: byName.get(t)?.reads, policy: byName.get(t)?.policy }).toEqual({ t, reads: false, policy: false });
  }
  for (const t of ["assistant_oauth_clients", "assistant_oauth_grants"]) expect(byName.get(t)?.reads, t).toBe(false);
}, 120_000);

test("the remaining-tables grant applies on a database without the six later tables", async () => {
  // Production on 2026-12-19: the migrations that create these six were not applied there.
  const drop = Object.keys(AWAITING_OWN_GRANT).map((t) => `drop table if exists public.${t} cascade;`).join("\n");
  const grant = readFileSync(new URL(REMAINING, MIGRATIONS), "utf8");
  const tables = await coverage([REMAINING], `${drop}\n${grant}`);
  const names = tables.map((t) => t.table);
  for (const t of Object.keys(AWAITING_OWN_GRANT)) expect(names, t).not.toContain(t);
  expect(problems(tables)).toEqual(
    Object.keys(AWAITING_OWN_GRANT).map((t) => `${t}: on an exclusion list but no such table; remove it from the list`),
  );
}, 120_000);

test("the guard names the five decided tables when their backup grant is missing", async () => {
  const missing = (table: string) =>
    expect.stringMatching(new RegExp(`^${table}: not in the nightly backup\\. Add a migration that grants SELECT`));
  expect(problems(await coverage([REMAINING]))).toEqual(FIVE.map(missing));
}, 120_000);

test("a table awaiting its own grant fails the guard once it is granted, until it leaves the list", async () => {
  const granted = `grant select on public.ops_state to backup_exporter;
    create policy backup_exporter_select on public.ops_state for select to backup_exporter using (true);`;
  expect(problems(await coverage([], granted))).toEqual([
    expect.stringMatching(/^ops_state: awaiting its own grant, but backup_exporter can now read it/),
  ]);
}, 120_000);
