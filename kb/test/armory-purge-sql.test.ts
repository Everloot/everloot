import { PGlite } from "@electric-sql/pglite";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../supabase/${path}`, import.meta.url), "utf8");
const INDEXES = read("migrations/20261216090000_armory_purge_indexes.sql");
const PURGE_MIGRATION = read("migrations/20261216090100_armory_purge_batched.sql");
const OWNER_MIGRATION = read("migrations/20261207184000_owner_armory_identity.sql");

/**
 * Step 1 as production runs it, minus CONCURRENTLY: PGlite executes a script inside a transaction, where a concurrent
 * build cannot run. The same statements, including the check that every index is valid, run without it.
 */
const INDEXES_IN_A_TRANSACTION = INDEXES.replaceAll(/\bconcurrently /g, "");

/**
 * The production schema: the armory migrations through the 12/04 retention body, which is the live armory_purge.
 * With `owner`, also 20261207184000, which production has not applied but which comes first in file order.
 */
function schema(owner = false): string[] {
  const links = read("migrations/20261021190000_character_links.sql");
  // The two tables a guild delete cascades to, as created (the guild profile functions are not needed here).
  const profiles = read("migrations/20261119190000_guild_profiles.sql");
  return [
    // Unrelated prerequisites are minimal stand-ins; the armory SQL is real.
    `create role anon; create role authenticated; create role service_role; create role backup_exporter;
    create table public.users(id uuid primary key);
    create table public.character_suppressions(realm text,character text);
    create table public.intake_quota_buckets(bucket text primary key,count int,reset_at timestamptz);
    create function public.create_api_key(uuid,text,text,text,text[]) returns text language sql as 'select null::text';`,
    links.slice(0, links.indexOf("alter table public.api_keys")),
    ...[
      "20261021130000_players", "20261025120000_guilds", "20261109120000_armory", "20261109130000_armory_touch_members",
      "20261112190000_armory_profiles", "20261117120000_armory_progress", "20261117140000_armory_full_name_search",
      "20261117160000_armory_discovery", "20261119120000_armory_directory", "20261122100000_armory_details_columns",
      "20261125110000_armory_roster_last_login", "20261203104500_armory_rank_snapshots",
      "20261204120000_armory_rank_snapshot_retention",
    ].map((migration) => read(`migrations/${migration}.sql`)),
    profiles.slice(profiles.indexOf("create table if not exists public.guild_profiles"),
      profiles.indexOf("alter table public.guild_profiles enable")),
    ...(owner ? [OWNER_MIGRATION] : []),
  ];
}

async function database(owner = false): Promise<PGlite> {
  const db = new PGlite();
  for (const sql of schema(owner)) await db.exec(sql);
  return db;
}

/** The same schema with step 1 and step 2 applied, each twice to show a re-run is safe. */
async function fixedDatabase(owner = false): Promise<PGlite> {
  const db = await database(owner);
  for (let i = 0; i < 2; i++) await db.exec(INDEXES_IN_A_TRANSACTION);
  for (let i = 0; i < 2; i++) await db.exec(PURGE_MIGRATION);
  return db;
}

// One clock for both databases, so their rows are identical.
const T0 = `'${new Date().toISOString()}'::timestamptz`;
const asOf = (days: string) =>
  `to_char((${T0} at time zone 'UTC') - (${days}) * interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** One character row; `kind` decides its dates (see seedSql). */
const character = (slug: string, id: string, kind: string) => `
  insert into public.armory_characters (region, slug, character_id, name, surname, level, ruleset_id, ruleset,
    race_id, race, class_id, class, faction, fetched_at, checked_at, addon_seen, details)
  select 'eu', ${slug}, ${id}, 'Name', '', 60, 1, 'PvP', 7, 'Gnome', 8, 'Mage', 'Alliance',
    ${T0} - (case when ${kind} = 'gone' then 40 else 1 end) * interval '1 day', ${T0},
    current_date - case when ${kind} in ('seen', 'gone') then 40 else 2 end,
    jsonb_build_object(
      'revision', '1',
      'statistics', jsonb_build_object('asOf', ${asOf(`case when ${kind} in ('stale', 'gone') then 40 else 2 end`)}, 'rows', repeat('x', 3000)),
      'talents', jsonb_build_object('asOf', ${asOf("2")}),
      'activeQuests', jsonb_build_object('asOf', ${asOf("40")}),
      'mounts', jsonb_build_object('asOf', ${asOf("2")}),
      'ownerProgressChecked', true)`;

/**
 * `count` rows of each kind the purge acts on, plus rows it must keep. Each character carries a few kilobytes of
 * details so updating it recomputes the generated columns from a real document.
 */
const seedSql = (count: number) => `
  ${character("kind || '-' || i", "row_number() over ()", "kind")}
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
  from generate_series(1, ${count}) i;`;

const seed = (db: PGlite, count: number) => db.exec(seedSql(count));

/**
 * Fan-out: a stale guild with 12 current members, a guild profile and an editor, and a stale character with 12 rank
 * snapshots, 4 of them past the 7-day window. The 12/04 purge removes each in one statement, and counts the 4
 * snapshots plus the character.
 */
const seedFanOut = (db: PGlite) => db.exec(`
  ${character("'big-gone'", "900001", "'gone'")};
  insert into public.armory_rank_snapshots (region, slug, captured_on, ruleset_id, placements)
  select 'eu', 'big-gone', current_date - d, 1, '{}'::jsonb from generate_series(0, 11) d;
  insert into public.armory_guilds (region, slug, guild_id, name, faction, ruleset_id, ruleset, fetched_at, checked_at)
  values ('eu', 'big-guild', 900001, 'G', 'Alliance', 1, 'PvP', ${T0} - interval '40 days', now());
  insert into public.armory_members (region, guild_slug, character_slug, fetched_at)
  select 'eu', 'big-guild', 'big-member-' || i, ${T0} - interval '1 day' from generate_series(1, 12) i;
  insert into public.users (id) values ('00000000-0000-0000-0000-000000000001');
  insert into public.guild_profiles (region, slug) values ('eu', 'big-guild');
  insert into public.guild_editors (region, slug, user_id) values ('eu', 'big-guild', '00000000-0000-0000-0000-000000000001');`);

/** In-window snapshots and current members: rows only their parent's delete may remove. */
const KEPT_CHILDREN = `
  select 'snapshot' as kind, slug as parent, captured_on::text as child from public.armory_rank_snapshots
    where captured_on >= (now() at time zone 'UTC')::date - 7
  union all
  select 'member', guild_slug, character_slug from public.armory_members where fetched_at >= now() - interval '30 days'
  order by 1, 2, 3`;

/** Every column the purge can change, in a stable order. */
async function state(db: PGlite) {
  const rows = async (sql: string) => (await db.query<Record<string, unknown>>(sql)).rows;
  return {
    characters: await rows("select slug, addon_seen, details #- '{statistics,rows}' as details, details_oldest from public.armory_characters order by slug"),
    snapshots: await rows("select slug, captured_on from public.armory_rank_snapshots order by slug, captured_on"),
    guilds: await rows("select slug from public.armory_guilds order by slug"),
    members: await rows("select guild_slug, character_slug from public.armory_members order by guild_slug, character_slug"),
    queue: await rows("select slug, addon_seen from public.armory_queue order by slug"),
    profiles: await rows("select slug from public.guild_profiles order by slug"),
    editors: await rows("select slug, user_id from public.guild_editors order by slug, user_id"),
  };
}

const purge = async (db: PGlite, limit?: number) =>
  (await db.query<{ n: number }>(limit ? `select public.armory_purge_batch(${limit}) as n` : "select public.armory_purge() as n")).rows[0].n;

type Writes = Record<string, { upd: number; del: number }>;

const TABLES = ["armory_characters", "armory_rank_snapshots", "armory_members", "armory_guilds", "armory_links",
  "armory_queue", "guild_profiles", "guild_editors"];

/**
 * One armory_purge_batch(limit) call in its own transaction, with the rows it updated and deleted per table, cascades
 * included: deletes from the row counts before and after, updates from the rows this transaction rewrote.
 */
async function call(db: PGlite, limit: number): Promise<{ n: number; writes: Writes }> {
  const count = async (table: string, where = "true") =>
    (await db.query<{ n: number }>(`select count(*)::int as n from public.${table} where ${where}`)).rows[0].n;
  await db.exec("begin");
  const before = Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await count(t)] as const)));
  const n = await purge(db, limit);
  const writes: Writes = {};
  for (const table of TABLES) {
    const upd = await count(table, "xmin = (pg_current_xact_id()::text)::xid");
    const del = before[table] - await count(table);
    if (upd || del) writes[table] = { upd, del };
  }
  await db.exec("commit");
  return { n, writes };
}
/**
 * The most rows one call may update or delete in each table, cascades included (see the step 2 header). A table
 * missing here must not be written at all. `largest` is the biggest single parent with its cascade rows, which the
 * budget lets through alone when it exceeds the limit.
 */
