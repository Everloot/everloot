import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { options, repairRow, repairSql, rowsSql, runFiles, undoSql, type Repair, type StoredRow } from "./repair-armory-item-levels";

const row = (over: Partial<StoredRow> = {}): StoredRow => ({
  region: "eu", slug: "earl-loralrin", fetched_at: "2026-11-27 17:22:16.6442+00", level: 60, item_level: null, gear_score: null,
  equipment: [
    { slot: "HEAD", item_id: 16846, name: "Giantstalker's Helmet", level: null, quality: "EPIC", inventory_type: "HEAD" },
    { slot: "MAIN_HAND", item_id: 17069, name: "Striker's Mark", level: null, quality: "RARE", inventory_type: "RANGEDRIGHT" },
    { slot: "CHEST", item_id: 99999, name: "Not In The Files", level: null, quality: "RARE", inventory_type: "CHEST" },
  ],
  ...over,
});
const files = new Map([[16846, 66], [17069, 69]]);
const RUN = { id: "20261223T000000Z-abc123", header: "test" };

test("a row's null levels take the game files' levels and its numbers are recomputed; an item the files lack stays null", () => {
  const r = repairRow(row(), (id) => files.get(id))!;
  expect(r).toMatchObject({ region: "eu", slug: "earl-loralrin", filled: 2, missing: 1, before: { item_level: null, gear_score: null } });
  // Two of three worn items known, the rest empty: 16 known slots, floor((66 + 69) / 16) = 8.
  expect(r.after.item_level).toBe(8);
  expect(r.after.gear_score).not.toBeNull();
  // A stored level is never changed: with HEAD stored at 70 only MAIN_HAND is filled.
  const kept = repairRow(row({ equipment: row().equipment.map((i) => (i.slot === "HEAD" ? { ...i, level: 70 } : i)) }), (id) => files.get(id))!;
  expect(kept).toMatchObject({ filled: 1, after: { item_level: Math.floor((70 + 69) / 16) } });
  // Nothing the files know: no repair.
  expect(repairRow(row(), () => null)).toBeNull();
  expect(repairRow(row(), () => 0)).toBeNull();
});

test("the SQL fills levels and sets the numbers in one transaction, only for rows not read again since", () => {
  const r = repairRow(row({ slug: "o'neil-x" }), (id) => files.get(id))!;
  const sql = repairSql([r], { ...RUN, header: "made for a test\nsecond line" });
  expect(sql.startsWith("-- made for a test\n-- second line\n-- Repair of run 20261223T000000Z-abc123: 1 characters in 1 batches.\n")).toBe(true);
  expect(sql).toContain("insert into repair_rows values ('eu','o''neil-x','2026-11-27 17:22:16.6442+00','[{\"slot\":\"HEAD\",\"item_id\":16846,\"name\":\"Giantstalker''s Helmet\",");
  expect(sql).toContain(`}]','[66,69,null]',null,8,null,${r.after.gear_score});`);
  // Only the three columns: never the read times, details or the queue.
  const update = sql.slice(sql.indexOf("update public.armory_characters"));
  expect(update).not.toMatch(/fetched_at\s*=\s*now|checked_at|details|armory_queue/);
  expect(sql.trimEnd().endsWith("commit;")).toBe(true);
});

const KIT = ["HEAD", "NECK", "SHOULDER", "BACK", "CHEST", "WRIST", "HANDS", "WAIST", "LEGS", "FEET", "FINGER_1", "FINGER_2", "TRINKET_1", "TRINKET_2", "MAIN_HAND", "OFF_HAND", "RANGED"];
const partial = row({
  item_level: 7, gear_score: 7, equipped_item_level: 62,
  equipment: KIT.map((slot, i) => ({ slot, item_id: 100 + i, level: i < 2 ? 60 : null, inventory_type: slot })),
});

