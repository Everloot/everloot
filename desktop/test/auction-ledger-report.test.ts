import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { auctionLedgerReport, encodeAuctionLedgerReport } from "../src/main/auction-ledger-report";
import { writePrivateReport } from "../src/main/private-report";
import { auctionLedgerFromFiles, factsFrom } from "../src/main/save-facts";

const exportedAt = Date.parse("2026-12-09T14:00:00Z") / 1_000;
const firstDay = Date.parse("2026-09-11T00:00:00Z") / 1_000;
const recent = exportedAt - 10;
const who = '{ name = "Lúma", surname = "Oak", realm = "Forever US PvP", copper = 650, realmId = 9 }';
const purchase = (at: number, copper: number, extra = "") =>
  `{ key = "private-key", category = "auction_spend", at = ${at}, copper = ${copper}, ${extra} }`;
const saved = (events = "", sales = "", roster = who, toggles = "") => `EverlootDB = {
  version = "0.3.40", installId = "private-install", toggles = { ${toggles} },
  records = { money_event = { { category = "auction_spend", copper = 800 } } },
  roster = { ["private-key"] = ${roster}, ["no-realm"] = { name = "Hidden" } },
  ledger = { events = { ${events} }, sales = { ${sales} }, daily = { ["private-key"] = 12345 } },
}`;
const reportOf = (text: string) => auctionLedgerReport([{ mtimeMs: recent * 1_000, characters: factsFrom(text).auctionLedger?.characters ?? [] }], exportedAt);

test("exports paid-sale proceeds and each actual purchase, with only the file contract's fields", () => {
  const named = purchase(recent, 420, 'itemName = "Copper Ore", count = 2, itemId = 2770, buyer = "private buyer", unit = 210');
  const events = `${named}, ${named}, ${purchase(recent, Number.MAX_SAFE_INTEGER)},
    { key = "private-key", category = "auction", at = ${recent}, copper = 950 },
    { key = "private-key", category = "vendor_spend", at = ${recent}, copper = 400 },
    { key = "private-key", category = "mail_in", at = ${recent}, copper = 300 },
    { key = "missing-key", category = "auction_spend", at = ${recent}, copper = 200 },
    { key = "no-realm", category = "auction_spend", at = ${recent}, copper = 100 },
    ${purchase(recent, Number.MAX_SAFE_INTEGER + 1)}, ${purchase(recent, 0)}, ${purchase(recent, 2.5)}`;
  const sales = `{ key = "private-key", status = "paid", at = ${recent}, itemName = "Wool Cloth", itemId = 2592,
    total = 950, count = 3, collected = 1025, cut = 50, deposit = 75, unit = 316, mailId = "private mail" },
    { key = "private-key", status = "pending", at = ${recent}, total = 30 },
    { key = "private-key", status = "unmatched", at = ${recent}, total = 40 }`;
  expect(JSON.parse(encodeAuctionLedgerReport(reportOf(saved(events, sales))))).toEqual({
    schema: "everloot.auction-ledger/1", exportedAt,
    characters: [{ name: "Lúma Oak", realm: "Forever US PvP", savedAt: recent, entries: [
      { kind: "paid-sale", at: recent, totalCopper: 950, itemName: "Wool Cloth", quantity: 3, itemId: 2592 },
      { kind: "purchase", at: recent, totalCopper: 420, itemName: "Copper Ore", quantity: 2, itemId: 2770 },
      { kind: "purchase", at: recent, totalCopper: 420, itemName: "Copper Ore", quantity: 2, itemId: 2770 },
      { kind: "purchase", at: recent, totalCopper: Number.MAX_SAFE_INTEGER },
    ] }],
  });
});

