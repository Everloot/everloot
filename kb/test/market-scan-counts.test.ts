import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { loadUploadPayloads, loadUploadRecords } from "../src/load-uploads.js";
import { uploadScans } from "../src/market.js";
import {
  HIDDEN_REALMS, emptyTally, hideRealms, marketScanCounts, parseTally, pendingScans, scanCountTable, tallyRows, tallyScans,
} from "../src/market-scan-counts.js";

const NOW = new Date("2026-10-20T12:00:00Z");

function scan(installId: string, capturedAt: string, extra: Record<string, unknown> = {}) {
  return {
    kind: "auction_snapshot", installId, eventId: `${installId}:${capturedAt}`, capturedAt, realm: "Forever", house: "Horde",
    scanId: `${installId}-${capturedAt}`, part: 1, parts: 1, items: [[2589, 4, 80, 100, 110]], ...extra,
  };
}

const counts = (records: unknown[], reporter?: string) => marketScanCounts(uploadScans(records, reporter), NOW);

test("two installs scanning one house on one day: 2 scans, 2 scanners", () => {
  expect(counts([scan("install-a", "2026-10-20T09:00:00Z"), scan("install-b", "2026-10-20T10:00:00Z")])).toEqual([
    { day: "2026-10-20", realm: "Forever", house: "Horde", scans: 2, scanners: 2 },
  ]);
});

test("one install scanning twice: 2 scans, 1 scanner", () => {
  expect(counts([scan("install-a", "2026-10-20T09:00:00Z"), scan("install-a", "2026-10-20T15:00:00Z")])).toEqual([
    { day: "2026-10-20", realm: "Forever", house: "Horde", scans: 2, scanners: 1 },
  ]);
});

// The addon writes every part of one scan with the same capturedAt, scanId and parts total.
const part = (n: number, extra: Record<string, unknown> = {}) =>
  scan("install-a", "2026-10-19T23:59:58Z", { scanId: "install-a:scan-1", part: n, parts: 3, ...extra });
const tally = (records: unknown[], previous = emptyTally()) => tallyScans(previous, uploadScans(records), NOW);

test("the parts of one full scan count once, on the day it was captured, in any order", () => {
  expect(counts([part(2), part(1), part(3)])).toEqual([
    { day: "2026-10-19", realm: "Forever", house: "Horde", scans: 1, scanners: 1 },
  ]);
  // The same scan id from another install is another scan.
  const parts = [1, 2, 3].map((n) => part(n));
  expect(counts([...parts, ...parts.map((p) => ({ ...p, installId: "install-b" }))])[0]).toMatchObject({ scans: 2, scanners: 2 });
});

test("a scan missing a part is not counted", () => {
  expect(counts([part(1)])).toEqual([]);
  expect(counts([part(1), part(3)])).toEqual([]);
  const { tally: t, stats } = tally([part(1), part(3)]);
  expect(pendingScans(t)).toBe(1);
  expect(stats.completed).toBe(0);
});

test("a repeated part neither completes a scan nor counts it twice", () => {
  expect(counts([part(1), part(1), part(2), part(2)])).toEqual([]);
  expect(counts([part(1), part(2), part(3), part(3), part(1)])[0]).toMatchObject({ scans: 1 });
  // A part number past the total is ignored.
  expect(counts([part(1), part(2), part(4)])).toEqual([]);
});

test("parts that arrive in separate runs count once, when the last one arrives", () => {
  const first = tally([part(1)]);
  expect(tallyRows(first.tally, NOW)).toEqual([]);
  const second = tally([part(3)], first.tally);
  expect(tallyRows(second.tally, NOW)).toEqual([]);
  const third = tally([part(2)], second.tally);
  expect(third.stats.completed).toBe(1);
  expect(tallyRows(third.tally, NOW)).toEqual([{ day: "2026-10-19", realm: "Forever", house: "Horde", scans: 1, scanners: 1 }]);
  // A later run that sees the whole scan again, or one part of it, changes nothing.
  const fourth = tally([part(1), part(2), part(3)], third.tally);
  expect(fourth.stats.completed).toBe(0);
  expect(tallyRows(fourth.tally, NOW)).toEqual(tallyRows(third.tally, NOW));
  // The tally survives a save and a read back.
  expect(tallyRows(parseTally(JSON.parse(JSON.stringify(third.tally)))!, NOW)).toEqual(tallyRows(third.tally, NOW));
});

