/**
 * How many full auction scans reach each market (realm + auction house) per day: the first measure for #2065,
 * which says whether player uploads cover enough markets for any player-based number to be worth building.
 *
 * Counts only. A scan is one install's full scan of one house (`scanId`), however many parts it was split into, as
 * `uploadScans` accepts them. Its day is the day it was captured (UTC), not the day its upload arrived. `scanners` is
 * how many distinct installs scanned that market that day, as a number: no install id, reporter hash, address or
 * player name leaves this module. A scan that names neither its house nor its scanner's faction (older addons) is
 * counted under `unknown`, never merged into a house. Prices from a player's own searches are a different record
 * kind that stays on the player's computer, so nothing here can count them.
 */
import type { AuctionHouse } from "@everloot/protocol";
import { MARKET_WINDOW_DAYS, realmKey, scanHouse, type ScanRecord } from "./market.js";

const DAY_MS = 86_400_000;

/** One market's day: `realm` is the realm's first spelling seen, `house` the auction house or `unknown`. */
export interface ScanCountRow {
  day: string;
  realm: string;
  house: AuctionHouse | "unknown";
  scans: number;
  scanners: number;
}

/** The fields of an accepted scan this module reads. */
export type CountedScan = Pick<ScanRecord, "installId" | "capturedAt" | "realm" | "house" | "faction" | "scanId">;

/** The realm label that stands for every realm `hideRealms` keeps out of a result. */
export const HIDDEN_REALMS = "(realms without public prices)";

const HOUSE_ORDER: readonly (AuctionHouse | "unknown")[] = ["Alliance", "Horde", "Neutral", "unknown"];

/**
 * Scans per market per day over the last `days` UTC days (today and the `days - 1` before it; tomorrow too, as the
 * market fold allows for client clocks). Sorted by realm, house, day.
 */
export function marketScanCounts(scans: readonly CountedScan[], now: Date, days = MARKET_WINDOW_DAYS): ScanCountRow[] {
  const today = Math.floor(now.getTime() / DAY_MS);
  // One full scan arrives as up to 100 parts: they share the install and the scan id, and count once, on the day
  // its first part was captured. A scan without a scan id is one per record.
  const first = new Map<string, { scan: CountedScan; at: number }>();
  scans.forEach((scan, index) => {
    const at = Date.parse(scan.capturedAt);
    if (!Number.isFinite(at)) return;
    const key = scan.scanId ? `${scan.installId}\u0000${scan.scanId}` : `record\u0000${index}`;
    const kept = first.get(key);
    if (!kept || at < kept.at) first.set(key, { scan, at });
  });
  const markets = new Map<string, { row: ScanCountRow; installs: Set<string> }>();
  const names = new Map<string, string>();
  for (const { scan, at } of first.values()) {
    const n = Math.floor(at / DAY_MS);
    if (n <= today - days || n > today + 1) continue;
    const realm = realmKey(scan.realm);
    if (!names.has(realm)) names.set(realm, scan.realm.trim());
    const house = scanHouse(scan) ?? "unknown";
    const day = new Date(n * DAY_MS).toISOString().slice(0, 10);
    const key = `${realm}\u0000${house}\u0000${day}`;
    const entry = markets.get(key) ?? { row: { day, realm, house, scans: 0, scanners: 0 }, installs: new Set<string>() };
    entry.row.scans += 1;
    entry.installs.add(scan.installId);
    markets.set(key, entry);
  }
  const rows = [...markets.values()].map(({ row, installs }) => ({ ...row, realm: names.get(row.realm)!, scanners: installs.size }));
  return sortRows(rows);
}

/**
 * The rows with every realm outside `shown` (realm names, any case) folded into one HIDDEN_REALMS row per house and
 * day: a realm's name is published only once 3 reporters made a value public there (kb/src/market.ts), and a result
 * that is logged somewhere public must not name the others. The folded `scanners` is a sum across realms, so an
 * install that scanned two hidden realms that day counts twice.
 */
export function hideRealms(rows: readonly ScanCountRow[], shown: readonly string[]): ScanCountRow[] {
  const keep = new Set(shown.map(realmKey));
  const out = new Map<string, ScanCountRow>();
  for (const row of rows) {
    const realm = keep.has(realmKey(row.realm)) ? row.realm : HIDDEN_REALMS;
    const key = `${realm}\u0000${row.house}\u0000${row.day}`;
    const prev = out.get(key);
    out.set(key, prev ? { ...prev, scans: prev.scans + row.scans, scanners: prev.scanners + row.scanners } : { ...row, realm });
  }
  return sortRows([...out.values()]);
}

function sortRows(rows: ScanCountRow[]): ScanCountRow[] {
  return rows.sort((x, y) =>
    x.realm.localeCompare(y.realm) || HOUSE_ORDER.indexOf(x.house) - HOUSE_ORDER.indexOf(y.house) || x.day.localeCompare(y.day));
}

/** The rows as a plain text table: realm, house, day, scans, scanners. */
export function scanCountTable(rows: readonly ScanCountRow[]): string {
  const head = ["realm", "house", "day", "scans", "scanners"];
  const body = rows.map((r) => [r.realm, r.house, r.day, String(r.scans), String(r.scanners)]);
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((cells) => cells[i]!.length)));
  const line = (cells: string[]) => cells.map((c, i) => (i >= 3 ? c.padStart(widths[i]!) : c.padEnd(widths[i]!))).join("  ").trimEnd();
  return [line(head), ...body.map(line)].join("\n");
}