test("a too low stored total is repaired where the files know enough; else it is emptied on proof, or listed for a person (#2184)", () => {
  expect(repairRow(partial, () => 61)).toMatchObject({ changes: true, review: [], suggested: null, filled: 15, missing: 0, before: { item_level: 7, gear_score: 7 }, after: { item_level: 60, gear_score: expect.any(Number) } });
  // The files know none of its items: 7 is the least item level two of 60 can give, so it stays and is listed. The least
  // Gear Score is above 7, so that one is emptied, with its old value in the report.
  const none = repairRow(partial, () => null)!;
  expect(none).toMatchObject({ changes: true, filled: 0, missing: 15, before: { item_level: 7, gear_score: 7 }, after: { item_level: 7, gear_score: null }, suggested: { item_level: null, gear_score: null } });
  expect(none.emptied).toEqual({ gear_score: { old: 7, least: expect.any(Number) } });
  expect(none.emptied.gear_score!.least).toBeGreaterThan(7);
  expect(none.review).toContain("item_level: equals a total that counts unknown items as 0");
  expect(none.review.every((w) => w.startsWith("item_level: "))).toBe(true);
  const only = repairSql([none], RUN);
  expect(only).toMatch(/insert into repair_rows values \('eu','earl-loralrin',.*,'\[60,60(,null){15}\]',7,7,7,null\);/);
  // A number that fits: with one more level known, the level is filled, the number stays and is still listed.
  const one = repairRow({ ...partial, item_level: 30, gear_score: 31 }, (id) => (id === 105 ? 61 : null))!;
  expect(one).toMatchObject({ changes: true, filled: 1, emptied: {}, after: { item_level: 30, gear_score: 31 } });
  expect(one.review.length).toBeGreaterThan(0);
  // A levels-only row: each number goes from the stored one to the same one.
  const sql = repairSql([one], RUN);
  expect(sql).toMatch(/,'\[60,60,null,null,null,61(,null){11}\]',30,30,31,31\);/);
});

test("the item level and the Gear Score are repaired apart", () => {
  // Head 58 and a neck the files lack: 3 fits, but even a neck of level 1 needs a Gear Score of 5.
  const r = repairRow(row({ item_level: 3, gear_score: 4, equipment: [{ slot: "HEAD", item_id: 1, level: 58, inventory_type: "HEAD" }, { slot: "NECK", item_id: 2, level: null, inventory_type: "NECK" }] }), () => null)!;
  expect(r).toMatchObject({ changes: true, after: { item_level: 3, gear_score: 5 } });
});

test("a right low number is never emptied: a head of 40 and six level-1 pieces are truly 2 and 3", () => {
  const light = row({ item_level: 2, gear_score: 3, equipment: KIT.slice(0, 7).map((slot, i) => ({ slot, item_id: 100 + i, level: i ? null : 40, inventory_type: slot })) });
  const r = repairRow(light, () => null)!;
  expect(r).toMatchObject({ changes: false, emptied: {}, after: { item_level: 2, gear_score: 3 } });
  expect(r.review.length).toBeGreaterThan(0);
  expect(repairSql([r], RUN)).not.toMatch(/insert into|begin/);
  expect(repairRow(light, () => 1)).toMatchObject({ changes: true, review: [], after: { item_level: 2, gear_score: 3 } });
});

test("the SQL refuses to clear a stored number without the proof that the worn items cannot give it", () => {
  const r = repairRow(partial, () => 61)!;
  expect(() => repairSql([{ ...r, after: { item_level: null, gear_score: 5 } }], RUN)).toThrow("would clear a stored item_level");
  expect(() => repairSql([{ ...r, after: { item_level: 5, gear_score: null } }], RUN)).toThrow("would clear a stored gear_score");
  // A proof for the other number, for another stored value, or one that proves nothing is none.
  const clear = { ...r, after: { item_level: null, gear_score: 5 } };
  for (const emptied of [{ gear_score: { old: 7, least: 11 } }, { item_level: { old: 6, least: 11 } }, { item_level: { old: 7, least: 7 } }]) {
    expect(() => repairSql([{ ...clear, emptied }], RUN)).toThrow("would clear a stored item_level");
  }
  expect(repairSql([{ ...clear, emptied: { item_level: { old: 7, least: 11 } } }], RUN)).toContain("insert into repair_rows");
});

test("a number beside no ranked item is listed, not emptied, and does not stop the file", () => {
  const r = repairRow(row({ item_level: 60, gear_score: 60, equipment: [{ slot: "SHIRT", item_id: 1, level: null, inventory_type: "BODY" }] }), () => null)!;
  expect(r).toMatchObject({ changes: false, emptied: {}, after: { item_level: 60, gear_score: 60 }, review: ["item_level: no ranked item is worn", "gear_score: no ranked item is worn"] });
  expect(repairSql([r], RUN)).not.toContain("insert into");
});

