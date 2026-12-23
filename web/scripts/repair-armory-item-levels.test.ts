import { createRequire } from "node:module";
import { expect, test } from "vitest";
import { repairRow, repairSql, type StoredRow } from "./repair-armory-item-levels";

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
  const sql = repairSql([r], files, "made for a test\nsecond line");
  expect(sql.startsWith("-- made for a test\n-- second line\nbegin;\n")).toBe(true);
  expect(sql).toContain("insert into repair_levels values (16846,66),(17069,69);");
  expect(sql).toContain("insert into repair_rows values ('eu','o''neil-x','2026-11-27 17:22:16.6442+00');");
  expect(sql).toContain("insert into repair_item_level values ('eu','o''neil-x','2026-11-27 17:22:16.6442+00',null,8,'[66,69,null]');");
  expect(sql).toContain(`insert into repair_gear_score values ('eu','o''neil-x','2026-11-27 17:22:16.6442+00',null,${r.after.gear_score},'[66,69,null]');`);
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

test("a too low stored total is repaired where the files know enough; else it stays and is listed for a person (#2184)", () => {
  expect(repairRow(partial, () => 61)).toMatchObject({ changes: true, review: [], suggested: null, filled: 15, missing: 0, before: { item_level: 7, gear_score: 7 }, after: { item_level: 60, gear_score: expect.any(Number) } });
  // The files know none of its items: not in the SQL at all.
  const none = repairRow(partial, () => null)!;
  expect(none).toMatchObject({ changes: false, filled: 0, missing: 15, after: { item_level: 7, gear_score: 7 }, suggested: { item_level: null, gear_score: null } });
  expect(none.review).toContain("item_level: equals a total that counts unknown items as 0");
  expect(repairSql([none], new Map(), "x")).not.toContain("insert into repair_rows");
  // One of its items: the level is filled, the number stays and is still listed.
  const one = repairRow(partial, (id) => (id === 105 ? 61 : null))!;
  expect(one).toMatchObject({ changes: true, filled: 1, after: { item_level: 7, gear_score: 7 } });
  expect(one.review.length).toBeGreaterThan(0);
  // A levels-only row: its numbers are not in the SQL, changed or not.
  const sql = repairSql([one], new Map([[105, 61]]), "x");
  expect(sql).toContain("insert into repair_rows");
  expect(sql).not.toMatch(/insert into repair_(item_level|gear_score)/);
});

test("the item level and the Gear Score are repaired apart", () => {
  // Head 58 and a neck the files lack: 3 fits, but even a neck of level 1 needs a Gear Score of 5.
  const r = repairRow(row({ item_level: 3, gear_score: 4, equipment: [{ slot: "HEAD", item_id: 1, level: 58, inventory_type: "HEAD" }, { slot: "NECK", item_id: 2, level: null, inventory_type: "NECK" }] }), () => null)!;
  expect(r).toMatchObject({ changes: true, after: { item_level: 3, gear_score: 5 } });
});

test("a right low number is never cleared: a head of 40 and six level-1 pieces are truly 2 and 3", () => {
  const light = row({ item_level: 2, gear_score: 3, equipment: KIT.slice(0, 7).map((slot, i) => ({ slot, item_id: 100 + i, level: i ? null : 40, inventory_type: slot })) });
  const r = repairRow(light, () => null)!;
  expect(r).toMatchObject({ changes: false, after: { item_level: 2, gear_score: 3 } });
  expect(r.review.length).toBeGreaterThan(0);
  expect(repairSql([r], new Map(), "x")).not.toMatch(/null,null|insert into repair_rows/);
  expect(repairRow(light, () => 1)).toMatchObject({ changes: true, review: [], after: { item_level: 2, gear_score: 3 } });
});

test("the SQL refuses to clear a stored number", () => {
  const r = repairRow(partial, () => 61)!;
  expect(() => repairSql([{ ...r, after: { item_level: null, gear_score: 5 } }], new Map(), "x")).toThrow("would clear a stored item_level");
  expect(() => repairSql([{ ...r, after: { item_level: 5, gear_score: null } }], new Map(), "x")).toThrow("would clear a stored gear_score");
});

