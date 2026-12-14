import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import * as svParse from "../../web/src/lib/sv-parse";
import { summarizeCharacters } from "../src/main/characters";
import { summarizeFiles, summarizeSavedVariables } from "../src/main/inspect";
import { characterRealms, ownRealms } from "../src/main/market";
import { charactersFromFiles, saveFacts } from "../src/main/save-facts";
import { BROKEN, CHARACTERS, DB, NO_INSTALL, UPLOAD_TEXTS, save } from "./save-fixtures";

// Counts the parses; the parser itself is the real one.
vi.mock("../../web/src/lib/sv-parse", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../web/src/lib/sv-parse")>();
  return { ...real, parseEverlootTable: vi.fn(real.parseEverlootTable), parseEverlootLua: vi.fn(real.parseEverlootLua) };
});

const dirs: string[] = [];
const dir = () => { const d = mkdtempSync(join(tmpdir(), "everloot-facts-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });


test("one parse per write serves the realms, the scan ages and the pending asks", () => {
  const parse = vi.mocked(svParse.parseEverlootTable);
  parse.mockClear();
  const sv = join(dir(), "Everloot.lua");
  writeFileSync(sv, save("Nightslayer"));
  expect(ownRealms([sv])).toEqual(["Nightslayer"]);
  expect(ownRealms([sv])).toEqual(["Nightslayer"]);
  expect(saveFacts(sv).scans).toEqual([{ realm: "Nightslayer", at: "2026-10-18T00:00:00Z" }]);
  expect(saveFacts(sv).asks.map((a) => a.id)).toEqual(["ask:1"]);
  expect(parse).toHaveBeenCalledTimes(1);
  // The next logout writes the file again: it is read once more.
  writeFileSync(sv, save("Doomhowl"));
  expect(ownRealms([sv])).toEqual(["Doomhowl"]);
  expect(saveFacts(sv).scans.map((s) => s.realm)).toEqual(["Doomhowl"]);
  expect(parse).toHaveBeenCalledTimes(2);
});

test("a broken file still fails the realm read each time it is asked; a missing one is skipped", () => {
  const d = dir();
  const sv = join(d, "Everloot.lua");
  writeFileSync(sv, `EverlootDB = { ["version"] = `);
  expect(() => ownRealms([sv])).toThrow(svParse.LuaParseError);
  expect(() => ownRealms([sv])).toThrow(svParse.LuaParseError);
  expect(() => saveFacts(sv)).toThrow(svParse.LuaParseError);
  expect(ownRealms([join(d, "missing.lua")])).toEqual([]);
});


test("the Overview, the Market page and the Characters page take the characters from the same parse, richest first", () => {
  const table = vi.mocked(svParse.parseEverlootTable), lua = vi.mocked(svParse.parseEverlootLua);
  const sv = join(dir(), "Everloot.lua");
  const text = CHARACTERS;
  writeFileSync(sv, text);
  table.mockClear(); lua.mockClear();
  // The order the Characters page lists them in.
  const listed = summarizeCharacters(text).characters.map((c) => c.realm);
  expect(listed).toEqual(["Nightslayer", "Doomhowl", "Skull Rock"]);
  table.mockClear(); lua.mockClear();
  for (let i = 0; i < 3; i++) {
    expect(characterRealms([sv])).toEqual(listed);
    expect(ownRealms([sv])).toEqual(["Nightslayer"]);
    // The Characters page and the chat's my_characters read the same parse.
    expect(charactersFromFiles([sv]).characters.map((c) => c.character)).toEqual(["Jaina", "Arthas", "Thrall"]);
  }
  expect(table).toHaveBeenCalledTimes(1);
  expect(lua).not.toHaveBeenCalled();
});

test("a file the Characters page skips shows no character and suggests no realm, and a broken one fails neither", () => {
  const d = dir();
  const noInstall = join(d, "a.lua"), broken = join(d, "b.lua");
  writeFileSync(noInstall, NO_INSTALL);
  writeFileSync(broken, BROKEN);
  expect(characterRealms([noInstall, broken, join(d, "missing.lua")])).toEqual([]);
  expect(charactersFromFiles([noInstall, broken, join(d, "missing.lua")])).toEqual({ characters: [], progress: [] });
});


test("the Upload page reads the shared parse and shows what the upload's own parser shows, refusals included", () => {
  const d = dir();
  const sent = join(d, "sent.json");
  writeFileSync(sent, JSON.stringify({ "inst-1": ["a", "b"] }));
  const texts = UPLOAD_TEXTS;
  const confirmedFor = (id: string) => (id === "inst-1" ? 2 : 0);
  for (const [name, text] of Object.entries(texts)) {
    const file = join(d, `${name}.lua`);
    writeFileSync(file, text);
    const { file: _f, writtenAt: _w, bytes: _b, ...shown } = summarizeFiles([file], sent)[0];
    expect(shown, name).toEqual(summarizeSavedVariables(text, confirmedFor));
  }
  expect(summarizeFiles([join(d, "whole.lua")], sent)[0]).toMatchObject({ ok: true, records: 3, confirmed: 2, pendingAsks: 1, scanRealms: ["Nightslayer", "Doomhowl"] });
});

test("after a logout the Upload page costs no parse of its own: the jobs' parse serves it", () => {
  const table = vi.mocked(svParse.parseEverlootTable), lua = vi.mocked(svParse.parseEverlootLua);
  const d = dir();
  const sv = join(d, "Everloot.lua"), sent = join(d, "sent.json");
  writeFileSync(sv, DB);
  table.mockClear(); lua.mockClear();
  // The state push after the write reads the file first.
  expect(ownRealms([sv])).toEqual(["Nightslayer", "Doomhowl"]);
  for (let i = 0; i < 3; i++) expect(summarizeFiles([sv], sent)[0]).toMatchObject({ ok: true, records: 3 });
  expect(table).toHaveBeenCalledTimes(1);
  expect(lua).not.toHaveBeenCalled();
});

test("reports reuse their index until a file changes", () => {
  const file = join(dir(), "Everloot.lua");
  writeFileSync(file, DB);
  const first = saveFacts(file).reports;
  expect(saveFacts(file).reports).toBe(first);
  writeFileSync(file, DB + "\n-- another write\n");
  expect(saveFacts(file).reports).not.toBe(first);
});

test("the watched save supplies character details, progress, and the inventory sender's projection from one parse", () => {
  const file = join(dir(), "Everloot.lua");
  const at = Date.parse("2026-12-07T15:00:00Z") / 1000;
  writeFileSync(file, `EverlootDB = { version = "0.3.40", installId = "inst-test", inventoryCapture = true,
    roster = {
      ["0a1b2c3d"] = { name = "Jaina", realm = "Forever Pioneer", class = "MAGE", level = 16, xp = 0, xpMax = 3200, lastSeen = ${at},
        stats = { strength = 12, crit = 2.5, unknown = 7 }, statsSeen = ${at}, professions = {{ name = "Tailoring", rank = 24, maxRank = 75 }},
        zone = "private-location", macros = "private-macro" },
      ["1a2b3c4d"] = { name = "Jaina", realm = "Forever Pioneer", class = "MAGE", level = 23 },
    },
    inventory = { ["0a1b2c3d"] = {
      bags = { complete = true, observedAt = ${at}, serverClock = true, items = { [2589] = 4 } },
      bank = { complete = true, observedAt = ${at}, serverClock = true, items = {} },
      mail = { complete = true, observedAt = ${at}, items = { [9999] = 1 } },
    } },
    records = {
      character_link = {{ name = "Jaina", realm = "Forever Pioneer", completionKey = "0a1b2c3d" }},
      title_owned = {{ characterKey = "0a1b2c3d", class = "MAGE", level = 16, titleIds = { 1, 2 } }},
      lockout_owned = {{ characterKey = "0a1b2c3d", class = "MAGE", level = 16, instance = "Molten Core", bossesKilledCount = 1, bossesTotal = 10, resetAt = "2099-01-01T12:00:00Z" }},
    }
  }`);
  const parse = vi.mocked(svParse.parseEverlootTable);
  parse.mockClear();
  const [selected, unrecorded] = charactersFromFiles([file]).characters;
  expect(selected.details).toMatchObject({
    level: 16, xp: 0, xpMax: 3200, stats: { strength: 12, crit: 2.5 },
    professions: [{ name: "Tailoring", rank: 24, maxRank: 75 }],
    inventory: [
      { location: "bags", capturedAt: "2026-12-07T15:00:00.000Z", distinctItems: 1, totalItems: 4 },
      { location: "bank", capturedAt: "2026-12-07T15:00:00.000Z", distinctItems: 0, totalItems: 0 },
    ],
  });
  expect(selected.progression).toMatchObject({ titles: 2, lockouts: [{ instance: "Molten Core", killed: 1 }] });
  expect(unrecorded.details).toMatchObject({ level: 23, xp: null, stats: {}, inventory: [] });
  expect(unrecorded.progression).toBeUndefined();
  expect(selected.details).not.toHaveProperty("zone");
  expect(selected.details).not.toHaveProperty("macros");
  expect(selected.details?.stats).not.toHaveProperty("unknown");
  expect(saveFacts(file).inventorySync).toMatchObject([{ name: "Jaina", characterKey: "0a1b2c3d", locations: [{ location: "bags" }, { location: "bank" }] }]);
  expect(parse).toHaveBeenCalledTimes(1);
});

test("copied saves with the same roster key keep separate selectable character rows", () => {
  const d = dir(), first = join(d, "first.lua"), second = join(d, "second.lua");
  const saveWith = (level: number) => `EverlootDB = { version = "0.3.40", installId = "inst-test", records = {},
    roster = { ["0a1b2c3d"] = { name = "Jaina", realm = "Forever Pioneer", level = ${level} } } }`;
  writeFileSync(first, saveWith(12));
  writeFileSync(second, saveWith(14));
  const rows = charactersFromFiles([first, second]).characters;
  expect(rows.map((row) => row.details?.level)).toEqual([12, 14]);
  expect(new Set(rows.map((row) => row.id)).size).toBe(2);
  expect(charactersFromFiles([second, first]).characters.map((row) => row.id)).toEqual(rows.map((row) => row.id).reverse());
});

test("the selected character gets only validated slot condition from its own roster capture", () => {
  const file = join(dir(), "Everloot.lua");
  const slots = Array.from({ length: 20 }, (_, slot) => {
    const data = slot === 1 ? ', itemId = 2265, current = 0, maximum = 20, link = "test-only-item-link"'
      : slot === 2 ? ", itemId = 3277"
        : slot === 3 ? ", itemId = 1366, current = 20, maximum = 20" : "";
    return `{ slot = ${slot}${data} }`;
  }).reverse().join(", ");
  writeFileSync(file, `EverlootDB = { version = "0.3.40", installId = "inst-test", records = {}, roster = {
    ["0a1b2c3d"] = { name = "Jaina", realm = "Forever Pioneer", itemLevel = 24.5,
      equipmentCondition = { observedAt = 1787310000, slots = { ${slots} } } },
    ["1a2b3c4d"] = { name = "Jaina", realm = "Forever Pioneer", itemLevel = 12 },
  } }`);
  const rows = charactersFromFiles([file]).characters;
  const selected = rows.find((row) => row.id === "key:0a1b2c3d");
  const other = rows.find((row) => row.id === "key:1a2b3c4d");
  expect(selected?.details?.itemLevel).toBe(24.5);
  const capture = selected?.details?.equipmentCondition;
  expect(capture?.capturedAt).toBe(new Date(1787310000 * 1000).toISOString());
  expect(capture?.slots).toHaveLength(20);
  expect(capture?.slots.slice(0, 4)).toEqual([
    { slot: 0 }, { slot: 1, itemId: 2265, current: 0, maximum: 20 },
    { slot: 2, itemId: 3277 }, { slot: 3, itemId: 1366, current: 20, maximum: 20 },
  ]);
  expect(JSON.stringify(capture)).not.toContain("test-only-item-link");
  expect(other?.details?.itemLevel).toBe(12);
  expect(other?.details?.equipmentCondition).toBeUndefined();
  expect(saveFacts(file).upload).toMatchObject({ records: 0, kinds: [] });
  expect(saveFacts(file).inventorySync).toEqual([]);
});

test.each(["{ slot = 18 }", "{ slot = 19, itemId = 3277, current = 9 }"])(
  "a duplicate slot or an unmatched durability value cannot report a valid snapshot (%s)",
  (last) => {
    const slots = [...Array.from({ length: 19 }, (_, slot) => `{ slot = ${slot} }`), last].join(", ");
    const { characters } = summarizeCharacters(`EverlootDB = { version = "0.3.40", installId = "inst-test", records = {},
      roster = { ["0a1b2c3d"] = { name = "Jaina", realm = "Forever Pioneer", itemLevel = 24.5,
        equipmentCondition = { observedAt = 1787310000, slots = { ${slots} } } } } }`);
    expect(characters[0]?.details?.itemLevel).toBe(24.5);
    expect(characters[0]?.details?.equipmentCondition).toBeUndefined();
  },
);