test("selects one complete copy by normalized name and realm, using the file write time within a second", () => {
  const dir = mkdtempSync(join(tmpdir(), "everloot-ledger-"));
  function source(name: string, at: number, text: string): string {
    const path = join(dir, name);
    writeFileSync(path, text);
    utimesSync(path, at, at);
    return path;
  }
  try {
    const current = saved([firstDay - 1, firstDay, exportedAt, exportedAt + 1].map((at, i) => purchase(at, i + 1)).join(","));
    const old = source("older.lua", exportedAt - 1 + 0.1, saved(purchase(recent, 50), "", '{ name = "Lu\u0301ma Oak", realm = "forever us pvp" }'));
    const newest = source("newest.lua", exportedAt - 1 + 0.8, current);
    const incomplete = source("incomplete.lua", exportedAt, current.replace("sales = {  }", "sales = false"));
    const duplicate = auctionLedgerFromFiles([old, newest, incomplete], exportedAt);
    expect(duplicate.characters).toEqual([{ name: "Lúma Oak", realm: "Forever US PvP", savedAt: exportedAt - 1, entries: [
      { kind: "purchase", at: exportedAt, totalCopper: 3 },
      { kind: "purchase", at: firstDay, totalCopper: 2 },
    ] }]);
    const cleared = source("cleared.lua", exportedAt, saved());
    expect(auctionLedgerFromFiles([old, newest, cleared], exportedAt).characters).toEqual([]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test.each(["roster", "gold"])("respects the %s capture opt-out across copies", (toggle) => {
  const old = factsFrom(saved(purchase(recent, 10))).auctionLedger?.characters ?? [];
  const optedOut = factsFrom(saved(purchase(recent, 20), "", who, `${toggle} = false`)).auctionLedger?.characters ?? [];
  expect(auctionLedgerReport([
    { mtimeMs: (recent - 1) * 1_000, characters: old },
    { mtimeMs: recent * 1_000, characters: optedOut },
  ], exportedAt).characters).toEqual([]);
});

test("a forgotten character stays omitted when a current and older copy share an install ID", () => {
  const dir = mkdtempSync(join(tmpdir(), "everloot-ledger-forgotten-"));
  const old = join(dir, "old.lua"), current = join(dir, "current.lua");
  try {
    writeFileSync(old, saved(purchase(recent, 100)));
    writeFileSync(current, saved(purchase(recent, 100)).replace('["private-key"] = ' + who + ', ', ""));
    utimesSync(old, recent - 60, recent - 60);
    utimesSync(current, recent, recent);
    expect(auctionLedgerFromFiles([old, current], exportedAt).characters).toEqual([]);
    utimesSync(old, recent, recent);
    expect(() => auctionLedgerFromFiles([old, current], exportedAt)).toThrow(/same write time/);
    expect(() => auctionLedgerFromFiles([current, old], exportedAt)).toThrow(/same write time/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("omits an item label that the iPhone rejects while keeping its confirmed amount", () => {
  const report = reportOf(saved(purchase(recent, 31, 'itemName = "Linen\u200B Cloth"')));
  expect(report.characters[0].entries).toEqual([{ kind: "purchase", at: recent, totalCopper: 31 }]);
});

test("rejects too many rows, characters or UTF-8 bytes", () => {
  const report = reportOf(saved(purchase(recent, 1)));
  const character = report.characters[0];
  const entry = character.entries[0];
  const rows = { ...character, entries: Array.from({ length: 1_000 }, () => entry) };
  const characters = Array.from({ length: 200 }, (_, i) => ({ ...character, name: `Character ${i}` }));
  expect(() => encodeAuctionLedgerReport({ ...report, characters: [rows] })).not.toThrow();
  expect(() => encodeAuctionLedgerReport({ ...report, characters })).not.toThrow();
  expect(() => encodeAuctionLedgerReport({ ...report, characters: [{ ...rows, entries: [...rows.entries, entry] }] })).toThrow(/too large/i);
  expect(() => encodeAuctionLedgerReport({ ...report, characters: [...characters, character] })).toThrow(/too large/i);
  const largeEntries = rows.entries.map((value) => ({ ...value, itemName: "界".repeat(25) }));
  const largeCharacters = characters.slice(0, 18).map((value) => ({ ...value, entries: largeEntries }));
  expect(() => encodeAuctionLedgerReport({ ...report, characters: largeCharacters })).toThrow(/too large/i);
});

test("writes the private JSON file and cleans up a failed replacement", () => {
  const dir = mkdtempSync(join(tmpdir(), "everloot-ledger-export-"));
  try {
    const file = join(dir, "report.json");
    const text = encodeAuctionLedgerReport(reportOf(saved(purchase(recent, 1))));
    writeFileSync(file, "previous content");
    writePrivateReport(file, text);
    expect(readFileSync(file, "utf8")).toBe(text);
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    const existingDirectory = join(dir, "existing");
    mkdirSync(existingDirectory);
    expect(() => writePrivateReport(existingDirectory, text)).toThrow();
    expect(readdirSync(dir).sort()).toEqual(["existing", "report.json"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
