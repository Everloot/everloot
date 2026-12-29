import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";

/**
 * Hiding a character while the daily rank copy holds its row (20261229130000_armory_hide_during_rank_copy.sql), on the
 * real SQL of every migration. PGlite has one connection, so a trigger answers the delete as a held row would. The same
 * with two real sessions, by hand on a scratch PostgreSQL with dblink:
 *   psql -v ON_ERROR_STOP=1 -f supabase/tests/armory_hidden_reads.sql -f supabase/tests/armory_hide_during_copy.sql
 */
const SUPABASE = new URL("../../supabase/", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, SUPABASE), "utf8");
const FILE = "20261229130000_armory_hide_during_rank_copy.sql";
const HIDE = "select public.armory_hide('us','hide-first')";
const COPY = "select public.armory_snapshot_ranks('us')";
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role; create role backup_exporter;");
  for (const name of readdirSync(new URL("migrations/", SUPABASE)).filter((n) => n.endsWith(".sql")).sort())
    // PGlite runs a script in a transaction, where a concurrent index build cannot run.
    await db.exec(read(`migrations/${name}`).replaceAll(/\bconcurrently /gi, ""));
  await db.exec(read("tests/armory_hidden_reads.sql"));
  await db.exec(`create table public.test_held(what text);
    create function public.test_hold() returns trigger language plpgsql as $$ begin
      if exists (select 1 from public.test_held where what = tg_table_name) then
        raise exception 'canceling statement due to lock timeout' using errcode = 'lock_not_available';
      end if;
      return coalesce(old, new);
    end $$;
    create trigger test_hold before delete on public.armory_characters for each row execute function public.test_hold();
    create trigger test_hold before delete on public.armory_members for each row execute function public.test_hold();
    create trigger test_hold before insert on public.armory_hides for each statement execute function public.test_hold();`);
}, 120_000);
afterAll(() => db.close());
// Each test starts from the same rows.
beforeEach(() => db.exec("begin"));
afterEach(() => db.exec("rollback"));

const hold = (...tables: string[]) => db.exec(`delete from public.test_held; ${tables.map((t) => `insert into public.test_held values ('${t}');`).join("")}`);
const shown = async () =>
  (await db.query<{ read_name: string }>("select read_name from pg_temp.armory_shown() where shown")).rows.map((r) => r.read_name);
const cleanup = async () => (await db.query<{ n: number }>("select public.armory_purge_hidden() as n")).rows[0].n;
/** How many rows of the hidden character are stored, and whether it is marked. */
const stored = async () =>
  (await db.query(`select (select count(*)::int from public.armory_characters where slug='hide-first') as characters,
    (select count(*)::int from public.armory_rank_snapshots where slug='hide-first') as ranks,
    (select count(*)::int from public.armory_links where slug='hide-first') as links,
    (select count(*)::int from public.armory_members where character_slug='hide-first') as members,
    (select count(*)::int from public.armory_queue where slug='hide-first') as queued,
    (select count(*)::int from public.armory_hides where slug='hide-first') as hides`)).rows[0];
const GONE = { characters: 0, ranks: 0, links: 0, members: 0, queued: 0, hides: 1 };

test("a hide removes every row at once when nothing holds them", async () => {
  await db.exec(HIDE);
  expect(await stored()).toEqual(GONE);
  expect(await cleanup()).toBe(0);
});

test("a hide during the copy is saved, and no public read shows the character", async () => {
  const before = await shown();
  expect(before.length).toBeGreaterThan(20);
  await db.exec(COPY);
  await hold("armory_characters");
  await db.exec(HIDE);
  expect(await stored()).toEqual({ characters: 1, ranks: 2, links: 1, members: 0, queued: 0, hides: 1 });
  expect(await shown()).toEqual([]);
  // The cleanup passes over a row that is still held, without an error, and takes it the next time.
  expect(await cleanup()).toBe(0);
  await hold();
  expect(await cleanup()).toBe(1);
  expect(await stored()).toEqual(GONE);
  expect((await db.query("select slug from public.armory_characters order by 1")).rows).toEqual([{ slug: "other-second" }, { slug: "stay-third" }]);
});

test("a held roster row does not cancel the hide either", async () => {
  await hold("armory_members");
  await db.exec(HIDE);
  expect(await stored()).toEqual({ ...GONE, members: 1, queued: 1 });
  expect(await shown()).toEqual([]);
  await hold();
  expect(await cleanup()).toBe(2);
  expect(await stored()).toEqual(GONE);
});

test("a hide whose mark cannot be saved fails and changes nothing", async () => {
  await hold("armory_hides");
  await db.exec("savepoint s");
  await expect(db.exec(HIDE)).rejects.toThrow("lock timeout");
  await db.exec("rollback to s");
  expect(await stored()).toEqual({ characters: 1, ranks: 1, links: 1, members: 1, queued: 1, hides: 0 });
});

