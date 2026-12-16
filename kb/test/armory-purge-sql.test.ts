import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../supabase/${path}`, import.meta.url), "utf8");
const PURGE_MIGRATION = "20261216090000_armory_purge_bounded";
const BATCH = Number(/v_batch constant integer := (\d+);/.exec(read(`migrations/${PURGE_MIGRATION}.sql`))![1]);

/** The armory migrations through the 12/04 retention body (the one production runs), plus `extra`. */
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
    "20261203104500_armory_rank_snapshots", "20261204120000_armory_rank_snapshot_retention", ...extra,
  ]) await db.exec(read(`migrations/${migration}.sql`));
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

const purge = async (db: PGlite) => (await db.query<{ n: number }>("select public.armory_purge() as n")).rows[0].n;

/** Calls the purge until a call changes nothing; returns each call's count. */
async function drain(db: PGlite) {
  const counts: number[] = [];
  for (let i = 0; i < 20; i++) {
    const before = JSON.stringify(await state(db));
    counts.push(await purge(db));
    if (JSON.stringify(await state(db)) === before) return counts;
  }
  throw new Error("purge did not settle in 20 calls");
}

test("a small backlog: one bounded call ends where the 12/04 purge ends, and a second call changes nothing", async () => {
  const live = await database();
  const bounded = await database([PURGE_MIGRATION]);
  try {
    await seed(live, 3);
    await seed(bounded, 3);
    const expected = await purge(live);
    expect(await purge(bounded)).toBe(expected);
    const after = await state(bounded);
    expect(after).toEqual(await state(live));
    expect(await purge(bounded)).toBe(0);
    expect(await state(bounded)).toEqual(after);

    // The 12/04 contract, unchanged: activeQuests is not one of its section keys, so it stays with its marker.
    const stale = after.characters.find((c) => c.slug === "stale-1")!.details as Record<string, unknown>;
    expect(Object.keys(stale).sort()).toEqual(["activeQuests", "ownerProgressChecked", "revision", "talents"]);
    expect(after.characters.some((c) => String(c.slug).startsWith("gone-"))).toBe(false);
    expect(after.characters.find((c) => c.slug === "seen-1")!.addon_seen).toBeNull();
    expect(after.snapshots.map((s) => s.slug)).toEqual(["fresh-1", "fresh-2", "fresh-3"]);
  } finally {
    await live.close();
    await bounded.close();
  }
}, 120_000);

test("a backlog larger than one batch: each call stays within a batch per step, and the calls together end where one 12/04 call ends", async () => {
  const count = BATCH * 2 + 500;
  const live = await database();
  const bounded = await database([PURGE_MIGRATION]);
  try {
    await seed(live, count);
    await seed(bounded, count);
    const expected = await purge(live);

    const staleAddon = "select count(*)::int as n from public.armory_characters where addon_seen < current_date - 30 and slug like 'seen-%'";
    const before = (await bounded.query<{ n: number }>(staleAddon)).rows[0].n;
    const first = await purge(bounded);
    const after = (await bounded.query<{ n: number }>(staleAddon)).rows[0].n;
    // Counted removals are rank snapshots, characters, guilds and queue rows, each capped at one batch per call.
    expect(first).toBeLessThanOrEqual(BATCH * 4);
    expect(before - after).toBeLessThanOrEqual(BATCH);
    expect(after).toBeGreaterThan(0);

    const rest = await drain(bounded);
    expect(first + rest.reduce((a, b) => a + b, 0)).toBe(expected);
    expect(await state(bounded)).toEqual(await state(live));
  } finally {
    await live.close();
    await bounded.close();
  }
}, 300_000);