test("a single-part scan uploaded again in a later run counts once", () => {
  const one = scan("install-a", "2026-10-20T09:00:00Z");
  const first = tally([one]);
  const again = tally([one], first.tally);
  expect(tallyRows(again.tally, NOW)[0]).toMatchObject({ scans: 1 });
  // A scan without scan id or parts is keyed by its capture time and market.
  const bare = scan("install-a", "2026-10-20T10:00:00Z", { scanId: undefined, part: undefined, parts: undefined });
  expect(tallyRows(tally([bare], tally([bare]).tally).tally, NOW)[0]).toMatchObject({ scans: 1 });
});

test("parts that disagree on capture time or part total make the scan bad: never counted", () => {
  const timeClash = tally([part(1), part(2, { capturedAt: "2026-10-20T00:00:05Z" }), part(3)]);
  expect(timeClash.stats.bad).toBe(1);
  expect(tallyRows(timeClash.tally, NOW)).toEqual([]);
  const totalClash = tally([part(1), part(2, { parts: 2 })]);
  expect(totalClash.stats.bad).toBe(1);
  expect(tallyRows(tally([part(3)], totalClash.tally).tally, NOW)).toEqual([]);
  expect(pendingScans(totalClash.tally)).toBe(0);
});

test("parts that are each valid but name another house or realm make the scan bad: never counted", () => {
  // Each record alone is a well-formed part of a 2-part scan; together they describe two markets.
  const houseClash = tally([part(1, { parts: 2 }), part(2, { parts: 2, house: "Alliance" })]);
  expect(uploadScans([part(1, { parts: 2 }), part(2, { parts: 2, house: "Alliance" })])).toHaveLength(2);
  expect(houseClash.stats).toMatchObject({ bad: 1, completed: 0 });
  expect(tallyRows(houseClash.tally, NOW)).toEqual([]);
  const realmClash = tally([part(1), part(2, { realm: "Other Realm" }), part(3)]);
  expect(realmClash.stats).toMatchObject({ bad: 1, completed: 0 });
  expect(tallyRows(realmClash.tally, NOW)).toEqual([]);
  // The realm's spelling alone is the same market.
  expect(tally([part(1), part(2, { realm: " forever " }), part(3)]).stats).toMatchObject({ bad: 0, completed: 1 });
});

test("the tally keeps its upload cursor through a tally step and a save", () => {
  const cursor = { lastReceivedAt: "2026-10-20T11:00:00.000Z", lastIds: ["upload-1"] };
  const gap = { to: { lastReceivedAt: "2026-10-20T11:30:00.000Z", lastIds: ["upload-2"] }, ahead: { lastReceivedAt: null, lastIds: [] } };
  const step = tally([part(1)], { ...emptyTally(), cursor, gap });
  expect(step.tally).toMatchObject({ cursor, gap });
  expect(parseTally(JSON.parse(JSON.stringify(step.tally)))).toMatchObject({ cursor, gap });
  // A cursor or gap this code cannot read is dropped, not the tally.
  const junk = parseTally({ ...step.tally, cursor: { lastReceivedAt: 5 }, gap: { to: "x" } });
  expect(junk?.cursor).toBeUndefined();
  expect(junk?.gap).toBeUndefined();
  expect(pendingScans(junk!)).toBe(1);
});

test("the tally keeps at most its limit, dropping the oldest captures first", () => {
  const records = uploadScans([
    scan("install-a", "2026-10-18T09:00:00Z"),
    scan("install-b", "2026-10-19T09:00:00Z"),
    scan("install-c", "2026-10-20T09:00:00Z"),
  ]);
  const { tally: t, stats } = tallyScans(emptyTally(), records, NOW, 14, 2);
  expect(stats.dropped).toBe(1);
  expect(tallyRows(t, NOW).map((r) => r.day)).toEqual(["2026-10-19", "2026-10-20"]);
});

