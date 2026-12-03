import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { adler32 } from "../src/bridge/lua";
import { fetchRealmPrices, housesFor, neutralRealmsIn, readRealms, refreshPrices, renderPricesAddon, PRICES_ADDON, type DropRow } from "../src/prices";
import { parseEverlootLua, parseEverlootTable } from "../../web/src/lib/sv-parse";
import { FIXTURE_DROPS, FIXTURE_REALMS, FIXTURE_SOURCES } from "../scripts/write-prices-fixture";

const FIXTURE = new URL("../../addon/tests/fixtures/EverlootPrices.lua", import.meta.url);

test("optional disenchant block sorts bands then chance and checksums integer rows", () => {
  const data = "1,10,8,10,1600,1,3;1,11,2,10,200,1,1;2,12,1,3,333,1,1";
  const file = renderPricesAddon([], undefined, undefined, {
    dataAsOf: null, fetchedAt: "2026-11-17T00:00:00Z",
    rows: [[2,12,1,3,333,1,1], [1,11,2,10,200,1,1], [1,10,8,10,1600,1,3]],
  }).lua;
  expect(file).toContain(`["disenchant"] = { ["data"] = "${data}", ["sum"] = ${adler32(data)}`);
  expect(renderPricesAddon([]).lua).not.toContain('"disenchant"');
});

test("upload parsing excludes the complete personal disenchant log and cost basis", () => {
  const file = 'EverlootDB = { version = "0.3.23", installId = "test-install", disenchantLog = { character = { { t = 123, item = 100, mats = { [200] = 3 }, cost = 42, source = "private-guid" } } }, records = { loot = { { sourceItemId = 100, lootType = "disenchant", items = { { itemId = 200, count = 3 } } } } } }';
  const uploaded = parseEverlootLua(file);
  expect(uploaded.records).toEqual([{ installId: "test-install", kind: "loot", sourceItemId: 100, lootType: "disenchant", items: [{ itemId: 200, count: 3 }] }]);
  expect(JSON.stringify(uploaded)).not.toMatch(/private-guid|disenchantLog|cost/);
});

test("price discovery and output keep region and ruleset endings in separate realm blocks", () => {
  const names = ["PVE", "PVP", "RP", "RPPVP", "Hardcore"].map((s) => `CAMWOW US1 Realm 4 ${s}`);
  names.push("CAMWOW EU1 Realm 4 PVP");
  const sv = `EverlootDB = { records = { auction_snapshot = { ${names.map((realm) => `{ realm = "${realm}" }`).join(",")} } } }`;
  expect(readRealms(sv)).toEqual(names);
  const { lua } = renderPricesAddon(names.map((realm, i) => ({ realm, house: "Alliance" as const, dataAsOf: null,
    items: [[2589, 100 + i, 100 + i, 100 + i, 40, "2026-11-10", 3]] })));
  for (const [i, name] of names.entries()) {
    expect(lua).toContain(`["${name.toLowerCase()}|alliance"]`);
    expect(lua).toContain(`2589,${100 + i},${100 + i},${100 + i},40,2026-11-10,3`);
  }
});

