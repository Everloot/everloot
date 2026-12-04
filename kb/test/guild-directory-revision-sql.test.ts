import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path: string) => readFileSync(new URL(`../../supabase/${path}`, import.meta.url), "utf8");

test("the guild directory revision moves on every hide and unhide, the roster date and quota scope hold, and it is safe twice", async () => {
  const db = new PGlite();
  try {
    // Unrelated prerequisites are minimal stand-ins; the quota, players, guilds and armory SQL is real.
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table public.users(id uuid primary key);
      create table public.character_suppressions(realm text,character text);
      create function public.create_api_key(uuid,text,text,text,text[]) returns text language sql as 'select null::text';`);
    await db.exec(read("migrations/20261007220000_intake_quotas.sql"));
    const links = read("migrations/20261021190000_character_links.sql");
    await db.exec(links.slice(0, links.indexOf("alter table public.api_keys")));
    for (const migration of [
      "20261021130000_players", "20261022160000_players_realm_key", "20261025120000_guilds",
      "20261109120000_armory", "20261109130000_armory_touch_members", "20261112190000_armory_profiles",
      "20261117120000_armory_progress", "20261117140000_armory_full_name_search", "20261117150000_armory_lookup",
    ]) await db.exec(read(`migrations/${migration}.sql`));
    for (let i = 0; i < 2; i++) await db.exec(read("migrations/20261203160000_guild_directory_revision.sql"));
    await db.exec(read("tests/guild_directory_revision.sql"));
    // The test rolls back; the one revision row and both triggers stay after a second apply.
    expect((await db.query("select scope from public.data_revisions")).rows).toEqual([{ scope: "guild-directory" }]);
    expect((await db.query("select count(*)::int as n from pg_trigger where tgname in ('guild_suppressions_revision','armory_hides_revision')")).rows)
      .toEqual([{ n: 2 }]);
    // The lookup's own test still passes on the replaced quota function.
    await db.exec(read("tests/armory_lookup.sql"));
  } finally { await db.close(); }
}, 60_000);