test("a number beside no ranked item is listed, not cleared, and does not stop the file", () => {
  const r = repairRow(row({ item_level: 60, gear_score: 60, equipment: [{ slot: "SHIRT", item_id: 1, level: null, inventory_type: "BODY" }] }), () => null)!;
  expect(r).toMatchObject({ changes: false, after: { item_level: 60, gear_score: 60 }, review: ["item_level: no ranked item is worn", "gear_score: no ranked item is worn"] });
  expect(repairSql([r], new Map(), "x")).not.toContain("insert into");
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
  return { db, all, one: async () => (await all())[0] };
}
/** The file made from this read of the row, with the game files knowing these levels. */
const file = (r: StoredRow, known: Record<number, number>) => {
  const levels = new Map(Object.entries(known).map(([id, l]) => [Number(id), l]));
  return repairSql([repairRow(r, (id) => levels.get(id)) ?? []].flat(), levels, "test");
};
const worn = (levels: (number | null)[], over: Partial<StoredRow>) => row({ equipment: levels.map((level, i) => ({ slot: KIT[i], item_id: 100 + i, level, inventory_type: KIT[i] })), ...over });
const know = (from: number, to: number, level: number) => Object.fromEntries(Array.from({ length: to - from }, (_, i) => [100 + from + i, level]));

test("a levels-only file applied after a fuller one keeps the fuller one's numbers", async () => {
  // Head and six more of 60 stored as 7: the first build knows one more level, the next one all of them.
  const old = worn([60, 60, ...Array(15).fill(null)], { item_level: 7, gear_score: 7 });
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

test("in order, a levels-only file fills levels and leaves the numbers for the next file", async () => {
  const old = worn([60, 60, ...Array(15).fill(null)], { item_level: 7, gear_score: 7 });
  const { db, one } = await stored(old);
  try {
    await db.exec(file(old, know(2, 3, 60)));
    expect(await one()).toMatchObject({ il: 7, gs: 7, levels: [60, 60, 60, ...Array(14).fill(null)] });
    await db.exec(file(old, know(2, 17, 60)));
    expect(await one()).toEqual({ slug: old.slug, il: 60, gs: 60, levels: Array(17).fill(60) });
  } finally { await db.close(); }
}, 60_000);

test("two number files from one read: whichever comes second never replaces the first one's numbers", async () => {
  // Twelve known give 60 by their average; all seventeen, with five of 2, give the exact 42 and its Gear Score.
  const old = worn([60, 60, ...Array(15).fill(null)], { item_level: 7, gear_score: 7 });
  const twelve = file(old, know(2, 12, 60)), all = file(old, { ...know(2, 12, 60), ...know(12, 17, 2) });
  const exact = repairRow(old, (id) => (id < 112 ? 60 : 2))!.after;
  for (const [first, second, il, gs] of [[all, twelve, exact.item_level, exact.gear_score], [twelve, all, 60, 60]] as const) {
    const { db, one } = await stored(old);
    try {
      await db.exec(first);
      expect(await one()).toMatchObject({ il, gs });
      await db.exec(second);
      // Second in order: its levels go in, its numbers do not; a file made from the row as it is now settles them.
      const now = await one();
      expect(now).toEqual({ slug: old.slug, il, gs, levels: [...Array(12).fill(60), ...Array(5).fill(2)] });
      await db.exec(file(worn(now.levels, { item_level: now.il, gear_score: now.gs }), {}));
      expect(await one()).toMatchObject({ il: exact.item_level, gs: exact.gear_score });
    } finally { await db.close(); }
  }
}, 60_000);

test("a number is set only beside the levels it was worked out from, each number on its own", async () => {
  const old = worn([60, 60, ...Array(15).fill(null)], { item_level: null, gear_score: 7 });
  const sql = file(old, know(2, 17, 60));
  const cases: [Partial<StoredRow>, object][] = [
    // As read: none stored becomes one, and the 7 is replaced.
    [{}, { il: 60, gs: 60 }],
    // One number was set since; the other still applies.
    [{ item_level: 42 }, { il: 42, gs: 60 }],
    [{ gear_score: null }, { il: 60, gs: null }],
    // Another build filled another level first: that level stays, and so do the numbers.
    [{ equipment: old.equipment.map((i, k) => (k === 5 ? { ...i, level: 55 } : i)) }, { il: null, gs: 7, levels: [60, 60, 60, 60, 60, 55, ...Array(11).fill(60)] }],
    // Read again by the crawler since: nothing at all changes.
    [{ fetched_at: "2026-11-28 17:22:16.6442+00" }, { il: null, gs: 7, levels: old.equipment.map((i) => i.level) }],
  ];
  for (const [since, want] of cases) {
    const { db, one } = await stored({ ...old, ...since });
    try { await db.exec(sql); expect(await one()).toMatchObject(want); } finally { await db.close(); }
  }
}, 60_000);

test("a file with full, levels-only and listed rows changes each as reported", async () => {
  const full = worn([60, 60, ...Array(15).fill(null)], { slug: "a", item_level: 7, gear_score: 7 });
  const some = worn([null, 40, ...Array(15).fill(null)], { slug: "b", item_level: 30, gear_score: 31 });
  some.equipment = some.equipment.map((i, k) => (k ? { ...i, item_id: 900 + k } : i));
  const none = { ...some, slug: "c", equipment: some.equipment.map((i) => ({ ...i, item_id: i.item_id + 5000 })) };
  const levels = new Map(Object.entries({ 100: 60, ...know(2, 17, 60) }).map(([id, l]) => [Number(id), l]));
  const { db, all } = await stored(full, some, none);
  try {
    await db.exec(repairSql([full, some, none].flatMap((r) => repairRow(r, (id) => levels.get(id)) ?? []), levels, "test"));
    expect(await all()).toEqual([
      { slug: "a", il: 60, gs: 60, levels: Array(17).fill(60) },
      { slug: "b", il: 30, gs: 31, levels: [60, 40, ...Array(15).fill(null)] },
      { slug: "c", il: 30, gs: 31, levels: none.equipment.map((i) => i.level) },
    ]);
  } finally { await db.close(); }
}, 60_000);
