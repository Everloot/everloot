import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "vitest";

/**
 * armory_take on the real SQL: the version that uses one index per reason must pick the same profiles, in the same
 * order, as the version it replaces, and read fewer rows for it (#2281).
 */
const read = (path: string) => readFileSync(new URL(`../../supabase/${path}.sql`, import.meta.url), "utf8");
const migration = (name: string) => read(`migrations/${name}`);
const LIGHT = "20261228090100_armory_rank_day_and_light_take";
const INDEXES = "20261228090000_armory_take_indexes";
const plain = (sql: string) => sql.replaceAll(/\bconcurrently /g, ""); // PGlite runs a script in a transaction.
let db: PGlite;

/** One function's `create or replace` statement out of a migration. */
function definition(name: string, sql: string) {
  const from = sql.indexOf(`create or replace function public.${name}(`);
  return sql.slice(from, sql.indexOf("\n$$;", from) + 4);
}
const functions = async () =>
  (await db.query<{ def: string }>(
    `select pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('armory_take','armory_snapshot_ranks') order by 1`,
  )).rows.map((r) => r.def);

beforeAll(async () => {
  db = new PGlite();
  const links = migration("20261021190000_character_links");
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
  ]) await db.exec(migration(name));
  const before = definition("armory_take", migration("20261203090000_armory_request_priority"));
  await db.exec(before);
  await db.exec(before.replace("public.armory_take(", "public.armory_take_before("));
  await db.exec(plain(migration("20261216090000_armory_purge_indexes")));

  // Made-up profiles: most are fresh, and every reason to be due appears, alone and together, in both regions.
  await db.exec(`
    select setseed(0.42);
    insert into public.armory_characters(region, slug, character_id, name, surname, level, ruleset_id, ruleset, race_id, race,
        class_id, class, faction, item_level, gear_score, honorable_kills, details, fetched_at, checked_at, last_login, addon_seen)
      select r, r || '-' || i, i, 'N' || i, '', 60, 1 + i % 3, 'PvP', 7, 'Gnome', 8, 'Mage', 'Alliance',
        case when random() < 0.9 then (i * 7919 % 100003) / 100.0 end, case when random() < 0.5 then (i * 104729 % 100019) / 100.0 end,
        case when random() < 0.3 then i::bigint * 1299709 % 100043 end,
        case when random() < 0.97 then jsonb_build_object('revision', 1, 'retry', random() < 0.02) else '{}'::jsonb end,
        now(), now() - random() * interval '19 days' - case when random() < 0.02 then interval '10 days' else interval '0' end,
        now() - random() * interval '200 days',
        case when random() < 0.02 then current_date - (random() * 10)::int end
      from unnest(array['us', 'eu']) r, generate_series(1, 4000) i;
    -- Rows checked at the same moment are ordered by name.
    update public.armory_characters set checked_at = now() - interval '22 days' where character_id % 501 = 0;
    update public.armory_characters set checked_at = now() - interval '10 minutes' where character_id % 7 = 0;
    insert into public.armory_hides(region, slug) select region, slug from public.armory_characters where character_id % 97 = 0;
    insert into public.armory_guilds(region, slug, guild_id, name, faction, ruleset_id, ruleset, member_count, fetched_at, checked_at)
      select r, 'g-' || i, i, 'G' || i, 'Horde', 1, 'PvP', 1, now(), now() - i * interval '1 hour'
      from unnest(array['us', 'eu']) r, generate_series(1, 700) i;
    insert into public.armory_queue(region, kind, slug, source, tries, added_at, next_at)
      select r, k, case k when 'guild' then 'g-' else r || '-' end || (i * 13), (array['players', 'website', 'refresh', 'roster'])[1 + i % 4],
        i % 3, now() - (i % 40) * interval '1 hour', now() + case when i % 5 = 0 then interval '1 day' else interval '-1 minute' end
      from unnest(array['us', 'eu']) r, unnest(array['guild', 'character']) k, generate_series(1, 120) i;
    alter table public.armory_links drop constraint armory_links_link_id_fkey;
    insert into public.armory_links(link_id, region, slug)
      select gen_random_uuid(), region, slug from public.armory_characters where character_id % 67 = 0;
  `);
  await db.exec(plain(migration(INDEXES)));
  await db.exec(migration(LIGHT));
  await db.exec("analyze");
}, 60_000);
afterAll(() => db.close());