const bounds = (limit: number, owner: boolean, largest: number): Writes => {
  const cascade = Math.max(limit, largest);
  return {
    armory_characters: { upd: (owner ? 3 : 2) * limit, del: limit },
    armory_rank_snapshots: { upd: 0, del: limit + cascade },
    armory_members: { upd: 0, del: limit + cascade },
    armory_guilds: { upd: 0, del: limit },
    armory_links: { upd: 0, del: limit },
    armory_queue: { upd: limit, del: limit },
    guild_profiles: { upd: 0, del: limit },
    guild_editors: { upd: 0, del: cascade },
  };
};

function expectBounded(writes: Writes, limit: number, owner: boolean, largest: number) {
  const max = bounds(limit, owner, largest);
  // Parent plus cascade rows of each parent table stay within the limit, unless one oversized parent went alone.
  const characters = (writes.armory_characters?.del ?? 0) + (writes.armory_links?.del ?? 0);
  const guilds = (writes.armory_guilds?.del ?? 0) + (writes.guild_profiles?.del ?? 0) + (writes.guild_editors?.del ?? 0);
  if ((writes.armory_characters?.del ?? 0) > 1) expect(characters, "character family budget").toBeLessThanOrEqual(limit);
  if ((writes.armory_guilds?.del ?? 0) > 1) expect(guilds, "guild family budget").toBeLessThanOrEqual(limit);
  for (const [table, w] of Object.entries(writes)) {
    expect(max[table], `unexpected writes to ${table}`).toBeDefined();
    expect(w.upd, `${table} updates`).toBeLessThanOrEqual(max[table].upd);
    expect(w.del, `${table} deletes`).toBeLessThanOrEqual(max[table].del);
  }
}

