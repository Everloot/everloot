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
  "armory_rank_days",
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
  await db.exec(read("20261228090000_armory_take_indexes").replaceAll(/\bconcurrently /g, ""));
  await db.exec(read("20261228090100_armory_rank_day_and_light_take"));
  await db.exec(read("20261229120000_armory_rank_copy_time_limit"));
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

test("armory_snapshot_ranks leaves the same rows when it runs twice for one day, also on the next UTC day", async () => {
  // A run that started yesterday (UTC) sends yesterday's day, so both calls below run on the day after it.
  const copy = "select public.armory_snapshot_ranks('us', (now() at time zone 'UTC')::date - 1)";
  const { once } = await onceAndTwice(copy);
  expect(once.armory_rank_snapshots).toHaveLength(1);
  // The board has moved on since the first call, and the day's copy stays as it was.
  await db.exec(`${upsertCharacter("newcomer")}; update public.armory_characters set item_level = 1 where slug = 'stored'; ${copy}`);
  expect((await rows()).armory_rank_snapshots).toEqual(once.armory_rank_snapshots);
  // Today is a day of its own, and the call without a day means today.
  await db.exec("select public.armory_snapshot_ranks('us', (now() at time zone 'UTC')::date)");
  const both = (await rows()).armory_rank_snapshots;
  expect(both).toHaveLength(3);
  await db.exec("select public.armory_snapshot_ranks('us')");
  expect((await rows()).armory_rank_snapshots).toEqual(both);
});

test("a rank copy that found nobody to rank stays empty when it runs again, also on the next UTC day", async () => {
  await db.exec("delete from public.armory_characters");
  for (const day of ["(now() at time zone 'UTC')::date - 1", "(now() at time zone 'UTC')::date"]) {
    const copy = `select public.armory_snapshot_ranks('us', ${day})`;
    await db.exec(`delete from public.armory_characters; ${copy}`);
    // The first profile to rank arrives between the call and its repeat.
    await db.exec(`${upsertCharacter("newcomer")}; ${copy}`);
    expect((await rows()).armory_rank_snapshots).toEqual([]);
  }
  // The other region has a day of its own.
  await db.exec(`${upsertCharacter("newcomer").replace("'us'", "'eu'")};
    select public.armory_snapshot_ranks('eu', (now() at time zone 'UTC')::date)`);
  expect((await rows()).armory_rank_snapshots).toHaveLength(1);
});

test("a day that was copied before finished days were noted stays as it was", async () => {
  await db.exec("select public.armory_snapshot_ranks('us'); delete from public.armory_rank_days;");
  const before = (await rows()).armory_rank_snapshots;
  await db.exec(`${upsertCharacter("newcomer")}; select public.armory_snapshot_ranks('us')`);
  expect((await rows()).armory_rank_snapshots).toEqual(before);
});

test("a rank copy that fails part way saves nothing, and its retry saves the whole day", async () => {
  const today = "(now() at time zone 'UTC')::date";
  await db.exec(`${upsertCharacter("zulu")};
    create function public.stop_zulu() returns trigger language plpgsql as
      $$ begin if new.slug = 'zulu' then raise exception 'cut off'; end if; return new; end $$;
    create trigger stop_zulu after insert on public.armory_rank_snapshots for each row execute function public.stop_zulu();`);
  await expect(db.exec(`select public.armory_snapshot_ranks('us', ${today})`)).rejects.toThrow("cut off");
  expect(await rows()).toMatchObject({ armory_rank_snapshots: [], armory_rank_days: [] });
  await db.exec("drop trigger stop_zulu on public.armory_rank_snapshots; drop function public.stop_zulu();");
  await db.exec(`select public.armory_snapshot_ranks('us', ${today})`);
  expect((await rows()).armory_rank_snapshots).toHaveLength(2);
});

test.each(["- 2", "+ 1", "+ null::integer"])("armory_snapshot_ranks refuses the day today %s", async (offset) => {
  await expect(
    db.exec(`select public.armory_snapshot_ranks('us', (now() at time zone 'UTC')::date ${offset})`),
  ).rejects.toThrow("Invalid armory rank day");
});

test("only the rank copy has a longer time limit, and its undo takes just that away", async () => {
  const functions = async () => (await db.query<{ name: string; config: string[]; rest: string }>(
    `select p.oid::regprocedure::text as name, p.proconfig as config, md5(p.prosrc || p.proacl::text || p.prosecdef) as rest
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'armory%' order by 1`,
  )).rows;
  const limited = await functions();
  expect(limited.filter((f) => f.config?.some((c) => c.startsWith("statement_timeout"))).map((f) => f.name)).toEqual([
    "armory_snapshot_ranks(text)", "armory_snapshot_ranks(text,date)",
  ]);
  await db.exec(readFileSync(new URL("../../supabase/rollbacks/20261229120000_armory_rank_copy_time_limit.sql", import.meta.url), "utf8"));
  expect(await functions()).toEqual(limited.map((f) => ({ ...f, config: f.config?.filter((c) => !c.startsWith("statement_timeout")) ?? null })));
  await db.exec(read("20261229120000_armory_rank_copy_time_limit"));
  expect(await functions()).toEqual(limited);
});

test("deleting a character still removes its saved ranks", async () => {
  await db.exec("select public.armory_snapshot_ranks('us'); delete from public.armory_characters where slug = 'stored'");
  expect((await rows()).armory_rank_snapshots).toEqual([]);
});
