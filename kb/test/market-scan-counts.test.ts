import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { loadUploadPayloads, loadUploadRecords } from "../src/load-uploads.js";
import { uploadScans } from "../src/market.js";
import { HIDDEN_REALMS, hideRealms, marketScanCounts, scanCountTable } from "../src/market-scan-counts.js";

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

test("the parts of one full scan count once, on the day its first part was captured", () => {
  const part = (n: number, capturedAt: string) => scan("install-a", capturedAt, { scanId: "install-a:scan-1", part: n, parts: 3 });
  expect(counts([part(2, "2026-10-20T00:00:05Z"), part(1, "2026-10-19T23:59:58Z"), part(3, "2026-10-20T00:00:09Z")])).toEqual([
    { day: "2026-10-19", realm: "Forever", house: "Horde", scans: 1, scanners: 1 },
  ]);
  // The same scan id from another install is another scan.
  expect(counts([part(1, "2026-10-20T09:00:00Z"), { ...part(1, "2026-10-20T09:00:00Z"), installId: "install-b" }])[0]).toMatchObject({ scans: 2, scanners: 2 });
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

test("scans older than 14 days are not counted", () => {
  const rows = counts([
    scan("install-a", "2026-10-06T23:00:00Z"), // 14 days back: outside
    scan("install-b", "2026-10-07T01:00:00Z"), // 13 days back: inside
    scan("install-c", "2026-10-21T08:00:00Z"), // tomorrow: client clocks drift
    scan("install-d", "2026-10-23T08:00:00Z"), // further ahead: not a real day
  ]);
  expect(rows.map((r) => r.day)).toEqual(["2026-10-07", "2026-10-21"]);
  expect(marketScanCounts(uploadScans([scan("install-b", "2026-10-07T01:00:00Z")]), NOW, 7)).toEqual([]);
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
