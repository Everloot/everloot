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
};

// Not covered by any migration today. Each one needs the owner to choose: grant + policy, or a permanent exclusion.
const PENDING_OWNER_DECISION: Record<string, string> = {
  armory_lookup_misses: "pending owner decision",
  assistant_oauth_clients: "pending owner decision",
  assistant_oauth_grants: "pending owner decision",
  character_combat_history: "pending owner decision",
  character_combat_history_settings: "pending owner decision",
  data_revisions: "pending owner decision",
  guild_editors: "pending owner decision",
  guild_profiles: "pending owner decision",
  ops_daily_totals: "pending owner decision",
  ops_install_days: "pending owner decision",
  ops_state: "pending owner decision",
  ops_upload_attributions: "pending owner decision",
  player_reports: "pending owner decision",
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

async function coverage(skip: string[] = []): Promise<Coverage[]> {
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
    const { rows } = await db.query<Coverage>(`
      select c.relname as table,
        has_table_privilege('backup_exporter', c.oid, 'SELECT') as reads,
        c.relrowsecurity as rls,
        exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
          and p.policyname = 'backup_exporter_select' and p.cmd = 'SELECT'
          and p.roles = array['backup_exporter']::name[]) as policy,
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
  const listed = { ...EXCLUDED, ...PENDING_OWNER_DECISION };
  const names = new Set(tables.map((t) => t.table));
  const out: string[] = [];
  for (const t of tables) {
    if (t.writes) out.push(`${t.table}: backup_exporter can write it; it must be SELECT only`);
    const covered = t.reads && (t.policy || !t.rls);
    if (t.table in EXCLUDED && t.reads) {
      out.push(`${t.table}: excluded (${EXCLUDED[t.table]}) but backup_exporter can read it`);
    } else if (covered && t.table in PENDING_OWNER_DECISION) {
      out.push(`: now in the backup; remove it from PENDING_OWNER_DECISION`);
    } else if (!covered && !(t.table in listed)) {
      out.push(
        `${t.table}: not in the nightly backup. Add a migration that grants SELECT to backup_exporter and creates the ` +
          `backup_exporter_select policy (see 20261218120000_character_inventory_backup_grant.sql), or add the table ` +
          `to EXCLUDED in kb/test/backup-coverage-sql.test.ts with a reason.`,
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