const UNCHECKED = "some item levels are unknown, so it could not be checked";
test("a good number kept from before the levels went missing is not changed when the files know nothing, only listed", () => {
  expect(repairRow({ ...partial, item_level: 61, gear_score: 61, equipment: partial.equipment.map((i) => ({ ...i, level: null })) }, () => null)).toMatchObject({ changes: false, after: { item_level: 61, gear_score: 61 }, review: [`item_level: ${UNCHECKED}`, `gear_score: ${UNCHECKED}`] });
});

test("a right number the known gear can give is not overwritten, only the levels are filled", () => {
  // Twelve slots of 50 in the files, five replacements of 100 they lack: the stored 64 is right.
  const good = row({ item_level: 64, gear_score: 65, equipped_item_level: 66, equipment: KIT.map((slot, i) => ({ slot, item_id: 100 + i, level: null, inventory_type: slot })) });
  expect(repairRow(good, (id) => (id < 112 ? 50 : null))).toMatchObject({ filled: 12, missing: 5, review: [`item_level: ${UNCHECKED}`, `gear_score: ${UNCHECKED}`], after: { item_level: 64, gear_score: 65 } });
});

test("numbers kept from before the levels went missing: the files decide, and where they cannot, a person does", () => {
  const bare = (over: Partial<StoredRow>, worn = KIT) => row({ ...over, equipment: worn.map((slot, i) => ({ slot, item_id: 100 + i, level: null, inventory_type: slot })) });
  // A head of 63 in a full kit was stored as 3 and read again with no level at all.
  const wrong = bare({ item_level: 3, gear_score: 5 });
  expect(repairRow(wrong, () => 61)).toMatchObject({ review: [], after: { item_level: 61, gear_score: 61 } });
  expect(repairRow(wrong, () => null)).toMatchObject({ changes: false, review: ["item_level: Blizzard's item level is missing or over twice as high", `gear_score: ${UNCHECKED}`], after: { item_level: 3, gear_score: 5 } });
  // Six worn items of 6 are truly 2, whatever an older Blizzard number says: the files' levels give the same 2.
  const light = bare({ item_level: 2, gear_score: 2, equipped_item_level: 22 }, KIT.slice(0, 6));
  expect(repairRow(light, () => 6)).toMatchObject({ review: [], before: { item_level: 2 }, after: { item_level: 2 } });
});

// The SQL itself, on a disposable database (PGlite is a dependency of kb, which the checks install first).
const { PGlite } = createRequire(new URL("../../kb/package.json", import.meta.url))("@electric-sql/pglite");
async function stored(...rows: StoredRow[]) {
  const db = new PGlite();
  await db.exec("create table public.armory_characters(region text, slug text, fetched_at timestamptz not null, item_level numeric(6,2), gear_score numeric(6,2), equipment jsonb not null, primary key(region, slug));");
  for (const r of rows) await db.query("insert into public.armory_characters values ($1,$2,$3,$4,$5,$6::jsonb)", [r.region, r.slug, r.fetched_at, r.item_level, r.gear_score, JSON.stringify(r.equipment)]);
  const all = async () => (await db.query("select slug, item_level::float8 as il, gear_score::float8 as gs, equipment from public.armory_characters order by slug")).rows.map((r: { slug: string; il: number | null; gs: number | null; equipment: { level: number | null }[] }) => ({ slug: r.slug, il: r.il, gs: r.gs, levels: r.equipment.map((i) => i.level ?? null) }));
  /** The first row as the script would read it now. */
  const now = async (): Promise<StoredRow> => (await db.query("select region, slug, fetched_at::text as fetched_at, 60 as level, item_level::float8 as item_level, gear_score::float8 as gear_score, equipment from public.armory_characters order by slug limit 1")).rows[0];
  return { db, all, one: async () => (await all())[0], now };
}
/** The file made from this read of the row, with the game files knowing these levels. */
const found = (r: StoredRow, known: Record<number, number>) => {
  const levels = new Map(Object.entries(known).map(([id, l]) => [Number(id), l]));
  return [repairRow(r, (id) => levels.get(id)) ?? []].flat();
};
const file = (r: StoredRow, known: Record<number, number>, run = RUN) => repairSql(found(r, known), run);
const worn = (levels: (number | null)[], over: Partial<StoredRow>) => row({ equipment: levels.map((level, i) => ({ slot: KIT[i], item_id: 100 + i, level, inventory_type: KIT[i] })), ...over });
const know = (from: number, to: number, level: number) => Object.fromEntries(Array.from({ length: to - from }, (_, i) => [100 + from + i, level]));