/** Bounded calls until one changes nothing; returns each call's result. Fails if any call exceeds its bound. */
async function drain(db: PGlite, limit: number, owner = false, largest = 0) {
  const calls: { n: number; writes: Writes }[] = [];
  for (let i = 0; i < 100; i++) {
    const before = JSON.stringify(await state(db));
    const result = await call(db, limit);
    expectBounded(result.writes, limit, owner, largest);
    calls.push(result);
    if (JSON.stringify(await state(db)) === before) return calls;
  }
  throw new Error("purge did not settle in 100 calls");
}
const total = (calls: { n: number }[]) => calls.reduce((sum, c) => sum + c.n, 0);

const COUNT = 20;

/** Rows each purge filter still matches. */
async function pending(db: PGlite) {
  const count = async (sql: string) => (await db.query<{ n: number }>(`select count(*)::int as n ${sql}`)).rows[0].n;
  return {
    charactersSeen: await count("from public.armory_characters where addon_seen<current_date-30"),
    queueSeen: await count("from public.armory_queue where addon_seen<current_date-30"),
    sections: await count("from public.armory_characters where details_oldest<to_char(now() at time zone 'UTC'-interval '30 days','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')"),
    snapshots: await count("from public.armory_rank_snapshots where captured_on<(now() at time zone 'UTC')::date-7"),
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
    expect(Object.keys(stale).sort()).toEqual(["activeQuests", "mounts", "ownerProgressChecked", "revision", "talents"]);
    expect(Object.values(await pending(fixed)).every((n) => n === 0)).toBe(true);
  } finally {
    await live.close();
    await fixed.close();
  }
}, 120_000);

test("armory_purge_batch(2) stays within its per-table bound on every call, and drains to the 12/04 result", async () => {
  const live = await database();
  const fixed = await fixedDatabase();
  try {
    await seed(live, COUNT);
    await seed(fixed, COUNT);
    const expected = await purge(live);

    const before = await pending(fixed);
    for (const n of Object.values(before)) expect(n).toBeGreaterThan(2);
    const calls = await drain(fixed, 2);
    // Every filter made progress in the first call; the backlog needed several calls.
    const after = await pending(fixed);
    expect(Object.values(after).every((n) => n === 0)).toBe(true);
    expect(calls.length).toBeGreaterThan(3);
    expect(total(calls)).toBe(expected);
    expect(await state(fixed)).toEqual(await state(live));
  } finally {
    await live.close();
    await fixed.close();
  }
}, 120_000);

test("fan-out: a parent larger than the limit goes alone in one call with all of its rows, and kept rows never go early", async () => {
  const live = await database();
  const fixed = await fixedDatabase();
  try {
    await seedFanOut(live);
    await seedFanOut(fixed);
    const expected = await purge(live);
    // 12/04: 4 expired snapshots, the character and the guild.
    expect(expected).toBe(6);
    expect((await state(live)).members).toEqual([]);

    const kept = async () => (await fixed.query<Record<string, string>>(KEPT_CHILDREN)).rows;
    // The guild with 12 members, a profile and an editor is 15 rows; the character with 12 snapshots is 13.
    const calls: { n: number; writes: Writes }[] = [];
    for (let i = 0; i < 20; i++) {
      const before = JSON.stringify(await state(fixed));
      const keptBefore = await kept();
      const result = await call(fixed, 2);
      expectBounded(result.writes, 2, false, 15);
      calls.push(result);
      // A kept row goes only in the call that deletes its parent.
      const parentsGone = (result.writes.armory_characters?.del ?? 0) + (result.writes.armory_guilds?.del ?? 0);
      if (!parentsGone) expect(await kept()).toEqual(keptBefore);
      if (JSON.stringify(await state(fixed)) === before) break;
    }
    const guildCall = calls.find((c) => c.writes.armory_guilds?.del === 1)!;
    expect(guildCall.writes.armory_members?.del).toBe(12);
    expect(guildCall.writes.guild_profiles?.del).toBe(1);
    expect(guildCall.writes.guild_editors?.del).toBe(1);
    expect(calls.reduce((a, c) => a + (c.writes.armory_members?.del ?? 0), 0)).toBe(12);
    const characterCall = calls.find((c) => c.writes.armory_characters?.del === 1)!;
    // The 7-day trim may take up to 2 expired snapshots first; the character takes every snapshot still there.
    expect(characterCall.writes.armory_rank_snapshots?.del).toBeGreaterThanOrEqual(10);
    expect(calls.reduce((a, c) => a + (c.writes.armory_rank_snapshots?.del ?? 0), 0)).toBe(12);
    expect(total(calls)).toBe(expected);
    expect(await state(fixed)).toEqual(await state(live));
  } finally {
    await live.close();
    await fixed.close();
  }
}, 120_000);

