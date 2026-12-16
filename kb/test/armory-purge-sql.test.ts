import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../supabase/${path}`, import.meta.url), "utf8");
const PURGE_MIGRATION = "20261216090000_armory_purge_index_union";

/** The armory migrations through the 12/07 owner identity, plus `extra`, on a disposable database. */
async function database(extra: string[] = []): Promise<PGlite> {
  const db = new PGlite();
  // Unrelated prerequisites are minimal stand-ins; the armory SQL is real.
  await db.exec(`create role anon; create role authenticated; create role service_role; create role backup_exporter;
    create table public.users(id uuid primary key);
    create table public.character_suppressions(realm text,character text);
    create table public.intake_quota_buckets(bucket text primary key,count int,reset_at timestamptz);
    create function public.create_api_key(uuid,text,text,text,text[]) returns text language sql as 'select null::text';`);
  const links = read("migrations/20261021190000_character_links.sql");
  await db.exec(links.slice(0, links.indexOf("alter table public.api_keys")));
  for (const migration of [
    "20261021130000_players", "20261025120000_guilds", "20261109120000_armory", "20261109130000_armory_touch_members",
    "20261112190000_armory_profiles", "20261117120000_armory_progress", "20261117160000_armory_discovery",
    "20261122100000_armory_details_columns", "20261125110000_armory_roster_last_login",
    "20261203104500_armory_rank_snapshots", "20261204120000_armory_rank_snapshot_retention",
    "20261207184000_owner_armory_identity", ...extra,
  ]) await db.exec(read(`migrations/${migration}.sql`));
  return db;
}

const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
const section = (daysAgo: number) => ({ asOf: iso(daysAgo) });

/** Rows covering each way a section can expire, plus a fresh row and a row old enough to delete. */
const ROWS: Record<string, { details: Record<string, unknown>; fetchedDaysAgo: number }> = {
  // Expired only through details_oldest (statistics).
  "old-stats": { details: { revision: "1", statistics: section(40), talents: section(2) }, fetchedDaysAgo: 1 },
  // Expired only through activeQuests; the owner-progress marker goes with it.
  "old-quests": {
    details: { revision: "1", statistics: section(2), activeQuests: section(40), mounts: section(2), ownerProgressChecked: true },
    fetchedDaysAgo: 1,
  },
  // Expired only through mounts.
  "old-mounts": { details: { revision: "1", mounts: section(35), ownerProgressChecked: true }, fetchedDaysAgo: 1 },
  "fresh": {
    details: { revision: "1", statistics: section(2), activeQuests: section(3), mounts: section(4), ownerProgressChecked: true },
    fetchedDaysAgo: 1,
  },
  "gone": { details: { revision: "1", statistics: section(2) }, fetchedDaysAgo: 40 },
};

async function seed(db: PGlite) {
  for (const [slug, row] of Object.entries(ROWS)) {
    await db.query(
      `insert into public.armory_characters (region, slug, character_id, name, surname, level, ruleset_id, ruleset,
         race_id, race, class_id, class, faction, fetched_at, checked_at, details)
       values ('eu', $1, $2, 'Name', '', 60, 1, 'PvP', 7, 'Gnome', 8, 'Mage', 'Alliance', $3, now(), $4::jsonb)`,
      [slug, slug.length * 1000 + Object.keys(ROWS).indexOf(slug), iso(row.fetchedDaysAgo), JSON.stringify(row.details)],
    );
  }
}

async function purgeTwice(db: PGlite) {
  const first = (await db.query<{ n: number }>("select public.armory_purge() as n")).rows[0].n;
  const after = (await db.query<{ slug: string; details: Record<string, unknown> }>(
    "select slug, details from public.armory_characters order by slug")).rows;
  const second = (await db.query<{ n: number }>("select public.armory_purge() as n")).rows[0].n;
  const again = (await db.query("select slug, details from public.armory_characters order by slug")).rows;
  return { first, after, second, again };
}

test("the index-friendly purge gives the same result as the 12/07 purge, and a second run changes nothing", async () => {
  const before = await database();
  const now = await database([PURGE_MIGRATION]);
  try {
    await seed(before);
    await seed(now);
    const old = await purgeTwice(before);
    const result = await purgeTwice(now);
    expect(result).toEqual(old);

    expect(result.first).toBe(1); // the 40-day-old character
    expect(result.second).toBe(0);
    expect(result.again).toEqual(result.after);
    const details = Object.fromEntries(result.after.map((r) => [r.slug, r.details]));
    expect(Object.keys(details).sort()).toEqual(["fresh", "old-mounts", "old-quests", "old-stats"]);
    expect(details["old-stats"]).toEqual({ revision: "1", talents: ROWS["old-stats"].details.talents });
    expect(details["old-quests"]).toEqual({
      revision: "1", statistics: ROWS["old-quests"].details.statistics, mounts: ROWS["old-quests"].details.mounts,
    });
    expect(details["old-mounts"]).toEqual({ revision: "1" });
    expect(details["fresh"]).toEqual(ROWS["fresh"].details);
  } finally {
    await before.close();
    await now.close();
  }
}, 60_000);

test("the purge's candidate rows come from both partial indexes, with no sequential scan", async () => {
  const migration = read(`migrations/${PURGE_MIGRATION}.sql`);
  const start = migration.indexOf("-- candidates:begin");
  const end = migration.indexOf("-- candidates:end");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  // The exact select the function runs, with its cutoff variable as a literal.
  const candidates = migration.slice(start, end).replaceAll("v_cutoff", "'2026-11-16T00:00:00.000Z'");

  const db = await database([PURGE_MIGRATION]);
  try {
    await seed(db);
    await db.exec("set enable_seqscan = off;");
    const plan = (await db.query<{ "QUERY PLAN": string }>(`explain ${candidates}`)).rows
      .map((r) => r["QUERY PLAN"]).join("\n");
    expect(plan).toContain("armory_characters_details_oldest");
    expect(plan).toContain("armory_owner_details_oldest");
    expect(plan).not.toMatch(/Seq Scan on armory_characters/);
  } finally { await db.close(); }
}, 60_000);