test.each([["levels-only", 30], ["emptying", 7]])("an older %s file applied after a fuller one changes nothing", async (_, n) => {
  // Two known items of 60: the first build knows one more level, the next one all of them. Three of 60 can give 30, not 7.
  const old = worn([60, 60, ...Array(15).fill(null)], { item_level: n, gear_score: n });
  const early = file(old, know(2, 3, 60)), full = file(old, know(2, 17, 60));
  const { db, one } = await stored(old);
  try {
    await db.exec(full);
    const right = { slug: old.slug, il: 60, gs: 60, levels: Array(17).fill(60) };
    expect(await one()).toEqual(right);
    await db.exec(early);
    expect(await one()).toEqual(right);
    await db.exec(full);
    expect(await one()).toEqual(right);
  } finally { await db.close(); }
}, 60_000);

test("a levels-only file leaves the numbers, and the next file has to be made from the row as it is then", async () => {
  const old = worn([60, 60, ...Array(15).fill(null)], { item_level: 30, gear_score: 30 });
  const { db, one, now } = await stored(old);
  try {
    await db.exec(file(old, know(2, 3, 60)));
    const some = { il: 30, gs: 30, levels: [60, 60, 60, ...Array(14).fill(null)] };
    expect(await one()).toMatchObject(some);
    await db.exec(file(old, know(2, 17, 60))); // Made from the row before it.
    expect(await one()).toMatchObject(some);
    await db.exec(file(await now(), know(2, 17, 60)));
    expect(await one()).toEqual({ slug: old.slug, il: 60, gs: 60, levels: Array(17).fill(60) });
  } finally { await db.close(); }
}, 60_000);

test("an emptied number stays empty until a file made from the row as it is now, or a later read, gives a good one", async () => {
  const old = worn([60, 60, ...Array(15).fill(null)], { item_level: 7, gear_score: 7 });
  const { db, one, now } = await stored(old);
  try {
    await db.exec(file(old, know(2, 3, 60)));
    expect(await one()).toMatchObject({ il: null, gs: null, levels: [60, 60, 60, ...Array(14).fill(null)] });
    await db.exec(file(await now(), know(3, 17, 60)));
    expect(await one()).toEqual({ slug: old.slug, il: 60, gs: 60, levels: Array(17).fill(60) });
  } finally { await db.close(); }
}, 60_000);

