import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../supabase/${path}`, import.meta.url), "utf8");
const INDEXES = read("migrations/20261216090000_armory_purge_indexes.sql");
const PURGE_MIGRATION = read("migrations/20261216090100_armory_purge_batched.sql");

/**
 * Step 1 as production runs it, minus CONCURRENTLY: PGlite executes a script inside a transaction, where a concurrent
 * build cannot run. The same statements, including the check that every index is valid, run without it.
 */
const INDEXES_IN_A_TRANSACTION = INDEXES.replaceAll(/\bconcurrently /g, "");

/**
 * The production schema: the armory migrations through the 12/04 retention body, which is the live armory_purge
 * (not 12/07, which production has not applied).
 */
async function database(): Promise<PGlite> {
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
    "20261112190000_armory_profiles", "20261117120000_armory_progress", "20261117140000_armory_full_name_search",
    "20261117160000_armory_discovery", "20261119120000_armory_directory", "20261122100000_armory_details_columns",
    "20261125110000_armory_roster_last_login", "20261203104500_armory_rank_snapshots",
    "20261204120000_armory_rank_snapshot_retention",
  ]) await db.exec(read(`migrations/${migration}.sql`));
  return db;
}

/** The production schema with step 1 and step 2 applied, each twice to show a re-run is safe. */
async function fixedDatabase(): Promise<PGlite> {
  const db = await database();
  for (let i = 0; i < 2; i++) await db.exec(INDEXES_IN_A_TRANSACTION);
  for (let i = 0; i < 2; i++) await db.exec(PURGE_MIGRATION);
  return db;
}

// One clock for both databases, so their rows are identical.
const T0 = `'${new Date().toISOString()}'::timestamptz`;
const asOf = (days: string) =>
  `to_char((${T0} at time zone 'UTC') - (${days}) * interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/**
 * `count` rows of each kind the purge acts on, plus rows it must keep. Each character carries a few kilobytes of
 * details so updating it recomputes the generated columns from a real document.
 */
async function seed(db: PGlite, count: number) {
  await db.exec(`
    insert into public.armory_characters (region, slug, character_id, name, surname, level, ruleset_id, ruleset,
      race_id, race, class_id, class, faction, fetched_at, checked_at, addon_seen, details)
    select 'eu', kind || '-' || i, row_number() over (), 'Name', '', 60, 1, 'PvP', 7, 'Gnome', 8, 'Mage', 'Alliance',
      ${T0} - (case when kind = 'gone' then 40 else 1 end) * interval '1 day', ${T0},
      current_date - case when kind in ('seen', 'gone') then 40 else 2 end,
      jsonb_build_object(
        'revision', '1',
        'statistics', jsonb_build_object('asOf', ${asOf("case when kind in ('stale', 'gone') then 40 else 2 end")}, 'rows', repeat('x', 3000)),
        'talents', jsonb_build_object('asOf', ${asOf("2")}),
        'activeQuests', jsonb_build_object('asOf', ${asOf("40")}),
        'ownerProgressChecked', true)
    from generate_series(1, ${count}) i, unnest(array['seen', 'stale', 'gone', 'fresh']) kind;
    insert into public.armory_rank_snapshots (region, slug, captured_on, ruleset_id, placements)
    select 'eu', c.slug, current_date - d, 1, '{}'::jsonb
    from public.armory_characters c, unnest(array[2, 10]) d where c.slug like 'fresh-%';
    insert into public.armory_rank_snapshots (region, slug, captured_on, ruleset_id, placements)
    select 'eu', c.slug, current_date - 3, 1, '{}'::jsonb from public.armory_characters c where c.slug like 'gone-%';
    insert into public.armory_guilds (region, slug, guild_id, name, faction, ruleset_id, ruleset, fetched_at, checked_at)
    select 'eu', 'guild-' || i, i, 'G', 'Alliance', 1, 'PvP', ${T0} - (case when i % 2 = 0 then 40 else 1 end) * interval '1 day', now()
    from generate_series(1, ${count}) i;
    insert into public.armory_members (region, guild_slug, character_slug, fetched_at)
    select 'eu', 'guild-' || i, 'member-' || i, ${T0} - (case when i % 3 = 0 then 40 else 1 end) * interval '1 day'
    from generate_series(1, ${count}) i;
    insert into public.armory_queue (region, kind, slug, source, added_at, tries, addon_seen)
    select 'eu', 'character', 'queued-' || i, 'test', ${T0} - (case when i % 2 = 0 then 100 else 1 end) * interval '1 day',
      case when i % 4 = 0 then 3 else 0 end, current_date - case when i % 5 = 0 then 40 else 2 end
    from generate_series(1, ${count}) i;`);
}

/** Every column the purge can change, in a stable order. */
async function state(db: PGlite) {
  const rows = async (sql: string) => (await db.query<Record<string, unknown>>(sql)).rows;
  return {
    characters: await rows("select slug, addon_seen, details #- '{statistics,rows}' as details, details_oldest from public.armory_characters order by slug"),
    snapshots: await rows("select slug, captured_on from public.armory_rank_snapshots order by slug, captured_on"),
    guilds: await rows("select slug from public.armory_guilds order by slug"),
    members: await rows("select guild_slug, character_slug from public.armory_members order by guild_slug, character_slug"),
    queue: await rows("select slug, addon_seen from public.armory_queue order by slug"),
  };
}

const purge = async (db: PGlite, limit?: number) =>
  (await db.query<{ n: number }>(limit ? `select public.armory_purge_batch(${limit}) as n` : "select public.armory_purge() as n")).rows[0].n;

/** Calls armory_purge_batch(limit) until a call changes nothing; returns each call's count. */
async function drain(db: PGlite, limit: number) {
  const counts: number[] = [];
  for (let i = 0; i < 50; i++) {
    const before = JSON.stringify(await state(db));
    counts.push(await purge(db, limit));
    if (JSON.stringify(await state(db)) === before) return counts;
  }
  throw new Error("purge did not settle in 50 calls");
}

const COUNT = 20;

/** Rows each purge filter still matches. */
async function pending(db: PGlite) {
  const count = async (sql: string) => (await db.query<{ n: number }>(`select count(*)::int as n ${sql}`)).rows[0].n;
  return {
    charactersSeen: await count("from public.armory_characters where addon_seen<current_date-30"),
    queueSeen: await count("from public.armory_queue where addon_seen<current_date-30"),
    sections: await count("from public.armory_characters where details_oldest<to_char(now() at time zone 'UTC'-interval '30 days','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
    // Old snapshots of characters that stay: only the trim removes these, never the character cascade.
    snapshots: await count("from public.armory_rank_snapshots where captured_on<(now() at time zone 'UTC')::date-7 and slug like 'fresh-%'"),
    members: await count("from public.armory_members where fetched_at<now()-interval '30 days'"),
    characters: await count("from public.armory_characters where fetched_at<now()-interval '30 days'"),
    guilds: await count("from public.armory_guilds where fetched_at<now()-interval '30 days'"),
    queue: await count("from public.armory_queue where tries>=3 and added_at<now()-interval '90 days'"),
  };
}

test("armory_purge() ends where the 12/04 purge ends in one call, and a second call changes nothing", async () => {
  const live = await database();
  const fixed = await fixedDatabase();
  try {
    await seed(live, COUNT);
    await seed(fixed, COUNT);
    const expected = await purge(live);
    expect(expected).toBeGreaterThan(0);
    expect(await purge(fixed)).toBe(expected);
    const after = await state(fixed);
    expect(after).toEqual(await state(live));
    expect(await purge(fixed)).toBe(0);
    expect(await state(fixed)).toEqual(after);

    // The 12/04 rules, unchanged: activeQuests is not one of its section keys, so it stays with its marker.
    const stale = after.characters.find((c) => c.slug === "stale-1")!.details as Record<string, unknown>;
    expect(Object.keys(stale).sort()).toEqual(["activeQuests", "ownerProgressChecked", "revision", "talents"]);
    expect(Object.values(await pending(fixed)).every((n) => n === 0)).toBe(true);
  } finally {
    await live.close();
    await fixed.close();
  }
}, 120_000);

test("armory_purge_batch(2) touches at most 2 rows per statement, and repeated calls drain to the 12/04 result", async () => {
  const live = await database();
  const fixed = await fixedDatabase();
  try {
    await seed(live, COUNT);
    await seed(fixed, COUNT);
    const expected = await purge(live);

    const before = await pending(fixed);
    for (const n of Object.values(before)) expect(n).toBeGreaterThan(2);
    const first = await purge(fixed, 2);
    const after = await pending(fixed);
    const done = Object.fromEntries(Object.entries(before).map(([k, n]) => [k, n - after[k as keyof typeof after]]));
    // Members also go with the (at most 2) deleted guilds, one member each in this seed.
    expect(done).toEqual({
      charactersSeen: expect.any(Number), queueSeen: 2, sections: expect.any(Number), snapshots: 2,
      members: expect.any(Number), characters: 2, guilds: 2, queue: 2,
    });
    // Deleted characters can also have old addon_seen or expired sections, so those counts fall by the update and the delete.
    expect(done.charactersSeen).toBeGreaterThanOrEqual(2);
    expect(done.charactersSeen).toBeLessThanOrEqual(2 + 2);
    expect(done.sections).toBeGreaterThanOrEqual(2);
    expect(done.sections).toBeLessThanOrEqual(2 + 2);
    expect(done.members).toBeGreaterThanOrEqual(2);
    expect(done.members).toBeLessThanOrEqual(2 + 2);
    expect(first).toBe(2 * 4);

    const rest = await drain(fixed, 2);
    expect(first + rest.reduce((a, b) => a + b, 0)).toBe(expected);
    expect(await state(fixed)).toEqual(await state(live));
  } finally {
    await live.close();
    await fixed.close();
  }
}, 120_000);

test("armory_purge_batch rejects a limit below 1", async () => {
  const db = await fixedDatabase();
  try {
    await expect(db.query("select public.armory_purge_batch(0)")).rejects.toThrow("p_limit must be at least 1");
    await expect(db.query("select public.armory_purge_batch(null)")).rejects.toThrow("p_limit must be at least 1");
  } finally { await db.close(); }
}, 60_000);

test("every purge filter reads through an index, with no sequential scan", async () => {
  const migration = PURGE_MIGRATION;
  // The exact picker selects the function runs, with its variables as literals.
  const pickers = [...migration.matchAll(/^\s*(select [^\n]* limit p_limit)$/gm)].map((m) =>
    m[1].replaceAll("p_limit", "2").replaceAll("v_cutoff", "'2026-11-16T00:00:00.000Z'"));
  expect(pickers).toHaveLength(8);

  const db = await fixedDatabase();
  try {
    await seed(db, COUNT);
    await db.exec("analyze; set enable_seqscan = off;");
    for (const picker of pickers) {
      const plan = (await db.query<{ "QUERY PLAN": string }>(`explain ${picker}`)).rows.map((r) => r["QUERY PLAN"]).join("\n");
      expect(plan, picker).not.toMatch(/Seq Scan/);
      expect(plan, picker).toMatch(/Index (Only )?Scan|Bitmap Index Scan/);
    }
  } finally { await db.close(); }
}, 60_000);

test("step 1 builds six indexes concurrently, outside any transaction", () => {
  const creates = [...INDEXES.matchAll(/^create index concurrently if not exists (\w+)$/gm)].map((m) => m[1]);
  expect(creates).toEqual([
    "armory_characters_addon_seen", "armory_queue_addon_seen", "armory_members_fetched",
    "armory_guilds_fetched", "armory_queue_given_up", "armory_rank_snapshots_day",
  ]);
  const statements = INDEXES.split("\n").filter((line) => line && !line.startsWith("--")).join("\n");
  expect(statements).not.toMatch(/\b(begin|commit|start transaction)\s*;/i);
  expect(statements).not.toMatch(/create index (?!concurrently)/);
});

test("step 2 refuses to run before step 1, and leaves the 12/04 purge in place", async () => {
  const db = await database();
  try {
    await expect(db.exec(PURGE_MIGRATION)).rejects.toThrow("apply 20261216090000_armory_purge_indexes.sql first");
    const fns = await db.query<{ proname: string }>("select proname from pg_proc where proname like 'armory_purge%' order by 1");
    expect(fns.rows).toEqual([{ proname: "armory_purge" }]);
  } finally { await db.close(); }
}, 60_000);