test("editors fan-out: a stale guild with more editors than the limit goes alone, with its profile and every editor", async () => {
  const live = await database();
  const fixed = await fixedDatabase();
  // A stale guild with a profile and 5 hand-appointed editors (7 rows, limit 2), and two stale guilds with no rows.
  const seedEditors = (db: PGlite) => db.exec(`
    insert into public.armory_guilds (region, slug, guild_id, name, faction, ruleset_id, ruleset, fetched_at, checked_at)
    select 'eu', slug, 700000 + row_number() over (), 'G', 'Alliance', 1, 'PvP', ${T0} - interval '40 days', now()
    from unnest(array['editor-guild', 'plain-guild-1', 'plain-guild-2']) slug;
    insert into public.users (id) select ('00000000-0000-0000-0000-00000000070' || i)::uuid from generate_series(1, 5) i;
    insert into public.guild_profiles (region, slug) values ('eu', 'editor-guild');
    insert into public.guild_editors (region, slug, user_id)
    select 'eu', 'editor-guild', ('00000000-0000-0000-0000-00000000070' || i)::uuid from generate_series(1, 5) i;`);
  try {
    await seedEditors(live);
    await seedEditors(fixed);
    const expected = await purge(live);
    expect(expected).toBe(3);

    const calls = await drain(fixed, 2, false, 7);
    // Editors and the profile go only in the call that deletes their guild, and that guild goes alone.
    for (const c of calls) {
      if (c.writes.guild_editors || c.writes.guild_profiles) expect(c.writes.armory_guilds?.del).toBe(1);
    }
    const editorCall = calls.find((c) => c.writes.guild_editors)!;
    expect(editorCall.writes.guild_editors.del).toBe(5);
    expect(editorCall.writes.guild_profiles?.del).toBe(1);
    expect(calls.reduce((a, c) => a + (c.writes.guild_editors?.del ?? 0), 0)).toBe(5);
    // The two plain guilds share one call within the limit.
    expect(calls.some((c) => c.writes.armory_guilds?.del === 2 && !c.writes.guild_editors)).toBe(true);
    expect(total(calls)).toBe(expected);
    expect(await state(fixed)).toEqual(await state(live));
  } finally {
    await live.close();
    await fixed.close();
  }
}, 120_000);

test("a stale character's expired sections are not rewritten: it is deleted whole instead", async () => {
  const db = await fixedDatabase(true);
  try {
    // Five stale characters with an expired statistics section and activeQuests, 3 snapshots each (4 rows, limit 2),
    // so each call deletes one and leaves the others for later calls.
    await db.exec(`
      ${character("'old-' || i", "600000 + i", "'gone'")} from generate_series(1, 5) i;
      update public.armory_characters set addon_seen = null where slug like 'old-%';
      insert into public.armory_rank_snapshots (region, slug, captured_on, ruleset_id, placements)
      select 'eu', 'old-' || i, current_date - d, 1, '{}'::jsonb from generate_series(1, 5) i, generate_series(0, 2) d;`);
    const calls = await drain(db, 2, true, 4);
    expect(calls.filter((c) => c.writes.armory_characters?.del).length).toBe(5);
    for (const c of calls) expect(c.writes.armory_characters?.upd ?? 0).toBe(0);
    expect((await state(db)).characters).toEqual([]);
  } finally { await db.close(); }
}, 120_000);

test("a stale parent refreshed between two calls keeps every snapshot and member it still holds", async () => {
  const db = await fixedDatabase();
  try {
    // Two stale characters with 8 current snapshots each, and two stale guilds with 12 current members each.
    await db.exec(`
      ${character("'family-' || i", "800000 + i", "'gone'")} from generate_series(1, 2) i;
      insert into public.armory_rank_snapshots (region, slug, captured_on, ruleset_id, placements)
      select 'eu', 'family-' || i, current_date - d, 1, '{}'::jsonb from generate_series(1, 2) i, generate_series(0, 7) d;
      insert into public.armory_guilds (region, slug, guild_id, name, faction, ruleset_id, ruleset, fetched_at, checked_at)
      select 'eu', 'family-guild-' || i, 800000 + i, 'G', 'Alliance', 1, 'PvP', ${T0} - interval '40 days', now()
      from generate_series(1, 2) i;
      insert into public.armory_members (region, guild_slug, character_slug, fetched_at)
      select 'eu', 'family-guild-' || i, 'family-member-' || i || '-' || j, ${T0} - interval '1 day'
      from generate_series(1, 2) i, generate_series(1, 12) j;`);
    const kept = async () => (await db.query<{ kind: string; parent: string; child: string }>(KEPT_CHILDREN)).rows;
    const keptBefore = await kept();

    await call(db, 2);
    // The crawler's 304 path (armory_touch) refreshes every stale parent this call left.
    const stale = async (table: string) => (await db.query<{ slug: string }>(
      `select slug from public.${table} where fetched_at<now()-interval '30 days' order by slug`)).rows.map((r) => r.slug);
    const characters = await stale("armory_characters");
    const guilds = await stale("armory_guilds");
    expect(characters.length).toBeGreaterThan(0);
    expect(guilds.length).toBeGreaterThan(0);
    await db.query("select public.armory_touch('eu', 'character', $1)", [characters]);
    await db.query("select public.armory_touch('eu', 'guild', $1)", [guilds]);
    await drain(db, 2, false, 13);

    const after = await kept();
    const of = (rows: typeof keptBefore, kind: string, parents: string[]) =>
      rows.filter((r) => r.kind === kind && parents.includes(r.parent)).map((r) => `${r.parent}/${r.child}`);
    expect(of(keptBefore, "snapshot", characters).length).toBeGreaterThan(0);
    expect(of(keptBefore, "member", guilds).length).toBeGreaterThan(0);
    // A touch makes a guild's older members current too, so the rows after may be more, never fewer.
    expect(of(after, "snapshot", characters)).toEqual(expect.arrayContaining(of(keptBefore, "snapshot", characters)));
    expect(of(after, "member", guilds)).toEqual(expect.arrayContaining(of(keptBefore, "member", guilds)));
  } finally { await db.close(); }
}, 120_000);