test("three known items of 60 beside a stored 7: emptied, not ranked, and not in the guild average (#2184)", async () => {
  const sql = (name: string) => readFileSync(new URL(`../../supabase/migrations/${name}.sql`, import.meta.url), "utf8");
  // The site's own rank, board and guild directory functions, over the columns they read.
  const cut = (text: string, from: string) => { const at = text.indexOf(from); expect(at).toBeGreaterThan(-1); return text.slice(at, text.indexOf("$$;", at) + 3); };
  const ranks = sql("20261126110000_armory_honest_ranks");
  const wrong = worn([60, 60, 60, ...Array(14).fill(null)], { slug: "wrong", item_level: 7, gear_score: 7 });
  const right = worn(Array(17).fill(50), { slug: "right", item_level: 50, gear_score: 50 });
  const { db } = await stored(wrong, right);
  try {
    await db.exec(`alter table public.armory_characters add name text default 'x', add surname text, add level smallint default 60, add class text, add race text, add faction text,
        add ruleset_id smallint default 1, add ruleset text, add guild_name text, add guild_slug text default 'g', add last_login timestamptz, add honorable_kills integer default 5,
        add quests_completed integer, add creatures_killed integer, add fish_caught integer, add flight_paths integer, add dungeons_entered integer, add total_deaths integer;
      create table public.armory_hides(region text, slug text);
      create table public.guild_suppressions(guild_key text, realm_key text);
      create table public.armory_guilds(region text, slug text, name text, faction text, ruleset_id smallint, ruleset text, member_count integer, fetched_at timestamptz);
      insert into public.armory_guilds values ('eu','g','Guild','Horde',1,'Normal',2,now());`);
    await db.exec(cut(ranks, "create function public.armory_rank("));
    await db.exec(cut(ranks, "create or replace function public.armory_guild_directory("));
    await db.exec(cut(sql("20261121100000_armory_play_history"), "create or replace function public.armory_board("));
    const seen = async () => ({
      ranks: (await db.query("select metric, rank, \"of\" from public.armory_rank('eu','wrong')")).rows,
      board: (await db.query("select slug, value::float8 as value from public.armory_board('item_level','eu',1::smallint,10)")).rows,
      score: (await db.query("select slug from public.armory_board('gear_score','eu',1::smallint,10)")).rows,
      guild: (await db.query("select members_read, average_item_level::float8 as average from public.armory_guild_directory(null,'eu',null,'item_level',10,0,null)")).rows,
    });
    const kills = { metric: "honorable_kills", rank: 1, of: 2 };
    expect(await seen()).toEqual({
      ranks: [{ metric: "item_level", rank: 2, of: 2 }, { metric: "gear_score", rank: 2, of: 2 }, kills],
      board: [{ slug: "right", value: 50 }, { slug: "wrong", value: 7 }], score: [{ slug: "right" }, { slug: "wrong" }], guild: [{ members_read: 2, average: 28.5 }],
    });
    const r = repairRow(wrong, () => null)!;
    expect(r).toMatchObject({ changes: true, filled: 0, review: [], emptied: { item_level: { old: 7, least: 11 }, gear_score: { old: 7 } }, after: { item_level: null, gear_score: null } });
    await db.exec(repairSql([r], RUN));
    expect(await seen()).toEqual({ ranks: [kills], board: [{ slug: "right", value: 50 }], score: [{ slug: "right" }], guild: [{ members_read: 2, average: 50 }] });
  } finally { await db.close(); }
}, 60_000);

test("two files from one read: only the first one applied changes the row", async () => {
  // Twelve known give 60 by their average; all seventeen, with five of 2, give the exact 42 and its Gear Score.
  const old = worn([60, 60, ...Array(15).fill(null)], { item_level: 7, gear_score: 7 });
  const twelve = file(old, know(2, 12, 60)), all = file(old, { ...know(2, 12, 60), ...know(12, 17, 2) });
  const exact = repairRow(old, (id) => (id < 112 ? 60 : 2))!.after;
  for (const [first, second, il, gs, last] of [[all, twelve, exact.item_level, exact.gear_score, 2], [twelve, all, 60, 60, null]] as const) {
    const { db, one, now } = await stored(old);
    try {
      await db.exec(first);
      const left = { slug: old.slug, il, gs, levels: [...Array(12).fill(60), ...Array(5).fill(last)] };
      expect(await one()).toEqual(left);
      await db.exec(second);
      expect(await one()).toEqual(left);
      // A file made from the row as it is now settles it.
      await db.exec(file(await now(), know(12, 17, 2)));
      expect(await one()).toMatchObject({ il: exact.item_level, gs: exact.gear_score });
    } finally { await db.close(); }
  }
}, 60_000);

test("a row is repaired whole or not at all, and the undo of a skipped one changes nothing", async () => {
  const old = worn([60, 60, ...Array(15).fill(null)], { item_level: 7, gear_score: 7 });
  const repairs = found(old, know(2, 17, 60));
  const { db } = await stored(old);
  try {
    // Changed between the read and the repair, with the same read time in all but the last.
    const since: Partial<StoredRow>[] = [
      { item_level: 42 }, { gear_score: null },
      { equipment: old.equipment.map((i, k) => (k === 5 ? { ...i, level: 55 } : i)) },
      { equipment: old.equipment.map((i, k) => (k === 5 ? { ...i, name: "Other" } : i)) },
      { fetched_at: "2026-11-28 17:22:16.6442+00" },
    ];
    for (const change of since) {
      const r = { ...old, ...change };
      await db.query("update public.armory_characters set fetched_at = $1, item_level = $2, gear_score = $3, equipment = $4::jsonb", [r.fetched_at, r.item_level, r.gear_score, JSON.stringify(r.equipment)]);
      const before = await whole(db);
      await db.exec(repairSql(repairs, RUN));
      expect(await whole(db)).toEqual(before);
      await db.exec(undoSql(repairs, RUN));
      expect(await whole(db)).toEqual(before);
    }
  } finally { await db.close(); }
}, 60_000);