test("an error other than a held row still fails the hide", async () => {
  await db.exec(`create or replace function public.test_hold() returns trigger language plpgsql as
    $$ begin raise exception 'something else'; end $$; savepoint s`);
  await expect(db.exec(HIDE)).rejects.toThrow("something else");
  await db.exec("rollback to s");
});

const row = JSON.stringify([{
  slug: "hide-first", character_id: 990001, name: "Hidecopy", surname: "First", level: 60, ruleset_id: 2, ruleset: "Normal",
  race_id: 1, race: "Human", class_id: 8, class: "Mage", faction: "Alliance", item_level: 69, guild_slug: "copy-owls",
}]);
const guild = JSON.stringify({ slug: "copy-owls", guild_id: 990001, name: "Copy Owls", faction: "Alliance", ruleset_id: 2, ruleset: "Normal", member_count: 3 });
const members = JSON.stringify([{ character_slug: "hide-first", name: "Hidecopy", surname: "First", level: 60, class_id: 8, race_id: 1, rank: 0 }]);
const player = JSON.stringify([{ name: "Hidecopy", surname: "First", realm: "US PvE", race: "Human", class: "MAGE", level: 60, seen: "2026-12-28", region: "us", slug: "hide-first" }]);

test("a later crawl, refresh or copy brings no row of a hidden character back", async () => {
  await db.exec(HIDE);
  for (const call of [
    `select public.armory_upsert_characters('us', '${row}')`,
    `select public.armory_upsert_guild('us', '${guild}', '${members}')`,
    "select public.armory_touch('us', 'character', array['hide-first'])",
    "select public.armory_enqueue('us', 'character', 'hide-first', 'players')",
    "select public.armory_refresh('us', 'hide-first')",
    "select public.armory_retry('us', 'character', 'hide-first', '1 hour')",
    "select public.armory_missing('us', 'character', 'hide-first')",
    `select public.upsert_players_armory('forever', '${player}')`,
    "select public.armory_seed_from_players()",
    "select public.armory_spider_guilds('us', 100)",
    "select public.armory_associate('00000000-0000-4000-8000-000000009902', '00000000-0000-4000-8000-000000009901', 'us', 'hide-first')",
    COPY,
  ]) {
    await db.exec(call);
    expect(await stored(), call).toEqual(GONE);
  }
  expect((await db.query("select slug from public.armory_take('us', 'character', 100) where slug = 'hide-first'")).rows).toEqual([]);
});

test("a later copy saves no rank for a hidden character whose row is still there", async () => {
  await hold("armory_characters");
  await db.exec(HIDE);
  await db.exec(`${COPY}; select public.armory_upsert_characters('us', '${row}'); select public.armory_upsert_guild('us', '${guild}', '${members}')`);
  expect(await stored()).toEqual({ characters: 1, ranks: 1, links: 1, members: 0, queued: 0, hides: 1 });
  expect(await shown()).toEqual([]);
});

test("only the server can hide or clean up, and the file can run twice and be undone", async () => {
  // The files have their own transactions.
  const inner = (path: string) => read(path).replace(/^(begin|commit);$/gm, "");
  const functions = async () =>
    (await db.query(`select oid::regprocedure::text as name, prosrc, proconfig, prosecdef,
        array(select r from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r, oid, 'EXECUTE')) as callers
      from pg_proc where proname in ('armory_hide', 'armory_purge_hidden') order by 1`)).rows as { name: string; callers: string[]; prosrc: string }[];
  const now = await functions();
  expect(now.map((f) => [f.name, f.callers])).toEqual([
    ["armory_hide(text,text)", ["service_role"]], ["armory_purge_hidden()", ["service_role"]],
  ]);
  await db.exec(inner(`migrations/${FILE}`));
  expect(await functions()).toEqual(now);

  // The undo takes the leftover rows with it, or stops while one is in use.
  await hold("armory_characters");
  await db.exec(`${HIDE}; savepoint s`);
  await expect(db.exec(inner(`rollbacks/${FILE}`))).rejects.toThrow("in use");
  await db.exec("rollback to s");
  await hold();
  await db.exec(inner(`rollbacks/${FILE}`));
  expect(await stored()).toEqual(GONE);
  const undone = await functions();
  expect(undone.map((f) => [f.name, f.callers])).toEqual([["armory_hide(text,text)", ["service_role"]]]);
  const old = read("migrations/20261203160000_guild_directory_revision.sql");
  expect(old).toContain(undone[0].prosrc);
  await db.exec(inner(`rollbacks/${FILE}`));
  await db.exec(inner(`migrations/${FILE}`));
  expect(await functions()).toEqual(now);
});
