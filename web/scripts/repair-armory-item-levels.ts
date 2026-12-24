/**
 * One-time repair for armory characters stored with missing item levels. It reads; it never writes to production.
 *
 * Since 2026-11-24/25, Blizzard's Forever equipment answer has no item level for a character who has logged in since the
 * change. The crawler stored those reads with null levels until PR #1641 (2026-11-27), and since then keeps a stored
 * level only when one exists, so these rows have no ranked item level and no Gear Score and are missing from the boards
 * and the /players gear columns. The armory pages fill the levels in at display time (lib/armory-file-levels.ts); this
 * script prepares the same fill for the stored rows. Until #2184 the crawler also stored a far too low total for a
 * character with a level on only some items (each unknown item counted 0); those rows are repaired here too.
 *
 * What it does:
 * 1. Reads every armory_characters row with at least one equipped item of null level, through the Supabase Management
 *    API's read-only query (a database_read token is enough: it runs as supabase_read_only_user).
 * 2. Reads the game files' item level for each of those item ids (ItemSparse, the private item shards the site reads).
 * 3. For each row: fills the null levels and works out item_level and gear_score by the crawler's own rule
 *    (storedGearNumbers in kb/src/armory/gear.ts): a stored number changes only when the items worn now prove it wrong,
 *    because every one's level is known and gives another number, or because even level 1 for the unknown ones gives
 *    more. The two numbers are checked on their own and neither is worked out from the other. An item the files give no
 *    level stays null. A number proven wrong is emptied when too few levels are known for a better one, so it no longer
 *    counts in the ranks and guild averages; no other number is ever emptied. The report lists each one under "emptied"
 *    with its old value, which is the way back, and the least the worn items can give.
 *    Every number that stays without proof (doubts, same file) is out of the SQL: the report lists it under "review"
 *    with the reasons and what the known slots alone would give, for a person to decide on, each apart from this repair.
 *    A level already stored is never changed; Blizzard's equipped and average item levels are left as they are.
 * 4. Prints the counts and a few old and new values. With --report <file>, writes one JSON line per row that changes or
 *    needs a person, with its old numbers and equipment (the backup) and its new numbers; it names characters, so keep it
 *    private. With --sql <file>, writes one SQL file for the owner to review and apply (Supabase SQL editor, as the
 *    postgres role). The SQL changes only equipment, item_level and gear_score, and only where the row's
 *    fetched_at is still the one read here, so a row the crawler has re-read since is left alone. A row that only gets
 *    levels carries no number, and a number is set only while the stored one and the row's levels are still those it was
 *    worked out from (repairSql). So a file applied late, or twice, never puts an old number back; make a new file after
 *    each one that is applied. It does not touch fetched_at or checked_at (the pages' "Last read"), details, or the
 *    queue, as the crawler's upsert would.
 *
 * Run from web/ (dry run, counts only):
 *   SUPABASE_ACCESS_TOKEN=... SUPABASE_PROJECT_REF=... NEXT_PUBLIC_GAME_ASSETS_URL=... \
 *   GAME_DATA_S3_ENDPOINT=... GAME_DATA_BUCKET=... GAME_DATA_ACCESS_KEY_ID=... GAME_DATA_SECRET_ACCESS_KEY=... \
 *   npx tsx --tsconfig tsconfig.scripts.json scripts/repair-armory-item-levels.ts [--limit <rows>] [--report <file>] [--sql <file>]
 */
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { doubts, provenGear, provenWrong, storedGearNumbers, type Doubt } from "@kb/armory/gear";