test("an undo takes back its own run only: not another run's from the same read, and a stacked one comes off last first", async () => {
  const old = worn([60, 60, ...Array(15).fill(null)], { item_level: 7, gear_score: 7 });
  const A = { ...RUN, id: "20261223T000000Z-aaaaaa" }, B = { ...RUN, id: "20261223T010000Z-bbbbbb" };
  const same = found(old, know(2, 17, 60));
  const { db, now } = await stored(old);
  try {
    const before = await whole(db);
    // Two runs from one read that would give the very same row. Only B is applied; then A, which skips it.
    await db.exec(repairSql(same, B));
    const byB = await whole(db);
    for (const sql of [undoSql(same, A), repairSql(same, A), undoSql(same, A)]) { await db.exec(sql); expect(await whole(db)).toEqual(byB); }
    await db.exec(undoSql(same, B));
    expect(await whole(db)).toEqual(before);
    // B on top of what A left.
    const first = found(old, know(2, 3, 60));
    await db.exec(repairSql(first, A));
    const byA = await whole(db), second = found(await now(), know(3, 17, 60));
    await db.exec(repairSql(second, B));
    const both = await whole(db);
    expect(both).not.toEqual(byA);
    await db.exec(undoSql(first, A));
    expect(await whole(db)).toEqual(both);
    await db.exec(undoSql(second, B));
    expect(await whole(db)).toEqual(byA);
    await db.exec(undoSql(first, A));
    expect(await whole(db)).toEqual(before);
  } finally { await db.close(); }
}, 60_000);

test("a file with full, levels-only and listed rows changes each as reported", async () => {
  const full = worn([60, 60, ...Array(15).fill(null)], { slug: "a", item_level: 7, gear_score: 7 });
  const some = worn([null, 40, ...Array(15).fill(null)], { slug: "b", item_level: 30, gear_score: 31 });
  some.equipment = some.equipment.map((i, k) => (k ? { ...i, item_id: 900 + k } : i));
  const none = { ...some, slug: "c", equipment: some.equipment.map((i) => ({ ...i, item_id: i.item_id + 5000 })) };
  const levels = new Map(Object.entries({ 100: 60, ...know(2, 17, 60) }).map(([id, l]) => [Number(id), l]));
  const { db, all } = await stored(full, some, none);
  try {
    await db.exec(repairSql([full, some, none].flatMap((r) => repairRow(r, (id) => levels.get(id)) ?? []), RUN));
    expect(await all()).toEqual([
      { slug: "a", il: 60, gs: 60, levels: Array(17).fill(60) },
      { slug: "b", il: 30, gs: 31, levels: [60, 40, ...Array(15).fill(null)] },
      { slug: "c", il: 30, gs: 31, levels: none.equipment.map((i) => i.level) },
    ]);
  } finally { await db.close(); }
}, 60_000);

const known = (id: number) => (id < 117 ? 60 : null);
const repaired = (...rows: StoredRow[]) => rows.flatMap((r) => repairRow(r, known) ?? []);
const gap = (slug: string, over: Partial<StoredRow> = {}) => worn([60, 60, ...Array(15).fill(null)], { slug, item_level: 7, gear_score: 7, ...over });
const whole = async (db: { query: (sql: string) => Promise<{ rows: unknown[] }> }) => (await db.query("select region, slug, fetched_at::text, item_level::text, gear_score::text, equipment from public.armory_characters order by slug")).rows;