test("a stale character's expired snapshots are counted once, whether one call or many remove them", async () => {
  const live = await database();
  const one = await fixedDatabase();
  const many = await fixedDatabase();
  try {
    for (const db of [live, one, many]) await seedFanOut(db);
    const expected = await purge(live);
    expect(await purge(one, 2000)).toBe(expected);
    expect(await purge(one, 2000)).toBe(0);
    expect(total(await drain(many, 1, false, 15))).toBe(expected);
    expect(await state(one)).toEqual(await state(live));
    expect(await state(many)).toEqual(await state(live));
  } finally {
    await live.close();
    await one.close();
    await many.close();
  }
}, 120_000);

test("where 20261207184000 is applied first (file order), the 12/07 owner-section retention is kept", async () => {
  const live = await database(true);
  const fixed = await fixedDatabase(true);
  const drained = await fixedDatabase(true);
  try {
    for (const db of [live, fixed, drained]) {
      await seed(db, COUNT);
      await seedFanOut(db);
    }
    const expected = await purge(live);
    expect(await purge(fixed)).toBe(expected);
    expect(await state(fixed)).toEqual(await state(live));
    expect(total(await drain(drained, 2, true, 15))).toBe(expected);
    expect(await state(drained)).toEqual(await state(live));

    // 12/07 rules: an expired activeQuests section goes with its marker; a current mounts section stays.
    const after = await state(fixed);
    const stale = after.characters.find((c) => c.slug === "stale-1")!.details as Record<string, unknown>;
    expect(Object.keys(stale).sort()).toEqual(["mounts", "revision", "talents"]);
    const fresh = after.characters.find((c) => c.slug === "fresh-1")!.details as Record<string, unknown>;
    expect(Object.keys(fresh).sort()).toEqual(["mounts", "revision", "statistics", "talents"]);
  } finally {
    await live.close();
    await fixed.close();
    await drained.close();
  }
}, 180_000);

test("armory_purge_batch rejects a limit below 1", async () => {
  const db = await fixedDatabase();
  try {
    await expect(db.query("select public.armory_purge_batch(0)")).rejects.toThrow("p_limit must be at least 1");
    await expect(db.query("select public.armory_purge_batch(null)")).rejects.toThrow("p_limit must be at least 1");
  } finally { await db.close(); }
}, 60_000);

/** The exact picker selects the function runs, with its variables as literals. */
const PICKERS = [...PURGE_MIGRATION.matchAll(/^\s*(select [^\n]* limit p_limit for update(?: of \w+)? skip locked)$/gm)]
  .map((m) => m[1].replaceAll("p_limit", "2").replaceAll("v_cutoff", "'2026-11-16T00:00:00.000Z'").replaceAll("v_day", "current_date-7"));

test("every picker locks and rechecks its rows: FOR UPDATE SKIP LOCKED, and the outer statement repeats the filter", () => {
  // addon_seen x2, details, owner details, snapshot trim, stale members, characters, guilds, queue.
  expect(PICKERS).toHaveLength(9);
  const selects = [...PURGE_MIGRATION.matchAll(/^\s*select [^\n]* limit p_limit[^\n]*$/gm)];
  expect(selects).toHaveLength(PICKERS.length);
  // Every cascade row of a parent delete is locked too, never waited on: snapshots, links, members, editors, and the
  // guild profile, which is locked with its guild.
  const childLocks = [...PURGE_MIGRATION.matchAll(/^\s*select [^\n]* join fit f on [^\n]* for update of \w+ skip locked$/gm)];
  expect(childLocks).toHaveLength(4);
  const profileLocks = [...PURGE_MIGRATION.matchAll(/^\s*select [^\n]* from public\.guild_profiles g join p on [^\n]* for update of g skip locked$/gm)];
  expect(profileLocks).toHaveLength(1);
});