const take = async (name: string, region: string, kind: string, limit: number | null) =>
  (await db.query<{ slug: string; tries: number; stored: boolean }>(`select * from public.${name}($1, $2, $3)`, [region, kind, limit])).rows;

test.each(["us", "eu"].flatMap((region) => ["character", "guild"].map((kind) => [region, kind])))(
  "armory_take picks the same %s %s rows in the same order",
  async (region, kind) => {
    const all = await take("armory_take_before", region, kind, 1_000_000);
    expect(all.length).toBeGreaterThan(200);
    expect(await take("armory_take", region, kind, 1_000_000)).toEqual(all);
    // Every length from nothing to far past the queue, so each place where one reason ends and the next starts is cut.
    for (const limit of [0, 1, 2, 7, 40, 41, 90, 100, 101, 150, 199, 200, 350])
      expect(await take("armory_take", region, kind, limit)).toEqual(all.slice(0, limit));
    for (const limit of [null, -1]) expect(await take("armory_take", region, kind, limit)).toEqual([]);
  },
);

test("the made-up profiles cover every reason to be due, and rows that must stay out", async () => {
  const picked = new Set((await take("armory_take", "us", "character", 1_000_000)).map((r) => r.slug));
  const { rows } = await db.query<{ why: string; slugs: string[] }>(`
    with c as (select c.*, c.checked_at < now() - interval '1 day' as day_old, c.details_revision is distinct from '1' as outdated
      from public.armory_characters c where c.region = 'us' and checked_at > now() - interval '20 days'
        and not exists (select 1 from public.armory_hides h where h.region = c.region and h.slug = c.slug)
        and not exists (select 1 from public.armory_queue q where q.region = c.region and q.kind = 'character' and q.slug = c.slug))
    select 'details' as why, array_agg(slug) as slugs from c where outdated
    union all select 'retry', array_agg(slug) from c where not outdated and details_retry and checked_at < now() - interval '1 hour'
    union all select 'login', array_agg(slug) from c where day_old and last_login > now() - interval '3 days'
    union all select 'addon', array_agg(slug) from c where day_old and addon_seen >= current_date - 3
    union all select 'link', array_agg(slug) from c where day_old and exists (select 1 from public.armory_links a where a.region = c.region and a.slug = c.slug)`);
  expect(rows).toHaveLength(5);
  for (const { why, slugs } of rows) {
    expect(slugs?.length, why).toBeGreaterThan(5);
    expect(slugs.filter((slug) => !picked.has(slug)), why).toEqual([]);
  }
  const hidden = await db.query<{ slug: string }>("select slug from public.armory_hides where region = 'us'");
  expect(hidden.rows.filter((r) => picked.has(r.slug))).toEqual([]);
});

test("armory_take reads fewer rows for the same pick", async () => {
  // Rows the reads of this transaction touched so far. The counter carries over, so each pick is a difference.
  const counted = async () => (await db.query<{ n: number }>(
    `select coalesce(sum(seq_tup_read + coalesce(idx_tup_fetch, 0)), 0)::int as n from pg_stat_xact_user_tables where relname like 'armory%'`,
  )).rows[0].n;
  async function rowsRead(name: string) {
    await db.exec("begin");
    try {
      const start = await counted();
      await db.exec(`select count(*) from public.${name}('us', 'character', 200)`);
      return await counted() - start;
    } finally { await db.exec("rollback"); }
  }
  const [before, after] = [await rowsRead("armory_take_before"), await rowsRead("armory_take")];
  expect(after).toBeGreaterThan(200);
  expect(after).toBeLessThan(before / 2);
});

test("the undo brings back the earlier functions, and the change can be applied again", async () => {
  const applied = await functions();
  expect(applied).toHaveLength(3);
  await db.exec(read(`rollbacks/${LIGHT}`));
  await db.exec(plain(read(`rollbacks/${INDEXES}`)));
  const undone = await functions();
  await db.exec(definition("armory_take", migration("20261203090000_armory_request_priority")));
  await db.exec(definition("armory_snapshot_ranks", migration("20261203104500_armory_rank_snapshots")));
  expect(await functions()).toEqual(undone);
  expect(undone).toHaveLength(2);
  await expect(db.exec(migration(LIGHT))).rejects.toThrow("apply 20261228090000_armory_take_indexes.sql first");
  await db.exec("rollback");
  await db.exec(plain(migration(INDEXES)));
  await db.exec(migration(LIGHT));
  expect(await functions()).toEqual(applied);
});
