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
  expect(sql).toContain(`insert into repair_rows values ('eu','o''neil-x','2026-11-27 17:22:16.6442+00',8,${r.after.gear_score});`);
  expect(sql).toContain("where c.region = r.region and c.slug = r.slug and c.fetched_at = r.fetched_at;");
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
  expect(repairSql([one], new Map([[105, 61]]), "x")).toContain("'2026-11-27 17:22:16.6442+00',7,7);");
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

test("a good number kept from before the levels went missing is not changed when the files know nothing", () => {
  expect(repairRow({ ...partial, item_level: 61, gear_score: 61, equipment: partial.equipment.map((i) => ({ ...i, level: null })) }, () => null)).toBeNull();
});

test("a right number the known gear can give is not overwritten, only the levels are filled", () => {
  // Twelve slots of 50 in the files, five replacements of 100 they lack: the stored 64 is right.
  const good = row({ item_level: 64, gear_score: 65, equipped_item_level: 66, equipment: KIT.map((slot, i) => ({ slot, item_id: 100 + i, level: null, inventory_type: slot })) });
  expect(repairRow(good, (id) => (id < 112 ? 50 : null))).toMatchObject({ filled: 12, missing: 5, review: [], after: { item_level: 64, gear_score: 65 } });
});

test("numbers kept from before the levels went missing: the files decide, and where they cannot, a person does", () => {
  const bare = (over: Partial<StoredRow>, worn = KIT) => row({ ...over, equipment: worn.map((slot, i) => ({ slot, item_id: 100 + i, level: null, inventory_type: slot })) });
  // A head of 63 in a full kit was stored as 3 and read again with no level at all.
  const wrong = bare({ item_level: 3, gear_score: 5 });
  expect(repairRow(wrong, () => 61)).toMatchObject({ review: [], after: { item_level: 61, gear_score: 61 } });
  expect(repairRow(wrong, () => null)).toMatchObject({ changes: false, review: ["item_level: Blizzard's item level is missing or over twice as high"], after: { item_level: 3, gear_score: 5 } });
  // Six worn items of 6 are truly 2, whatever an older Blizzard number says: the files' levels give the same 2.
  const light = bare({ item_level: 2, gear_score: 2, equipped_item_level: 22 }, KIT.slice(0, 6));
  expect(repairRow(light, () => 6)).toMatchObject({ review: [], before: { item_level: 2 }, after: { item_level: 2 } });
});