/** The function body, split into its top-level statements (plpgsql statements end with ";" at the end of a line). */
const BODY = PURGE_MIGRATION.slice(PURGE_MIGRATION.indexOf("create or replace function public.armory_purge_batch"),
  PURGE_MIGRATION.indexOf("revoke all on function public.armory_purge_batch"));
const STATEMENTS = BODY.split(/;\r?\n/).map((s) => s.trim());

test("a parent and its guild profile are locked in one statement, and their cascade rows are read in the next", () => {
  // Each parent delete reads its children with a snapshot taken after the parent (and the guild profile) is locked,
  // so a child committed after an earlier snapshot is counted, and a new one waits on the foreign-key lock.
  for (const [parent, children] of [
    ["armory_characters", ["armory_rank_snapshots", "armory_links"]],
    ["armory_guilds", ["armory_members", "guild_editors"]],
  ] as const) {
    const lock = STATEMENTS.findIndex((s) => new RegExp(`from public\\.${parent} where fetched_at<now\\(\\)-interval '30 days' limit p_limit for update skip locked`).test(s));
    const del = STATEMENTS.findIndex((s) => s.includes(`delete from public.${parent} `));
    expect(lock, parent).toBeGreaterThan(-1);
    expect(del, parent).toBe(lock + 1);
    // The lock statement reads no child table; the delete statement takes its parents from the lock statement only.
    for (const child of children) expect(STATEMENTS[lock], `${parent} lock reads ${child}`).not.toContain(`public.${child}`);
    expect(STATEMENTS[del]).toContain("unnest(v_regions,v_slugs)");
    expect(STATEMENTS[del]).not.toMatch(new RegExp(`from public\\.${parent} where`));
  }
  // The guild profile is locked with its guild, and the delete counts it against the profiles that statement locked.
  const guildLock = STATEMENTS.find((s) => s.includes("from public.armory_guilds where fetched_at"))!;
  expect(guildLock).toMatch(/from public\.guild_profiles g join p on [^\n]* for update of g skip locked/);
  const guildDelete = STATEMENTS.find((s) => s.includes("delete from public.armory_guilds "))!;
  expect(guildDelete).toContain("unnest(v_profile_regions,v_profile_slugs)");
  expect(guildDelete).not.toMatch(/public\.guild_profiles g join fit/);
});

test("armory_purge_batch refuses to run above READ COMMITTED, where its statements would share one snapshot", async () => {
  const db = await fixedDatabase();
  try {
    await db.exec("begin isolation level repeatable read");
    await expect(db.query("select public.armory_purge_batch(10)")).rejects.toThrow("run it at READ COMMITTED");
    await db.exec("rollback");
    expect(await purge(db, 10)).toBe(0);
  } finally { await db.close(); }
}, 60_000);

const isOwnerPicker = (picker: string) => picker.includes("{activeQuests,asOf}");

test.each([
  ["12/04 only (live schema): the eight pickers it runs", false],
  ["12/04 + 12/07: all nine, the owner one on armory_owner_details_oldest", true],
])("every purge filter reads through an index, with no sequential scan: %s", async (_name, owner) => {
  const db = await fixedDatabase(owner);
  try {
    await seed(db, COUNT);
    await seedFanOut(db);
    await db.exec("analyze; set enable_seqscan = off;");
    // Without the 12/07 index the function never runs the owner picker (v_owner is false).
    const pickers = owner ? PICKERS : PICKERS.filter((picker) => !isOwnerPicker(picker));
    expect(pickers).toHaveLength(owner ? 9 : 8);
    for (const picker of pickers) {
      const plan = (await db.query<{ "QUERY PLAN": string }>(`explain ${picker}`)).rows.map((r) => r["QUERY PLAN"]).join("\n");
      expect(plan, picker).not.toMatch(/Seq Scan/);
      expect(plan, picker).toMatch(/Index (Only )?Scan|Bitmap Index Scan/);
      if (isOwnerPicker(picker)) expect(plan, picker).toMatch(/armory_owner_details_oldest/);
    }
  } finally { await db.close(); }
}, 60_000);

test("12/07 applied by hand after this file replaces the batched purge; re-running this file restores it with the 12/07 rules", async () => {
  const live = await database(true);
  const db = await fixedDatabase(false);
  const body = async () =>
    (await db.query<{ src: string }>("select prosrc as src from pg_proc where oid = 'public.armory_purge()'::regprocedure")).rows[0].src;
  try {
    expect(await body()).toMatch(/armory_purge_batch\(2000\)/);
    await db.exec(OWNER_MIGRATION);
    expect(await body()).not.toMatch(/armory_purge_batch/);
    await db.exec(PURGE_MIGRATION);
    expect(await body()).toMatch(/armory_purge_batch\(2000\)/);

    for (const d of [live, db]) {
      await seed(d, COUNT);
      await seedFanOut(d);
    }
    expect(await purge(db)).toBe(await purge(live));
    expect(await state(db)).toEqual(await state(live));
    const stale = (await state(db)).characters.find((c) => c.slug === "stale-1")!.details as Record<string, unknown>;
    expect(Object.keys(stale).sort()).toEqual(["mounts", "revision", "talents"]);
  } finally {
    await live.close();
    await db.close();
  }
}, 180_000);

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

