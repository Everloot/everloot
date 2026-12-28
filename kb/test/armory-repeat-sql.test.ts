import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

/**
 * Which armory writes can run twice (kb/src/armory/store.ts, SENT_ONCE). A retry can follow a try that was saved but
 * whose answer was lost, so each function runs once and then twice on the same rows, on the real SQL.
 */
const read = (name: string) => readFileSync(new URL(`../../supabase/migrations/${name}.sql`, import.meta.url), "utf8");
const TABLES = [
  "armory_characters", "armory_guilds", "armory_members", "armory_queue", "armory_runs", "armory_rank_snapshots",
];
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  const links = read("20261021190000_character_links");
  const profiles = read("20261119190000_guild_profiles");
  const upsertGuild = profiles.slice(profiles.indexOf("create or replace function public.armory_upsert_guild"));
  await db.exec(`create role anon; create role authenticated; create role service_role; create role backup_exporter;
    create table public.users(id uuid primary key);
    create table public.character_suppressions(realm text,character text);
    create table public.intake_quota_buckets(bucket text primary key,count int,reset_at timestamptz);
    create function public.create_api_key(uuid,text,text,text,text[]) returns text language sql as 'select null::text';`);
  await db.exec(links.slice(0, links.indexOf("alter table public.api_keys")));
  for (const name of [
    "20261021130000_players", "20261025120000_guilds", "20261109120000_armory", "20261109130000_armory_touch_members",
    "20261112190000_armory_profiles", "20261117120000_armory_progress", "20261117140000_armory_full_name_search",
    "20261117160000_armory_discovery", "20261119120000_armory_directory", "20261122100000_armory_details_columns",
    "20261125110000_armory_roster_last_login", "20261203104500_armory_rank_snapshots",
  ]) await db.exec(read(name));
  await db.exec(profiles.slice(profiles.indexOf("create table if not exists public.guild_profiles"),
    profiles.indexOf("alter table public.guild_profiles enable")));
  await db.exec("alter table public.armory_guilds add column if not exists crest jsonb;");
  await db.exec(upsertGuild.slice(0, upsertGuild.indexOf("$$;") + 3));
  // PGlite runs a script in a transaction, where a concurrent index build cannot run.
  await db.exec(read("20261216090000_armory_purge_indexes").replaceAll(/\bconcurrently /g, ""));
  await db.exec(read("20261216090100_armory_purge_batched"));
}, 60_000);
afterAll(() => db.close());

const character = (slug: string, guild: string | null = null) =>
  JSON.stringify([{
    slug, character_id: 1, name: "Name", surname: "", level: 60, ruleset_id: 1, ruleset: "PvP", race_id: 7, race: "Gnome",
    class_id: 8, class: "Mage", faction: "Alliance", item_level: 60, gear_score: 100, honorable_kills: 5, guild_slug: guild,
  }]);
const guild = JSON.stringify({ slug: "owls", guild_id: 1, name: "Owls", faction: "Alliance", ruleset_id: 1, ruleset: "PvP", member_count: 1 });
const members = JSON.stringify([{ character_slug: "ember", name: "Ember", surname: "", level: 60, class_id: 8, race_id: 7, rank: 0 }]);
const upsertCharacter = (slug: string, inGuild?: string) => `select public.armory_upsert_characters('us', '${character(slug, inGuild)}')`;

/** The rows after the calls so far, without the times of day they were written. */
async function rows() {
  const out: Record<string, string[]> = {};
  for (const table of TABLES) {
    const { rows } = await db.query<{ row: string }>(
      `select (to_jsonb(t) - array['fetched_at','checked_at','added_at','ran_at','next_at','requested_at'])::text as row from public.${table} t order by 1`,
    );
    out[table] = rows.map((r) => r.row);
  }
  return out;
}
async function onceAndTwice(call: string) {
  await db.exec(call);
  const once = await rows();
  await db.exec(call);
  return { once, twice: await rows() };
}

beforeEach(async () => {
  await db.exec(`truncate ${TABLES.map((t) => `public.${t}`).join(",")}, public.players cascade;`);
  // A stored character in a guild nobody read, a queued guild, and a queued character that is not stored.
  await db.exec(`${upsertCharacter("stored", "unread-one")}; delete from public.armory_queue;
    insert into public.armory_queue(region,kind,slug,source) values ('us','character','ember','players'),('us','guild','owls','players');`);
});

test.each([
  ["armory_upsert_characters", upsertCharacter("ember", "new-guild")],
  ["armory_upsert_guild", `select public.armory_upsert_guild('us', '${guild}', '${members}')`],
  ["armory_touch", "select public.armory_touch('us', 'character', array['stored','ember'])"],
  ["armory_seed_from_players", "select public.armory_seed_from_players()"],
])("%s leaves the same rows when it runs twice", async (name, call) => {
  if (name === "armory_seed_from_players")
    await db.exec("insert into public.players(ruleset,realm_key,name_key,realm,name,race,class,level,guild,last_seen) values ('normal','us-one','someone','US-One','Someone','Human','MAGE',10,'Seeded Guild','2026-12-01')");
  const before = await rows();
  const { once, twice } = await onceAndTwice(call);
  if (name !== "armory_touch") expect(once).not.toEqual(before);
  expect(twice).toEqual(once);
});

test.each([
  ["armory_record_run", "select public.armory_record_run('us', 0)"],
  ["armory_retry", "select public.armory_retry('us', 'character', 'ember', '1 hour')"],
  ["armory_missing", "select public.armory_missing('us', 'character', 'ember')"],
  ["armory_spider_guilds", "select public.armory_spider_guilds('us', 1)"],
  ["armory_purge", "select public.armory_purge_batch(1)"],
])("%s does more when it runs twice", async (_, call) => {
  await db.exec(`${upsertCharacter("other", "unread-two")}; delete from public.armory_queue where slug like 'unread%';
    insert into public.armory_queue(region,kind,slug,source,tries,added_at)
      select 'us','character','old-'||i,'players',3,now()-interval '100 days' from generate_series(1,3) i;`);
  const { once, twice } = await onceAndTwice(call);
  expect(twice).not.toEqual(once);
});

test("armory_snapshot_ranks does nothing twice in one day, and saves a second day when the day has changed", async () => {
  const { once, twice } = await onceAndTwice("select public.armory_snapshot_ranks('us')");
  expect(once.armory_rank_snapshots).not.toEqual([]);
  expect(twice).toEqual(once);
  // The first call's day becomes yesterday, as it does for a second call after midnight.
  await db.exec("update public.armory_rank_snapshots set captured_on = captured_on - 1; select public.armory_snapshot_ranks('us')");
  expect((await rows()).armory_rank_snapshots).toHaveLength(2 * once.armory_rank_snapshots.length);
});

test("asking again in a day leaves the stored character as it was, and takes it again only after that day", async () => {
  const stored = async () => (await db.query("select * from public.armory_characters where region='us' and slug='stored'")).rows;
  const taken = async () => (await db.query<{ slug: string }>("select slug from public.armory_take('us', 'character', 100)")).rows.map((r) => r.slug);
  await db.exec("update public.armory_characters set fetched_at=now()-interval '10 days' where slug='stored'; delete from public.armory_queue where slug='stored'");
  const before = await stored();
  expect(before).toHaveLength(1);
  expect(await taken()).toContain("stored");
  await db.exec("select public.armory_retry('us', 'character', 'stored', '1 day')");
  expect(await stored()).toEqual(before);
  expect(await taken()).not.toContain("stored");
  await db.exec("update public.armory_queue set next_at=next_at-interval '1 day' where slug='stored'");
  expect(await taken()).toContain("stored");
});
