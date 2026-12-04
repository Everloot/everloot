import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../supabase/${path}`, import.meta.url), "utf8");

/** The directory and the disbanded-guild migrations, each applied twice and checked. */
async function directory(db: PGlite) {
  // Unrelated prerequisites are minimal stand-ins; the players, guilds and armory SQL is real.
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.users(id uuid primary key);
    create table public.character_suppressions(realm text,character text);
    create table public.intake_quota_buckets(bucket text primary key,count int,reset_at timestamptz);
    create function public.create_api_key(uuid,text,text,text,text[]) returns text language sql as 'select null::text';`);
  const links = read("migrations/20261021190000_character_links.sql");
  await db.exec(links.slice(0, links.indexOf("alter table public.api_keys")));
  for (const migration of [
    "20261021130000_players", "20261022160000_players_realm_key", "20261025120000_guilds",
    "20261109120000_armory", "20261109130000_armory_touch_members", "20261112190000_armory_profiles",
  ]) await db.exec(read(`migrations/${migration}.sql`));
  for (let i = 0; i < 2; i++) await db.exec(read("migrations/20261117170000_armory_guild_directory.sql"));
  await db.exec(read("tests/armory_guild_directory.sql"));
  expect((await db.query("select count(*)::int as n from public.armory_guilds")).rows).toEqual([{ n: 0 }]);
  // Disbanded guilds (Blizzard's "DELETED" record) leave the directory and the counts; the directory's own checks still pass.
  for (let i = 0; i < 2; i++) await db.exec(read("migrations/20261118120000_armory_disbanded_guilds.sql"));
  await db.exec(read("tests/armory_guild_directory.sql"));
  await db.exec(read("tests/armory_disbanded_guilds.sql"));
}

/** 20261126110000_armory_honest_ranks.sql, with the play history columns its rank reads (the rest of that file is unrelated). */
async function honestRanks(db: PGlite) {
  const history = read("migrations/20261121100000_armory_play_history.sql");
  await db.exec(history.slice(history.indexOf("alter table public.armory_characters"), history.indexOf("-- 2. Boards and ranks.")));
  await db.exec(read("migrations/20261126110000_armory_honest_ranks.sql"));
}

test("the guild directory migration counts read members, honours both hides, and is safe twice", async () => {
  const db = new PGlite();
  try {
    await directory(db);
    await honestRanks(db);
    // Guilds picked before their characters are counted, and the ladder's member counts in one read: the same answers.
    for (let i = 0; i < 2; i++) await db.exec(read("migrations/20261203150000_guilds_find_fast.sql"));
    await db.exec(read("tests/armory_guild_directory.sql"));
    await db.exec(read("tests/armory_disbanded_guilds.sql"));
    await db.exec(read("tests/guilds_find_fast.sql"));
  } finally { await db.close(); }
}, 60_000);

test("the fast directory refuses to go before 20261126110000, changing nothing, and applies once that is in", async () => {
  const db = new PGlite();
  try {
    await directory(db);
    await expect(db.exec(read("migrations/20261203150000_guilds_find_fast.sql"))).rejects.toThrow(/Apply 20261126110000_armory_honest_ranks\.sql first/);
    expect((await db.query(`select to_regprocedure('public.guild_member_counts(text,jsonb)') is null as none,
      to_regprocedure('public.armory_guild_directory(text,text,smallint,text,integer,integer,integer)') is null as no_min`)).rows)
      .toEqual([{ none: true, no_min: true }]);
    await honestRanks(db);
    await db.exec(read("migrations/20261203150000_guilds_find_fast.sql"));
    await db.exec(read("tests/guilds_find_fast.sql"));
  } finally { await db.close(); }
}, 60_000);