test("repair then undo puts every row back exactly as it was, in batches and twice over", async () => {
  // Every kind of change, with a name that needs quoting, an item without a level field, and decimals.
  const rows = [
    gap("a"), gap("b", { item_level: null, gear_score: null }), gap("c", { item_level: 30.25, gear_score: 31.5 }),
    { ...gap("d"), equipment: gap("d").equipment.map((i, k) => ({ ...i, item_id: 900 + k })) }, // emptied: the files know none
    { ...gap("e", { item_level: 30, gear_score: 30 }), equipment: gap("e").equipment.map((i, k) => { const { level, ...rest } = i; return { ...rest, name: "O'Neil's \\ \"Blade\"", ...(k === 3 ? { item_id: 950 } : level === null ? {} : { level }) } as StoredRow["equipment"][number]; }) },
  ];
  const found = repaired(...rows);
  expect(found.map((r) => r.slug)).toEqual(["a", "b", "c", "d", "e"]);
  const run = { ...RUN, batch: 2 }, { db, all } = await stored(...rows);
  try {
    const before = await whole(db);
    await db.exec(undoSql(found, run)); // Nothing repaired yet: nothing to undo.
    expect(await whole(db)).toEqual(before);
    await db.exec(repairSql(found, run));
    const after = (await all()).map(({ slug, il, gs }: { slug: string; il: number | null; gs: number | null }) => ({ slug, il, gs }));
    expect(after).toEqual(found.map((r) => ({ slug: r.slug, il: r.after.item_level, gs: r.after.gear_score })));
    expect(after[3]).toMatchObject({ gs: null });
    await db.exec(repairSql(found, run));
    await db.exec(undoSql(found, run));
    expect(await whole(db)).toEqual(before);
    await db.exec(undoSql(found, run));
    expect(await whole(db)).toEqual(before);
  } finally { await db.close(); }
}, 60_000);

test("a level the repair fills is marked as from the game files, one already stored is not, the row names the run, and the undo takes both away", async () => {
  const old = gap("a"), found = repaired(old), { db } = await stored(old);
  const items = async () => (await whole(db) as { equipment: StoredRow["equipment"] }[])[0].equipment;
  try {
    await db.exec(repairSql(found, RUN));
    expect(await items()).toEqual(old.equipment.map((i) => (i.level === null ? { ...i, level: 60, level_source: "files" } : i)).map((i, k) => (k ? i : { ...i, repair_run: RUN.id })));
    await db.exec(undoSql(found, RUN));
    expect(await items()).toEqual(old.equipment);
  } finally { await db.close(); }
}, 60_000);

test("the undo skips a row refreshed or changed since, or never repaired, and a removed one stays removed", async () => {
  const rows = ["changed-gear", "changed-number", "refreshed", "removed", "skipped", "undone"].map((slug) => gap(slug));
  const found = repaired(...rows), { db } = await stored(...rows);
  const change = (slug: string, set: string) => db.exec(`update public.armory_characters set ${set} where slug = '${slug}'`);
  try {
    await change("skipped", "item_level = 42"); // Set by something else between the read and the repair.
    await db.exec(repairSql(found, RUN));
    await change("refreshed", "fetched_at = fetched_at + interval '1 hour'"); // Read again, with the same gear.
    await change("changed-gear", "equipment = jsonb_set(equipment, '{0,name}', '\"Other\"')");
    await change("changed-number", "gear_score = 61");
    await db.exec("delete from public.armory_characters where slug = 'removed'");
    const before = await whole(db) as { slug: string }[];
    await db.exec(undoSql(found, RUN));
    const after = await whole(db) as { slug: string }[];
    expect(after.map((r) => r.slug)).toEqual(["changed-gear", "changed-number", "refreshed", "skipped", "undone"]);
    expect(after.slice(0, 4)).toEqual(before.slice(0, 4));
    expect(after[4]).toMatchObject({ item_level: "7.00", gear_score: "7.00", equipment: rows[5].equipment });
  } finally { await db.close(); }
}, 60_000);

test("each batch is a transaction with its own timeouts and one update; one that fails leaves the others in place", async () => {
  const rows = ["a", "b", "c", "d", "e"].map((slug) => gap(slug)), found = repaired(...rows);
  for (const sql of [repairSql(found, { ...RUN, batch: 2 }), undoSql(found, { ...RUN, batch: 2 })]) {
    const count = (what: RegExp) => sql.match(what)?.length ?? 0;
    expect([count(/^begin;$/gm), count(/^commit;$/gm), count(/^set local lock_timeout = '5s';$/gm), count(/^set local statement_timeout = '60s';$/gm), count(/^update /gm)]).toEqual([3, 3, 3, 3, 3]);
    expect(sql.match(/Expect UPDATE \d+/g)).toEqual(["Expect UPDATE 2", "Expect UPDATE 2", "Expect UPDATE 1"]);
    expect(sql).not.toMatch(/insert into public|delete|truncate/i);
  }
  expect(repairSql(found, RUN).match(/^begin;$/gm)).toHaveLength(1);
  for (const batch of [0, -1, 1.5, NaN]) expect(() => repairSql(found, { ...RUN, batch })).toThrow("not a batch size");

  const { db, all } = await stored(...rows);
  try {
    // Something in the way of the second batch only.
    await db.exec("create function stop() returns trigger language plpgsql as $$ begin if new.slug = 'd' then raise exception 'in the way'; end if; return new; end $$; create trigger stop before update on public.armory_characters for each row execute function stop();");
    const sql = repairSql(found, { ...RUN, batch: 2 });
    await expect(db.exec(sql)).rejects.toThrow("in the way");
    await db.exec("rollback");
    const levels = async () => (await all()).map((r: { il: number }) => r.il);
    expect(await levels()).toEqual([60, 60, 7, 7, 7]);
    await db.exec("drop trigger stop on public.armory_characters");
    await db.exec(sql);
    expect(await levels()).toEqual([60, 60, 60, 60, 60]);
    expect((await db.query("show lock_timeout")).rows).toEqual([{ lock_timeout: "0" }]);
  } finally { await db.close(); }
}, 60_000);