/** A stored equipped item, as the crawler writes it (kb/src/armory/parse.ts). */
export interface StoredItem { slot: string; item_id: number; name?: string; level: number | null; quality?: string; inventory_type?: string }
export interface StoredRow {
  region: string; slug: string; fetched_at: string; level: number;
  item_level: number | null; gear_score: number | null; equipped_item_level?: number | null; average_item_level?: number | null;
  equipment: StoredItem[];
}
export interface Repair {
  region: string; slug: string; fetched_at: string; level: number;
  /** Every item's level in the stored order, with the files' levels filled in: what `after` is worked out from. */
  levels: (number | null)[];
  /** Items that get the files' level, and items that stay without one. */
  filled: number; missing: number;
  /** Whether the SQL changes this row: a level to fill, or a number the gear proves wrong. */
  changes: boolean;
  /** Each number the SQL empties: the stored one, and the least the worn items can give, which is more. */
  emptied: Partial<Record<Metric, { old: number; least: number }>>;
  /** Why a number that stays may still be wrong, and what the known slots alone would give. Never in the SQL. */
  review: Doubt[];
  suggested: { item_level: number | null; gear_score: number | null } | null;
  before: { item_level: number | null; gear_score: number | null };
  after: { item_level: number | null; gear_score: number | null };
}

const METRICS = ["item_level", "gear_score"] as const;
type Metric = (typeof METRICS)[number];

/** The row's repair, or null when nothing changes and nothing needs a person. */
export function repairRow(row: StoredRow, fileLevel: (itemId: number) => number | null | undefined): Repair | null {
  let filled = 0, missing = 0;
  const items = row.equipment.map((i) => {
    if (i.level != null) return i;
    const level = fileLevel(i.item_id);
    if (level == null || !(level > 0)) { missing++; return i; }
    filled++;
    return { ...i, level };
  });
  const after = storedGearNumbers(items, row), review = doubts(row, items), proof = provenGear(items), emptied: Repair["emptied"] = {};
  for (const m of METRICS) {
    const old = row[m];
    if (old === null || after[m] !== null) continue;
    // Emptied only on proof. Where no ranked item is worn there is none: the number stays, and doubts lists it.
    if (provenWrong(old, proof, m)) emptied[m] = { old, least: proof.lowest[m]! };
    else after[m] = old;
  }
  const changes = filled > 0 || after.item_level !== row.item_level || after.gear_score !== row.gear_score;
  if (!changes && review.length === 0) return null;
  return {
    region: row.region, slug: row.slug, fetched_at: row.fetched_at, level: row.level, levels: items.map((i) => i.level ?? null), filled, missing, changes, emptied,
    review, suggested: review.length ? storedGearNumbers(items) : null,
    before: { item_level: row.item_level, gear_score: row.gear_score },
    after,
  };
}

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const num = (n: number | null) => {
  if (n === null) return "null";
  if (!Number.isFinite(n)) throw new Error(`not a number: ${n}`);
  return String(n);
};
const int = (n: number) => {
  if (!Number.isSafeInteger(n)) throw new Error(`not an integer: ${n}`);
  return String(n);
};

/** The stored item's levels, in order, as the SQL compares them; an item with none is null. */
const LEVELS = "(select jsonb_agg(x.e->'level' order by x.o) from jsonb_array_elements(c.equipment) with ordinality as x(e, o))";

/**
 * One transaction, for the rows that change only: fill the null levels, then set each number that the gear proves wrong,
 * the item level and the Gear Score in a table and an update of their own. A row that only gets levels is in neither, so
 * it can put no number back. A number is set only while the row is the read this file is made from (fetched_at), the
 * stored number is still the one that read had, and the levels are those the new number was worked out from. So of two
 * files made from the same read, the one applied last changes no number the other has set or emptied. It refuses to clear
 * a number unless the row carries the proof that the worn items cannot give it (`emptied`).
 */