/**
 * Two sessions, which PGlite cannot run: needs a scratch PostgreSQL 17 container with dblink (the postgres:17 image
 * has it). Opt-in, never against a shared database:
 *   docker run -d --name armory-race -e POSTGRES_PASSWORD=test postgres:17
 *   ARMORY_PURGE_RACE_CONTAINER=armory-race npx vitest run test/armory-purge-sql.test.ts
 * Session A refreshes a stale character, a stale section and a stale guild, and locks another stale character, an
 * expired snapshot of a third and a member of a stale guild, without committing; session B runs the purge meanwhile.
 * B must finish without waiting or a lock error and keep every one of them whole; once A commits, the next purge
 * removes the locked parents, which are still stale.
 */
const RACE_SQL = `
create extension if not exists dblink;
select dblink_connect('b', 'dbname=' || current_database() || ' user=postgres');
insert into public.armory_rank_snapshots (region, slug, captured_on, ruleset_id, placements)
  values ('eu', 'gone-4', current_date - 9, 1, '{}'::jsonb);
-- A stale guild with a profile and one editor, appointed (committed) before the purge reads its rows.
insert into public.users (id) values ('00000000-0000-0000-0000-000000000601');
insert into public.guild_profiles (region, slug) values ('eu', 'guild-6');
insert into public.guild_editors (region, slug, user_id) values ('eu', 'guild-6', '00000000-0000-0000-0000-000000000601');
begin;
update public.armory_characters set fetched_at = now() where slug = 'gone-1';
update public.armory_characters set details = jsonb_set(details, '{statistics,asOf}',
  to_jsonb(to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))) where slug = 'stale-1';
update public.armory_guilds set fetched_at = now() where slug = 'guild-2';
select 1 from public.armory_characters where slug = 'gone-2' for update;
-- Child rows only, as the 7-day rank trim holds them: an expired snapshot of gone-4, the current member of guild-4.
select 1 from public.armory_rank_snapshots where slug = 'gone-4' and captured_on = current_date - 9 for update;
select 1 from public.armory_members where guild_slug = 'guild-4' for update;
-- The editor of guild-6, held by this session as a removal or re-appointment would hold it.
select 1 from public.guild_editors where slug = 'guild-6' for update;
select dblink_send_query('b', 'select public.armory_purge_batch(1000)');
select pg_sleep(2);
do $$ begin
  if dblink_is_busy('b') = 1 then raise exception 'race: the purge waited for the refreshing session'; end if;
end $$;
commit;
select * from dblink_get_result('b') as t(n int);
do $$ begin
  if not exists (select 1 from public.armory_characters where slug = 'gone-1') then raise exception 'race: refreshed character deleted'; end if;
  if not exists (select 1 from public.armory_characters where slug = 'stale-1' and details ? 'statistics') then raise exception 'race: refreshed section removed'; end if;
  if not exists (select 1 from public.armory_guilds where slug = 'guild-2') then raise exception 'race: refreshed guild deleted'; end if;
  if not exists (select 1 from public.armory_members where guild_slug = 'guild-2') then raise exception 'race: refreshed guild lost its member'; end if;
  if not exists (select 1 from public.armory_characters where slug = 'gone-2') then raise exception 'race: locked character not skipped'; end if;
  if exists (select 1 from public.armory_characters where slug = 'gone-3') then raise exception 'race: unlocked stale character kept'; end if;
  if (select count(*) from public.armory_rank_snapshots where slug = 'gone-4') <> 2 then raise exception 'race: character with a locked snapshot lost rows'; end if;
  if not exists (select 1 from public.armory_members where guild_slug = 'guild-4') then raise exception 'race: guild with a locked member lost it'; end if;
  if not exists (select 1 from public.armory_guilds where slug = 'guild-4') then raise exception 'race: guild with a locked member deleted'; end if;
  if not exists (select 1 from public.armory_guilds where slug = 'guild-6') then raise exception 'race: guild with a locked editor deleted'; end if;
  if not exists (select 1 from public.guild_profiles where slug = 'guild-6') then raise exception 'race: guild with a locked editor lost its profile'; end if;
  if not exists (select 1 from public.guild_editors where slug = 'guild-6') then raise exception 'race: locked editor deleted'; end if;
end $$;
-- An editor appointed while the purge holds a stale guild and its profile waits for the purge, never the other way
-- round: session d takes the locks of the purge's first statement on a new stale guild and its profile, then c
-- appoints an editor to it.
insert into public.armory_guilds (region, slug, guild_id, name, faction, ruleset_id, ruleset, fetched_at, checked_at)
  values ('eu', 'guild-8', 600008, 'G', 'Alliance', 1, 'PvP', now() - interval '40 days', now())
  on conflict (region, slug) do update set fetched_at = excluded.fetched_at;
insert into public.guild_profiles (region, slug) values ('eu', 'guild-8');
select dblink_connect('c', 'dbname=' || current_database() || ' user=postgres');
select dblink_connect('d', 'dbname=' || current_database() || ' user=postgres');
select dblink_exec('d', 'begin');
select * from dblink('d', $q$
  with p as materialized (
    select region,slug from public.armory_guilds where slug = 'guild-8' and fetched_at<now()-interval '30 days' for update skip locked
  ), lp as materialized (
    select g.region,g.slug from public.guild_profiles g join p on g.region=p.region and g.slug=p.slug for update of g skip locked
  ) select (select count(*) from p)::int, (select count(*) from lp)::int$q$) as t(guilds int, profiles int);
select dblink_send_query('c', $q$insert into public.guild_editors (region, slug, user_id)
  values ('eu', 'guild-8', '00000000-0000-0000-0000-000000000601')$q$);
select pg_sleep(1);
do $$ begin
  if dblink_is_busy('c') = 0 then raise exception 'race: an editor joined a guild profile the purge holds'; end if;
end $$;
select dblink_exec('d', 'rollback');
select * from dblink_get_result('c') as t(r text);
do $$ begin
  if not exists (select 1 from public.guild_editors where slug = 'guild-8') then raise exception 'race: the waiting editor was lost'; end if;
end $$;
select public.armory_purge_batch(1000);
do $$ begin
  if exists (select 1 from public.armory_characters where slug = 'gone-2') then raise exception 'race: skipped character never picked up'; end if;
  if exists (select 1 from public.armory_characters where slug = 'gone-4') then raise exception 'race: character with a locked snapshot never picked up'; end if;
  if exists (select 1 from public.armory_guilds where slug = 'guild-4') then raise exception 'race: guild with a locked member never picked up'; end if;
  if exists (select 1 from public.armory_guilds where slug = 'guild-6') then raise exception 'race: guild with a locked editor never picked up'; end if;
  if exists (select 1 from public.guild_editors where slug in ('guild-6', 'guild-8')) then raise exception 'race: editors of stale guilds kept'; end if;
  if not exists (select 1 from public.armory_characters where slug = 'gone-1') then raise exception 'race: refreshed character deleted later'; end if;
end $$;
select 'race ok';`;