test("a stored tally of the wrong shape is not read", () => {
  for (const junk of [null, "x", {}, { version: 2, scans: {} }, { version: 1, scans: { "not-a-hash": {} } }]) expect(parseTally(junk)).toBeNull();
  expect(parseTally(emptyTally())).toEqual(emptyTally());
});

test("the stored tally holds hashes, never the install id or scan id", () => {
  const { tally: t } = tally([scan("install-private-one", "2026-10-20T09:00:00Z", { scanId: "install-private-one:scan-9" })]);
  const text = JSON.stringify(t);
  expect(text).not.toContain("install-private-one");
  expect(text).not.toContain("scan-9");
});

test("a scan counts on the day it was captured, not the day its upload arrived", () => {
  // Uploaded today, captured three days ago.
  const rows = counts([scan("install-a", "2026-10-17T22:00:00Z")]);
  expect(rows.map((r) => r.day)).toEqual(["2026-10-17"]);
});

test("a scan that names neither house nor faction lands in unknown; a faction stands in for a missing house", () => {
  const rows = counts([
    scan("install-a", "2026-10-20T09:00:00Z", { house: undefined }),
    scan("install-b", "2026-10-20T09:00:00Z", { house: undefined, faction: "Alliance" }),
    scan("install-c", "2026-10-20T09:00:00Z", { house: "Neutral" }),
  ]);
  expect(rows.map((r) => [r.house, r.scans])).toEqual([["Alliance", 1], ["Neutral", 1], ["unknown", 1]]);
});

test("records uploadScans rejects are not counted", () => {
  const rejected = [
    scan("short", "2026-10-20T09:00:00Z"), // install id under 8 characters
    scan("install-b", "not a time"),
    scan("install-c", "2026-10-20T09:00:00Z", { realm: "" }),
    scan("install-d", "2026-10-20T09:00:00Z", { kind: "auction_search" }),
    scan("install-e", "2026-10-20T09:00:00Z", { house: "Goblin" }),
    null,
    "auction_snapshot",
  ];
  expect(counts(rejected)).toEqual([]);
  expect(counts([...rejected, scan("install-f", "2026-10-20T09:00:00Z")])).toEqual([
    { day: "2026-10-20", realm: "Forever", house: "Horde", scans: 1, scanners: 1 },
  ]);
  // A bad scan id drops only the id, never the scan.
  expect(counts([scan("install-g", "2026-10-20T09:00:00Z", { scanId: 42 })])).toHaveLength(1);
});

test("the count covers the last 14 days through today: nothing older, nothing ahead", () => {
  const rows = counts([
    scan("install-a", "2026-10-06T23:00:00Z"), // 14 days back: outside
    scan("install-b", "2026-10-07T01:00:00Z"), // 13 days back: inside
    scan("install-c", "2026-10-21T08:00:00Z"), // tomorrow: client clocks drift, so it waits
    scan("install-d", "2026-10-23T08:00:00Z"), // further ahead: not a real day
  ]);
  expect(rows.map((r) => r.day)).toEqual(["2026-10-07"]);
  expect(marketScanCounts(uploadScans([scan("install-b", "2026-10-07T01:00:00Z")]), NOW, 7)).toEqual([]);
});

test("a scan dated tomorrow waits in the tally and is reported once its day arrives", () => {
  const { tally: t } = tally([scan("install-c", "2026-10-21T08:00:00Z"), scan("install-d", "2026-10-23T08:00:00Z")]);
  expect(tallyRows(t, NOW)).toEqual([]);
  expect(Object.keys(t.scans)).toHaveLength(1);
  const tomorrow = new Date("2026-10-21T12:00:00Z");
  expect(tallyRows(t, tomorrow)).toEqual([{ day: "2026-10-21", realm: "Forever", house: "Horde", scans: 1, scanners: 1 }]);
  // Entries leave the tally as they age out of the window.
  expect(tallyScans(t, [], new Date("2026-11-10T12:00:00Z")).tally.scans).toEqual({});
});

