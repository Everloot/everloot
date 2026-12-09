import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { buildClientCrates, ClientCrates, writeClientCrates } from "../src/client-crates.js";
import { writeClientSnapshot, type ClientBuildMeta, type ExtractedTable } from "../src/client-snapshot.js";

const meta: ClientBuildMeta = {
  product: "test", buildConfig: "abcd1234abcd1234", buildId: 71309,
  version: "1.0.0.71309", extractedAt: "2026-12-08T00:00:00.000Z", library: "test", definitions: "abc1234",
};
const table = (name: string, rows: [number, Record<string, unknown>][]): ExtractedTable =>
  ({ table: name, fileDataID: 1, cKey: "c".repeat(32), encryptedBlocks: 0, rows: new Map(rows) });

function snapshotWith(tables: ExtractedTable[]): string {
  const path = join(mkdtempSync(join(tmpdir(), "kb-crates-")), "client.sqlite");
  writeClientSnapshot(path, meta, tables);
  return path;
}

// The shape build 1.60.1.71309 uses: the crate's use spell lists one "- $M<n> <material>" line per bundle, and
// effect n-1 of that spell (a dummy effect) holds the quantity.
const fill = (spell: number, lines: string[]) => [spell, { ID: spell, Description_lang: `$@spelldesc1308117|cnIQ1:\r\n${lines.join("\r\n")}|r` }] as [number, Record<string, unknown>];
const dummy = (id: number, spell: number, index: number, quantity: number) =>
  [id, { ID: id, SpellID: spell, EffectIndex: index, Effect: 3, DifficultyID: 0, EffectBasePointsF: quantity }] as [number, Record<string, unknown>];
const build = snapshotWith([
  table("ItemSparse", [
    [100, { ID: 100, Display_lang: "Waylaid Crate: Synthetic Herbs" }],
    [101, { ID: 101, Display_lang: "Waylaid Crate: Synthetic Ore" }],
    [102, { ID: 102, Display_lang: "Waylaid Crate" }],
    [103, { ID: 103, Display_lang: "Waylaid Crate: Synthetic Lumber" }],
    [104, { ID: 104, Display_lang: "Synthetic Writ" }],
    [1, { ID: 1, Display_lang: "Synthetic Root" }],
    [2, { ID: 2, Display_lang: "Synthetic Leaf" }],
    [3, { ID: 3, Display_lang: "Synthetic Ore" }],
    [4, { ID: 4, Display_lang: "Synthetic Ore" }],
  ]),
  table("ItemXItemEffect", [[1, { ID: 1, ItemID: 100, ItemEffectID: 11 }], [2, { ID: 2, ItemID: 101, ItemEffectID: 12 }], [3, { ID: 3, ItemID: 102, ItemEffectID: 13 }], [4, { ID: 4, ItemID: 103, ItemEffectID: 14 }], [5, { ID: 5, ItemID: 104, ItemEffectID: 11 }]]),
  table("ItemEffect", [[11, { ID: 11, SpellID: 500, TriggerType: 0 }], [12, { ID: 12, SpellID: 501, TriggerType: 0 }], [13, { ID: 13, SpellID: 502, TriggerType: 0 }], [14, { ID: 14, SpellID: 503, TriggerType: 0 }]]),
  table("Spell", [
    fill(500, ["- $M3 Synthetic Root", "- $M4 Synthetic Leaf"]),
    fill(501, ["- $M3 Synthetic Root", "- $M4 Synthetic Ore"]),
    [502, { ID: 502, Description_lang: "Read the label to identify the shipment." }],
    fill(503, ["- $M3 Synthetic Plank"]),
  ]),
  table("SpellEffect", [
    dummy(1, 500, 2, 20), dummy(2, 500, 3, 10),
    dummy(3, 501, 2, 10), dummy(4, 501, 3, 20),
    dummy(5, 503, 2, 5),
  ]),
]);

test("buildClientCrates: each Waylaid Crate's bundles as [item id, quantity] in the spell text's order", () => {
  const out = buildClientCrates(build);
  expect(out.schema).toBe("everloot.client-crates/1");
  expect(out.build).toMatchObject({ product: "test", version: "1.0.0.71309" });
  expect(out.crates).toEqual({ 100: { spell: 500, bundles: [[1, 20], [2, 10]] } });
});

test("a crate is left out, with the reason, when a material names no item or several, or there is no list", () => {
  expect(buildClientCrates(build).skipped).toEqual({
    101: "a material name matches 2 items",
    102: "no material list",
    103: "a material name matches no item",
  });
});

test("the file carries ids and numbers only: no item names", () => {
  const text = JSON.stringify(buildClientCrates(build));
  for (const word of ["Synthetic", "Waylaid", '"name"']) expect(text).not.toContain(word);
});

test("writeClientCrates writes one crate per line; the file parses back", () => {
  const path = join(mkdtempSync(join(tmpdir(), "kb-crates-out-")), "client-crates.json");
  const written = writeClientCrates(build, path);
  const text = readFileSync(path, "utf8");
  expect(text).toContain('\n  "100": {"spell":500,"bundles":[[1,20],[2,10]]}\n');
  expect(ClientCrates.parse(JSON.parse(text))).toEqual(written);
});