const RACE_CONTAINER = process.env.ARMORY_PURGE_RACE_CONTAINER;

test.skipIf(!RACE_CONTAINER)("a row refreshed or locked by another session while the purge runs is kept, and picked up later if still stale", () => {
  const container = RACE_CONTAINER!;
  const psql = (db: string, input: string) => execFileSync("docker",
    ["exec", "-i", container, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-qAt", "-d", db], { input, encoding: "utf8" });
  psql("postgres", "drop database if exists armory_purge_race; create database armory_purge_race;");
  try {
    // Step 1 runs as production runs it, with CONCURRENTLY, one statement at a time.
    // Roles are cluster-wide, so a second run finds them.
    const setup = schema().map((sql) => sql.replace(/create role (\w+);/g, (_, role) =>
      `do $$ begin create role ${role}; exception when duplicate_object then null; end $$;`));
    const out = psql("armory_purge_race", [...setup, INDEXES, PURGE_MIGRATION, seedSql(COUNT), RACE_SQL].join(";\n"));
    expect(out).toContain("race ok");

    // Worst case for one hourly call, shaped on production: 2,000 section rewrites on ~5 KB details, 2,000 stale
    // characters with 6 snapshots each and 2,000 expired members. One armory_purge_batch(2000) call must stay well
    // inside the API's 8 s statement timeout.
    const timing = psql("armory_purge_race", `
      ${character("'section-' || i", "300000 + i", "'stale'")} from generate_series(1, 2500) i;
      update public.armory_characters set details = jsonb_set(details, '{statistics,rows}', to_jsonb(repeat('x', 5000)))
        where slug like 'section-%';
      ${character("'old-' || i", "400000 + i", "'gone'")} from generate_series(1, 2000) i;
      insert into public.armory_rank_snapshots (region, slug, captured_on, ruleset_id, placements)
      select 'eu', 'old-' || i, current_date - d, 1, '{}'::jsonb from generate_series(1, 2000) i, generate_series(0, 5) d;
      insert into public.armory_guilds (region, slug, guild_id, name, faction, ruleset_id, ruleset, fetched_at, checked_at)
      values ('eu', 'busy-guild', 500000, 'G', 'Alliance', 1, 'PvP', now(), now());
      insert into public.armory_members (region, guild_slug, character_slug, fetched_at)
      select 'eu', 'busy-guild', 'old-member-' || i, now() - interval '40 days' from generate_series(1, 2000) i;
      analyze;
      create temporary table t0 as select clock_timestamp() as at;
      select 'removed ' || public.armory_purge_batch(2000);
      select 'ms ' || round(extract(epoch from clock_timestamp() - at) * 1000) from t0;
      select 'character indexes ' || count(*) from pg_indexes where schemaname = 'public' and tablename = 'armory_characters';`);
    const ms = Number(/^ms (\d+)$/m.exec(timing)![1]);
    console.log(`armory_purge_batch(2000) worst case: ${timing.trim().split("\n").join(", ")}`);
    expect(ms).toBeLessThan(3000);
  } finally {
    psql("postgres", "drop database if exists armory_purge_race;");
  }
}, 300_000);