test("a price file never overwrites one house with another on the same realm", () => {
  const realms = (["Alliance", "Horde"] as const).map((house, i) => ({ realm: "CAMWOW US1 Realm 4 PVP", house,
    dataAsOf: null, items: [[2589, 100 + i, 100, 100, 40, "2026-11-10", 3] as import("../src/prices").PriceRow] }));
  const { lua } = renderPricesAddon(realms);
  const keys = [...lua.matchAll(/^  \["([^"]+)"\]/gm)].map((m) => m[1]);
  expect(new Set(keys).size).toBe(2);
  expect(keys).toEqual(["camwow us1 realm 4 pvp|alliance", "camwow us1 realm 4 pvp|horde"]);
  // No realm-only key: an addon from before houses finds nothing rather than another house's price.
  expect(lua).not.toContain('["camwow us1 realm 4 pvp"]');
});

test("each realm is fetched for both faction houses, and the neutral one only where the player's scans read it", () => {
  const db = parseEverlootTable(`EverlootDB = { records = { auction_snapshot = { { realm = "Forever", house = "Neutral", faction = "Horde" }, { realm = "Doomhowl", faction = "Alliance" } } } }`);
  const neutral = neutralRealmsIn(db);
  expect([...neutral]).toEqual(["forever"]);
  expect(housesFor("FOREVER", neutral)).toEqual(["Alliance", "Horde", "Neutral"]);
  expect(housesFor("Doomhowl", neutral)).toEqual(["Alliance", "Horde"]);
});

const SV = `EverlootDB = {
["installId"] = "abcd-1234-ef56-7890",
["lastScans"] = { ["Forever"] = { ["scanId"] = "abcd-1", ["at"] = 1 } },
["records"] = {
["auction_snapshot"] = { { ["realm"] = "Forever", ["items"] = {} } },
["gold_snapshot"] = { { ["realm"] = "Nightfall", ["character"] = "Thrall" } },
["loot"] = { { ["sourceNpcId"] = 5 } },
},
}`;

test("realms come from the player's own auction scans, once each; guild and gold realms are never sent", () => {
  expect(readRealms(SV)).toEqual(["Forever"]);
  expect(readRealms("EverlootDB = {}")).toEqual([]);
  const more = SV.replace('["loot"]', '["auction_scan"] = { { ["realm"] = "Doomhowl" } }, ["price_seen"] = { { ["realm"] = "forever" } }, ["guild_snapshot"] = { { ["realm"] = "Secret" } }, ["loot"]');
  expect(readRealms(more)).toEqual(["Forever", "Doomhowl"]);
});

test("the day-over-day block is separate from the seven-field price rows", async () => {
  const items = [
    [2589, 100, 90, 95, 40, "2026-11-10", 3, "2026-11-10T10:00:00.000Z", 0, 0.05],
    [765, null, 5, 5, 5, "2026-11-10", 3, null, 0, null],
    [1, 2, 3],
  ];
  const fields = [...body.fields, "updatedAt", "ageDays", "change1d"];
  const history = [[2589, [["2026-11-10", 100, 3]]], [9999, [["2026-11-10", 50, 2]]]];
  const prices = await fetchRealmPrices("https://e.example", "Forever", "Horde", vi.fn().mockResolvedValue(Response.json({ ...body, house: "Horde", items, fields, history })));
  expect(prices.items).toEqual([[2589, 100, 90, 95, 40, "2026-11-10", 3], [765, null, 5, 5, 5, "2026-11-10", 3]]);
  expect(renderPricesAddon([prices]).lua).toContain("2589,100,90,95,40,2026-11-10,3;765,,5,5,5,2026-11-10,3");
  expect(prices.dailyChanges).toEqual([[2589, 500]]);
  expect(renderPricesAddon([prices]).lua).toContain('["daily"] = "2589,500", ["dailySum"]');
  expect(renderPricesAddon([prices]).lua).toContain('["history"] = "2589,2026-11-10,100,3", ["historySum"]');
});

test("a long answer is cut to the site's row cap", async () => {
  const items = Array.from({ length: 2500 }, (_, i) => [i + 1, 5, 5, 5, 5, "2026-10-20", 3]);
  const prices = await fetchRealmPrices("https://e.example", "Forever", "Horde", vi.fn().mockResolvedValue(Response.json({ ...body, house: "Horde", items })));
  expect(prices.items).toHaveLength(2000);
});

const body = {
  ok: true, realm: "Forever", dataAsOf: "2026-10-20T06:30:00.000Z",
  fields: ["itemId", "market", "min", "historical", "quantity", "day", "reporters"],
  items: [[2589, 205, 200, 190, 40, "2026-10-20", 3], [765, null, 30, 33, 900, "2026-10-05", 4]],
};

test("a realm's prices are fetched per house and every tuple is checked", async () => {
  const send = vi.fn().mockResolvedValue(Response.json({ ...body, house: "Alliance", items: [...body.items, [1, "x"], [2, 1, 1, 1, 1, "bad day", 1]] }));
  const prices = await fetchRealmPrices("https://everloot.example", "Forever", "Alliance", send);
  expect(send.mock.calls[0][0]).toBe("https://everloot.example/api/market/prices?fields=full&history=30&realm=Forever&house=alliance");
  expect(prices).toEqual({ realm: "Forever", house: "Alliance", dataAsOf: "2026-10-20T06:30:00.000Z", items: body.items });
});

test("an answer for another house, or a realm-wide one without a house, is refused, never written as this house's", async () => {
  for (const answer of [{ ...body }, { ...body, house: "Horde" }]) {
    await expect(fetchRealmPrices("https://e.example", "Forever", "Alliance", vi.fn().mockResolvedValue(Response.json(answer))))
      .rejects.toThrow(/Forever \(Alliance\): unexpected answer/);
  }
});

test("a failed fetch is an error, never an empty price list", async () => {
  await expect(fetchRealmPrices("https://e.example", "Forever", "Horde", vi.fn().mockResolvedValue(Response.json({ ok: false }, { status: 503 }))))
    .rejects.toThrow(/503/);
});

test("the slot addon holds one checksummed string per realm and matches the golden file", () => {
  const { toc, lua } = renderPricesAddon(FIXTURE_REALMS, FIXTURE_DROPS, FIXTURE_SOURCES);
  expect(toc).toContain(`${PRICES_ADDON}.lua`);
  const data = "2589,205,200,190,40,2026-10-20,3;765,,30,33,900,2026-10-05,4";
  expect(lua).toContain(`["data"] = "${data}"`);
  expect(lua).toContain(`["sum"] = ${adler32(data)}`);
  // Keys are the lower-cased realm and house, so the addon finds them from GetRealmName():lower() and the house it reads.
  expect(lua).toContain('["forever|alliance"] = {');
  expect(lua).toContain('["forever|horde"] = {');
  // A hostile realm name stays a string literal.
  expect(lua).not.toMatch(/\n[^"\n]*os\.execute/);
  expect(lua).toBe(readFileSync(FIXTURE, "utf8").replace(/\r\n/g, "\n"));
});

test("drop rates sit beside the realms in one checksummed string, grouped by item and best rate first", () => {
  const { lua } = renderPricesAddon(FIXTURE_REALMS, { ...FIXTURE_DROPS, names: undefined });
  const data = "2589,n,116,42,340,5;2589,n,94,12,200,3;2589,n,474,5,120,4;2589,n,6,1,90,3;2770,o,1731,300,310,6;12345,n,61,1,80,3";
  expect(lua).toContain(`}, ["drops"] = { ["data"] = "${data}", ["sum"] = ${adler32(data)}, ["dataAsOf"] = "2026-10-20T06:00:00.000Z", ["fetchedAt"] = "2026-10-20T06:30:00.000Z" } }`);
  // Without drops the file ends as it did before drops existed.
  expect(renderPricesAddon(FIXTURE_REALMS).lua).toMatch(/\n\} \}\n$/);
  expect(renderPricesAddon(FIXTURE_REALMS).lua).not.toContain("drops");
});

test("the drops table names the sources the site knows, one line each, only for sources in the rows", () => {
  const { lua } = renderPricesAddon(FIXTURE_REALMS, FIXTURE_DROPS);
  // After fetchedAt, outside the checksummed data, so addons that predate it read the rates as before.
  expect(lua).toContain(`["fetchedAt"] = "2026-10-20T06:30:00.000Z", ["names"] = "n116=Defias Bandit\\nn6=Kobold Vermin\\nn94=Bad \\"|cffff0000Name|r\\" n6=Forged\\no1731=Copper Vein" } }`);
  expect(lua).not.toContain("Not In Any Row");
  const unnamed = renderPricesAddon(FIXTURE_REALMS, { ...FIXTURE_DROPS, names: undefined }).lua;
  expect(unnamed).not.toContain('["names"]');
});

test("known source names survive while unnamed rows stay unnamed, bounded and in key order", () => {
  const drops = {
    dataAsOf: null, fetchedAt: "2026-11-19T00:00:00.000Z",
    rows: [[8001, "o", 7002, 1, 5, 3], [8001, "o", 7001, 2, 5, 3]] as DropRow[],
    names: { o7003: "Unused fixture", o7001: "Fixture Chest\n" + "x".repeat(120) },
  };
  const lua = renderPricesAddon([], drops).lua;
  expect(lua).toContain('8001,o,7001,2,5,3;8001,o,7002,1,5,3');
  expect(lua).toContain('["names"] = "o7001=' + ("Fixture Chest " + "x".repeat(120)).slice(0, 100) + '"');
  expect(lua).not.toContain("o7002=");
  expect(lua).not.toContain("o7003=");
  expect(renderPricesAddon([], { ...drops, rows: [...drops.rows].reverse() }).lua).toBe(lua);
});

test("item sources follow the drops in their own checksummed block: one row per item, vendors once and ascending", () => {
  const { lua } = renderPricesAddon(FIXTURE_REALMS, FIXTURE_DROPS, FIXTURE_SOURCES);
  const data = "765,,2;2589,1234/5678,7";
  expect(lua).toContain(`, ["sources"] = { ["data"] = "${data}", ["sum"] = ${adler32(data)}, ["dataAsOf"] = "2026-10-20T06:00:00.000Z", ["fetchedAt"] = "2026-10-20T06:30:00.000Z", ["names"] = "n1234=Fixture Supplier" } }`);
  expect(lua).not.toContain("Not In Any Row");
  // The drops block is byte for byte what it was without sources, so an older addon reads it as before.
  const without = renderPricesAddon(FIXTURE_REALMS, FIXTURE_DROPS).lua;
  expect(lua.startsWith(without.slice(0, -" }\n".length))).toBe(true);
  expect(without).not.toContain("sources");
  // Sources without drops sit where the drops would.
  const alone = renderPricesAddon(FIXTURE_REALMS, undefined, { ...FIXTURE_SOURCES, names: undefined }).lua;
  expect(alone).toContain(`}, ["sources"] = { ["data"] = "${data}"`);
  expect(alone).not.toContain('["names"]');
});

test("realm keys lower-case ASCII only, as Lua's string.lower does", () => {
  const { lua } = renderPricesAddon([{ realm: "Ärden Forever", house: "Neutral", dataAsOf: null, items: [] }]);
  expect(lua).toContain('["Ärden forever|neutral"]');
});

test("refresh writes the slot addon for each house of the realms in the file, and keeps the old one on any failure", async () => {
  const dir = mkdtempSync(join(tmpdir(), "everloot-prices-"));
  const sv = join(dir, "Everloot.lua");
  writeFileSync(sv, SV.replace("gold_snapshot", "auction_scan"));
  const addons = join(dir, "AddOns");
  const ok = vi.fn(async (url: string) => Response.json({ ...body, realm: url.includes("Nightfall") ? "Nightfall" : "Forever", house: url.endsWith("horde") ? "Horde" : "Alliance" }));
  expect(await refreshPrices({ svFiles: [sv], addonsDir: addons, endpoint: "https://e.example", fetch: ok as unknown as typeof fetch }))
    .toEqual({ realms: 2, items: 8 });
  expect(ok.mock.calls.map(([url]) => url.split("?")[1])).toEqual(["fields=full&history=30&realm=Forever&house=alliance", "fields=full&history=30&realm=Forever&house=horde", "fields=full&history=30&realm=Nightfall&house=alliance", "fields=full&history=30&realm=Nightfall&house=horde"]);
  const written = join(addons, PRICES_ADDON, `${PRICES_ADDON}.lua`);
  const before = readFileSync(written, "utf8");
  expect(before).toContain('["nightfall|alliance"]');
  expect(before).toContain('["nightfall|horde"]');
  expect(before).not.toContain('["nightfall"]');

  const down = vi.fn().mockResolvedValue(new Response("down", { status: 500 }));
  await expect(refreshPrices({ svFiles: [sv], addonsDir: addons, endpoint: "https://e.example", fetch: down })).rejects.toThrow(/500/);
  expect(readFileSync(written, "utf8")).toBe(before);
  expect(existsSync(join(addons, PRICES_ADDON, `${PRICES_ADDON}.toc`))).toBe(true);
});