test("the report, the repair and the undo carry the run's ID, also when there is nothing to change", async () => {
  const files = runFiles(repaired(gap("a")), RUN);
  for (const text of Object.values(files)) expect(text).toContain(RUN.id);
  const [about, line] = files.report.trimEnd().split("\n").map((l) => JSON.parse(l) as Repair & { run: string; rows: number });
  expect(about).toMatchObject({ run: RUN.id, rows: 1 });
  expect(line).toMatchObject({ run: RUN.id, slug: "a", before: { item_level: 7 }, after: { item_level: 60 }, equipment_before: gap("a").equipment });
  const empty = runFiles([], { ...RUN, batch: 10 });
  for (const text of Object.values(empty)) expect(text).toContain(RUN.id);
  for (const sql of [empty.sql, empty.undo]) expect(sql).toMatch(/^(--.*\n)+$/);
});

test("the level option reads characters of that level only, in the same pages", async () => {
  const { db } = await stored(gap("a"), gap("b"), gap("c"), worn(Array(17).fill(60), { slug: "full" }));
  try {
    await db.exec("alter table public.armory_characters add level smallint default 60, add equipped_item_level numeric, add average_item_level numeric; update public.armory_characters set level = 59 where slug = 'b'");
    const read = async (...args: Parameters<typeof rowsSql>) => (await db.query(rowsSql(...args))).rows.map((r: StoredRow) => r.slug);
    expect(await read(["", ""], 10)).toEqual(["a", "b", "c"]);
    expect(await read(["", ""], 10, 60)).toEqual(["a", "c"]);
    expect(await read(["eu", "a"], 1, 60)).toEqual(["c"]);
    expect(await read(["", ""], 10, 12)).toEqual([]);
    expect(() => rowsSql(["", ""], 10, NaN)).toThrow("not an integer");
  } finally { await db.close(); }
}, 60_000);

test("a wrong option stops the run before anything is read, and no file is written over an older one", () => {
  const at = (name: string) => join(tmpdir(), `everloot-no-such-file-${name}`), here = fileURLToPath(import.meta.url);
  expect(options([])).toEqual({ level: undefined, limit: undefined, batch: undefined, report: undefined, sql: undefined, undo: undefined });
  expect(options(["--level", "60", "--limit", "5", "--batch", "250", "--sql", at("r.sql")])).toMatchObject({ level: 60, limit: 5, batch: 250, sql: at("r.sql"), undo: at("r.sql.undo.sql") });
  expect(options(["--sql", at("r.sql"), "--undo", at("u.sql")]).undo).toBe(at("u.sql"));
  for (const bad of [["--level", "0"], ["--level", "sixty"], ["--batch", "2.5"], ["--batch", ""], ["--limit=-1"], ["--levels", "60"], ["--level"], ["--sql", ""], ["--sql", "--level"]]) expect(() => options(bad), bad.join(" ")).toThrow();
  expect(() => options(["--undo", at("u.sql")])).toThrow("goes with --sql");
  expect(() => options(["--sql", at("r.sql"), "--undo", at("r.sql")])).toThrow("files of their own");
  for (const kind of [["--sql", here], ["--report", here], ["--sql", at("r.sql"), "--undo", here]]) expect(() => options(kind)).toThrow("exists: give a new name");
});