export function repairSql(all: readonly Repair[], levels: ReadonlyMap<number, number>, header: string): string {
  const repairs = all.filter((r) => r.changes);
  for (const r of repairs) for (const m of METRICS) {
    const old = r.before[m], proof = r.emptied[m];
    if (old !== null && r.after[m] === null && !(proof && proof.old === old && old < proof.least)) throw new Error(`would clear a stored ${m}`);
  }
  const ids = [...levels.keys()].sort((a, b) => a - b);
  const chunk = <T,>(xs: readonly T[], size = 1000) => Array.from({ length: Math.ceil(xs.length / size) }, (_, k) => xs.slice(k * size, (k + 1) * size));
  const key = (r: Repair) => `${lit(r.region)},${lit(r.slug)},${lit(r.fetched_at)}`;
  const filled = repairs.filter((r) => r.filled > 0);
  const expect = (n: number) => `-- Expect UPDATE ${n} or fewer: a row that is no longer as it was read is skipped.`;
  return [
    ...header.split("\n").map((l) => `-- ${l}`),
    "begin;",
    "create temp table repair_levels(item_id integer primary key, level integer not null) on commit drop;",
    ...chunk(ids).map((part) => `insert into repair_levels values ${part.map((id) => `(${int(id)},${int(levels.get(id)!)})`).join(",")};`),
    "create temp table repair_rows(region text, slug text, fetched_at timestamptz not null, primary key(region, slug)) on commit drop;",
    ...chunk(filled).map((part) => `insert into repair_rows values ${part.map((r) => `(${key(r)})`).join(",")};`),
    "update public.armory_characters c set",
    "  equipment = (select coalesce(jsonb_agg(case when x.e->>'level' is null and l.level is not null then jsonb_set(x.e, '{level}', to_jsonb(l.level)) else x.e end order by x.o), '[]'::jsonb)",
    "               from jsonb_array_elements(c.equipment) with ordinality as x(e, o) left join repair_levels l on l.item_id = (x.e->>'item_id')::integer)",
    "from repair_rows r",
    "where c.region = r.region and c.slug = r.slug and c.fetched_at = r.fetched_at;",
    expect(filled.length),
    ...METRICS.flatMap((m) => {
      const changed = repairs.filter((r) => r.after[m] !== r.before[m]);
      return [
        `create temp table repair_${m}(region text, slug text, fetched_at timestamptz not null, old numeric, new numeric, levels jsonb not null, primary key(region, slug)) on commit drop;`,
        ...chunk(changed).map((part) => `insert into repair_${m} values ${part.map((r) => `(${key(r)},${num(r.before[m])},${num(r.after[m])},'[${r.levels.map(num).join(",")}]')`).join(",")};`),
        `update public.armory_characters c set ${m} = r.new from repair_${m} r`,
        `where c.region = r.region and c.slug = r.slug and c.fetched_at = r.fetched_at and c.${m} is not distinct from r.old`,
        `  and ${LEVELS} = r.levels;`,
        expect(changed.length),
      ];
    }),
    "commit;",
    "",
  ].join("\n");
}