test("realms group in any case under their first spelling, sorted by realm, house and day", () => {
  const rows = counts([
    scan("install-a", "2026-10-20T09:00:00Z", { realm: "Forever" }),
    scan("install-b", "2026-10-19T09:00:00Z", { realm: "FOREVER " }),
    scan("install-c", "2026-10-20T09:00:00Z", { realm: "Aerie", house: "Alliance" }),
  ]);
  expect(rows.map((r) => [r.realm, r.house, r.day])).toEqual([
    ["Aerie", "Alliance", "2026-10-20"], ["Forever", "Horde", "2026-10-19"], ["Forever", "Horde", "2026-10-20"],
  ]);
});

test("the counts carry no install id, reporter hash, address or scan id", () => {
  const rows = counts([scan("install-private-one", "2026-10-20T09:00:00Z", { reporter: "ignored", ip: "203.0.113.9" })], "0123456789abcdef");
  expect(rows).toHaveLength(1);
  for (const row of rows) expect(Object.keys(row).sort()).toEqual(["day", "house", "realm", "scanners", "scans"]);
  const text = JSON.stringify(rows);
  for (const value of ["install-private-one", "0123456789abcdef", "203.0.113.9", "scanId"]) expect(text).not.toContain(value);
});

test("hideRealms folds realms without public prices into one row per house and day", () => {
  const rows = counts([
    scan("install-a", "2026-10-20T09:00:00Z", { realm: "Forever" }),
    scan("install-b", "2026-10-20T09:00:00Z", { realm: "Quiet Hollow" }),
    scan("install-c", "2026-10-20T09:00:00Z", { realm: "Small Keep" }),
    scan("install-c", "2026-10-20T10:00:00Z", { realm: "Small Keep", house: "Neutral" }),
  ]);
  const shown = hideRealms(rows, ["forever"]);
  expect(shown).toEqual([
    { day: "2026-10-20", realm: HIDDEN_REALMS, house: "Horde", scans: 2, scanners: 2 },
    { day: "2026-10-20", realm: HIDDEN_REALMS, house: "Neutral", scans: 1, scanners: 1 },
    { day: "2026-10-20", realm: "Forever", house: "Horde", scans: 1, scanners: 1 },
  ]);
  expect(JSON.stringify(shown)).not.toMatch(/Quiet Hollow|Small Keep/);
});

test("the table lists realm, house, day, scans and scanners", () => {
  const table = scanCountTable(counts([scan("install-a", "2026-10-20T09:00:00Z"), scan("install-b", "2026-10-20T10:00:00Z")]));
  expect(table.split("\n")).toEqual([
    "realm    house  day         scans  scanners",
    "Forever  Horde  2026-10-20      2         2",
  ]);
});

test("a folder of uploads keeps each file's records and reporter; the corpus reader still skips auction scans", () => {
  const dir = mkdtempSync(join(tmpdir(), "everloot-scan-counts-"));
  try {
    writeFileSync(join(dir, "a.json"), JSON.stringify({ reporter: "0123456789abcdef", records: [scan("install-a", "2026-10-20T09:00:00Z")] }));
    // Saved with a byte order mark, as some Windows editors do.
    writeFileSync(join(dir, "b.json"), `\uFEFF${JSON.stringify({ records: [scan("install-b", "2026-10-20T09:00:00Z")] })}`);
    writeFileSync(join(dir, "broken.json"), "{");
    writeFileSync(join(dir, "notes.txt"), "not an upload");
    const payloads = loadUploadPayloads(dir);
    expect(payloads.map((p) => p.reporter)).toEqual(["0123456789abcdef", undefined]);
    const rows = marketScanCounts(payloads.flatMap((p) => uploadScans(p.records, p.reporter)), NOW);
    expect(rows).toEqual([{ day: "2026-10-20", realm: "Forever", house: "Horde", scans: 2, scanners: 2 }]);
    expect(loadUploadRecords(dir)).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