/** A read-only query through the Management API (POST /v1/projects/{ref}/database/query, read_only). */
async function query<T>(sql: string, token: string, ref: string): Promise<T[]> {
  const res = await fetch(`https://api.supabase.com/v1/projects/${encodeURIComponent(ref)}/database/query`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ query: sql, read_only: true }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`query failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T[];
}

/** Every row with an equipped item of null level, in pages ordered by region and slug. */
async function readRows(token: string, ref: string, limit: number): Promise<StoredRow[]> {
  const rows: StoredRow[] = [];
  let after: [string, string] = ["", ""];
  while (rows.length < limit) {
    const page = await query<StoredRow>(
      `select region, slug, fetched_at::text as fetched_at, level, item_level::float8 as item_level, gear_score::float8 as gear_score,
              equipped_item_level::float8 as equipped_item_level, average_item_level::float8 as average_item_level, equipment
       from public.armory_characters
       where exists (select 1 from jsonb_array_elements(equipment) e where e->>'level' is null)
         and (region, slug) > (${lit(after[0])}, ${lit(after[1])})
       order by region, slug limit ${Math.min(1000, limit - rows.length)}`,
      token, ref,
    );
    rows.push(...page);
    if (page.length < 1000) break;
    after = [page.at(-1)!.region, page.at(-1)!.slug];
  }
  return rows;
}

async function main(argv: string[]) {
  const arg = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const sqlOut = arg("--sql"), reportOut = arg("--report");
  const limit = Number(arg("--limit") ?? Infinity);
  const token = process.env.SUPABASE_ACCESS_TOKEN?.trim(), ref = process.env.SUPABASE_PROJECT_REF?.trim();
  if (!token || !ref) throw new Error("set SUPABASE_ACCESS_TOKEN (database_read is enough) and SUPABASE_PROJECT_REF");
  const { loadItemLevels, loadSiteAssets, privateStoreFromEnv } = await import("../src/lib/game-assets");
  const assets = await loadSiteAssets();
  const store = privateStoreFromEnv();
  if (!assets || !store) throw new Error("set NEXT_PUBLIC_GAME_ASSETS_URL and the GAME_DATA_* read key: the item levels come from the game files");

  const rows = await readRows(token, ref, limit);
  const ids = [...new Set(rows.flatMap((r) => r.equipment.filter((i) => i.level == null).map((i) => i.item_id)))];
  const read = await loadItemLevels(assets, ids, store);
  const levels = new Map([...read].filter(([, l]) => l.level > 0).map(([id, l]) => [id, l.level]));
  const found = rows.flatMap((r) => repairRow(r, (id) => levels.get(id)) ?? []);
  const repairs = found.filter((r) => r.changes), review = found.filter((r) => r.review.length > 0);

  const counts = {
    build: assets.version,
    rows_with_null_levels: rows.length,
    rows_repaired: repairs.length,
    rows_fully_filled: repairs.filter((r) => r.missing === 0).length,
    rows_still_missing_some: repairs.filter((r) => r.missing > 0).length,
    rows_unchanged: rows.length - repairs.length,
    needs_a_person: review.length,
    needs_a_person_by_reason: Object.fromEntries([...new Set(review.flatMap((r) => r.review))].sort().map((why) => [why, review.filter((r) => r.review.includes(why)).length])),
    level_60_repaired: repairs.filter((r) => r.level >= 60).length,
    item_level_from_null: repairs.filter((r) => r.before.item_level === null && r.after.item_level !== null).length,
    item_level_emptied: repairs.filter((r) => r.emptied.item_level).length,
    gear_score_emptied: repairs.filter((r) => r.emptied.gear_score).length,
    item_level_changed: repairs.filter((r) => r.before.item_level !== null && r.after.item_level !== null && r.before.item_level !== r.after.item_level).length,
    gear_score_changed: repairs.filter((r) => r.before.gear_score !== null && r.after.gear_score !== null && r.before.gear_score !== r.after.gear_score).length,
    item_ids_without_level: ids.length,
    item_ids_known_in_files: levels.size,
    items_filled: repairs.reduce((a, r) => a + r.filled, 0),
    items_left_null: rows.reduce((a, r) => a + r.equipment.filter((i) => i.level == null).length, 0) - repairs.reduce((a, r) => a + r.filled, 0),
  };
  console.log(JSON.stringify(counts, null, 1));
  for (const r of repairs.slice(0, 5)) console.log(`${r.region}/${r.slug}: item level ${r.before.item_level} -> ${r.after.item_level}, Gear Score ${r.before.gear_score} -> ${r.after.gear_score}, ${r.filled} filled, ${r.missing} left`);
  if (reportOut) {
    const old = new Map(rows.map((r) => [`${r.region}/${r.slug}`, r]));
    writeFileSync(reportOut, found.map((r) => JSON.stringify({ ...r, equipment_before: old.get(`${r.region}/${r.slug}`)!.equipment })).join("\n") + "\n");
    console.log(`wrote ${reportOut}: old and new values and the rows that need a person, private`);
  }
  if (sqlOut) {
    const header = `Armory item-level repair, made ${new Date().toISOString()} from game files build ${assets.version}.\n${repairs.length} rows, ${levels.size} item levels. Review, then run as the postgres role. See web/scripts/repair-armory-item-levels.ts.`;
    writeFileSync(sqlOut, repairSql(repairs, levels, header));
    console.log(`wrote ${sqlOut}`);
  } else {
    console.log("Dry run: nothing written. Add --sql <file> to write the SQL for review.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
