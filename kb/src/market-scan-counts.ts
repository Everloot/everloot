/**
 * How many full auction scans reach each market (realm + auction house) per day: the first measure for #2065,
 * which says whether player uploads cover enough markets for any player-based number to be worth building.
 *
 * Counts only. A scan is one install's full scan of one house. The addon writes it as `parts` records that share a
 * `scanId`, a capture time and the part total, and the parts can reach the site in different uploads, folded by
 * different cron runs. So the parts are kept in a tally (ScanTally) until every one has arrived, and a scan counts
 * once, when it is complete: a missing part keeps it out, a repeated part changes nothing, and parts that disagree on
 * the capture time, the part total, the realm or the house mark it bad (the addon's own reader refuses the first two
 * too). A record from an older
 * addon without a scan id or parts is a whole scan on its own. Its day is the day it was captured (UTC), not the day
 * its upload arrived. `scanners` is how many distinct installs scanned that market that day, as a number: the tally
 * keeps only hashes of the install and scan ids, and no install id, reporter hash, address or player name leaves this
 * module. A scan that names neither its house nor its scanner's faction (older addons) is counted under `unknown`,
 * never merged into a house. Prices from a player's own searches are a different record kind that stays on the
 * player's computer, so nothing here can count them.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { AUCTION_HOUSES, type AuctionHouse } from "@everloot/protocol";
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

/** The fields of an accepted scan record this module reads. */
export type CountedScan = Pick<ScanRecord, "installId" | "capturedAt" | "realm" | "house" | "faction" | "scanId" | "part" | "parts">;

/** The realm label that stands for every realm `hideRealms` keeps out of a result. */
export const HIDDEN_REALMS = "(realms without public prices)";

/**
 * Scans the tally keeps at most, complete or waiting for parts. Past it the oldest captures go first and are counted
 * in `dropped`. At about 150 bytes a scan (a waiting scan of 1000 parts adds 250), that is a few MB at worst.
 */
export const MAX_TALLY_SCANS = 10_000;

const HOUSE_ORDER: readonly (AuctionHouse | "unknown")[] = ["Alliance", "Horde", "Neutral", "unknown"];

const tallyEntry = z.object({
  /** Capture time, ISO: every part carries the same one. */
  at: z.string().datetime({ offset: true }),
  realm: z.string().min(1).max(64),
  house: z.enum([...AUCTION_HOUSES, "unknown"]),
  /** Hash of the install id, for the distinct-scanner count only. */
  install: z.string().regex(/^[a-f0-9]{16}$/),
  parts: z.number().int().min(1).max(1000),
  /** Parts seen so far, a hex bit mask (bit n-1 for part n). Gone once the scan is complete. */
  seen: z.string().regex(/^[a-f0-9]{1,250}$/).optional(),
  done: z.literal(true).optional(),
  bad: z.literal(true).optional(),
});
/**
 * A place in the upload stream, in the same form as the market rollup's watermark: the newest receive time and the
 * upload ids at that time. Reading an upload twice changes nothing (a repeated part is a no-op), so going back is safe.
 */
const tallyCursor = z.object({
  lastReceivedAt: z.string().datetime({ offset: true }).nullable(),
  lastIds: z.array(z.string().min(1).max(128)).max(20_000),
});
const tallySchema = z.object({
  version: z.literal(1),
  scans: z.record(z.string().regex(/^[a-f0-9]{24}$/), tallyEntry),
  /**
   * Every upload up to here has been read. The caller keeps it level with the rollup's watermark, and reads again
   * from it after a run that could not save the tally. A cursor this code cannot read is treated as none: the caller
   * then reads the whole count window again.
   */
  cursor: tallyCursor.optional().catch(undefined),
  /**
   * While the tally catches up: the uploads after `cursor` up to `to` are still to be read; those after `to` up to
   * `ahead` (the rollup's watermark when this tally was saved) have been. Unreadable: dropped, and read again.
   */
  gap: z.object({ to: tallyCursor, ahead: tallyCursor }).optional().catch(undefined),
});

/** Scans by hashed install + scan id, kept for the count window. Stored as JSON; `parseTally` reads it back. */
export type ScanTally = z.infer<typeof tallySchema>;
export type TallyCursor = z.infer<typeof tallyCursor>;
type TallyEntry = z.infer<typeof tallyEntry>;

/** What one `tallyScans` call did. */
export interface TallyStats {
  /** Scans that became complete in this call: they count from now on. */
  completed: number;
  /** Scans marked bad in this call: parts that disagree on capture time, part total, realm or house. */
  bad: number;
  /** Scans let go to stay under MAX_TALLY_SCANS. */
  dropped: number;
}

export const emptyTally = (): ScanTally => ({ version: 1, scans: {} });

/** A stored tally, or null for one this code cannot read (start again from empty). */
export function parseTally(value: unknown): ScanTally | null {
  const parsed = tallySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const hash = (text: string, length: number) => createHash("sha256").update(text).digest("hex").slice(0, length);
const dayNumber = (iso: string) => Math.floor(Date.parse(iso) / DAY_MS);

function setBit(mask: string, part: number, parts: number): string {
  const digits = mask.padEnd(Math.ceil(parts / 4), "0").split("");
  const i = Math.floor((part - 1) / 4);
  digits[i] = (parseInt(digits[i]!, 16) | (1 << ((part - 1) % 4))).toString(16);
  return digits.join("");
}

function bitCount(mask: string): number {
  let n = 0;
  for (const digit of mask) for (let v = parseInt(digit, 16); v; v >>= 1) n += v & 1;
  return n;
}

/**
 * Add scan records to a tally: each part marks its scan, and a scan whose every part has arrived becomes complete.
 * Scans captured outside the count window (`days` days through tomorrow, as client clocks drift) are left out and
 * dropped from the tally as they age out. Returns a new tally; the one passed in is not changed.
 */
export function tallyScans(
  previous: ScanTally, records: readonly CountedScan[], now: Date, days = MARKET_WINDOW_DAYS, limit = MAX_TALLY_SCANS,
): { tally: ScanTally; stats: TallyStats } {
  const today = Math.floor(now.getTime() / DAY_MS);
  const inWindow = (n: number) => n > today - days && n <= today + 1;
  const scans: Record<string, TallyEntry> = {};
  for (const [key, entry] of Object.entries(previous.scans)) if (inWindow(dayNumber(entry.at))) scans[key] = entry;
  const stats: TallyStats = { completed: 0, bad: 0, dropped: 0 };
  for (const record of records) {
    const at = Date.parse(record.capturedAt);
    if (!Number.isFinite(at) || !inWindow(Math.floor(at / DAY_MS))) continue;
    const whole = !record.scanId && record.part === undefined && record.parts === undefined;
    const parts = record.parts ?? 1;
    const part = record.part ?? 1;
    const identity = record.scanId ?? `${record.capturedAt}\u0000${realmKey(record.realm)}\u0000${scanHouse(record) ?? "unknown"}`;
    const key = hash(`${record.installId}\u0000${identity}`, 24);
    const atIso = new Date(at).toISOString();
    const prev = scans[key];
    const house = scanHouse(record) ?? "unknown";
    // A counted scan stays counted, and a bad one stays out: a late or repeated part changes neither.
    if (prev?.bad || prev?.done) continue;
    // Every part must describe the same scan of the same market, or none of it counts.
    if (prev && (prev.at !== atIso || prev.parts !== parts || realmKey(prev.realm) !== realmKey(record.realm) || prev.house !== house)) {
      scans[key] = { ...prev, seen: undefined, bad: true };
      stats.bad += 1;
      continue;
    }
    if (part > parts) continue;
    const base: TallyEntry = prev ?? {
      at: atIso, realm: record.realm.trim().slice(0, 64), house, install: hash(`install\u0000${record.installId}`, 16), parts,
    };
    const seen = whole ? "1" : setBit(base.seen ?? "", part, parts);
    if (bitCount(seen) >= parts) {
      scans[key] = { ...base, seen: undefined, done: true };
      stats.completed += 1;
    } else {
      scans[key] = { ...base, seen };
    }
  }
  const keys = Object.keys(scans);
  if (keys.length > limit) {
    keys.sort((a, b) => Date.parse(scans[a]!.at) - Date.parse(scans[b]!.at) || a.localeCompare(b));
    for (const key of keys.slice(0, keys.length - limit)) delete scans[key];
    stats.dropped = keys.length - limit;
  }
  return { tally: { ...previous, version: 1, scans }, stats };
}

/** Scans in the tally still waiting for parts. */
export const pendingScans = (tally: ScanTally) => Object.values(tally.scans).filter((s) => !s.done && !s.bad).length;

/**
 * Complete scans per market per day over the last `days` UTC days: today and the `days - 1` before it. A scan dated
 * ahead of the server clock waits in the tally and is reported once its day arrives. Sorted by realm, house, day.
 */
export function tallyRows(tally: ScanTally, now: Date, days = MARKET_WINDOW_DAYS): ScanCountRow[] {
  const today = Math.floor(now.getTime() / DAY_MS);
  const markets = new Map<string, { row: ScanCountRow; installs: Set<string> }>();
  const names = new Map<string, string>();
  for (const scan of Object.values(tally.scans)) {
    if (!scan.done || scan.bad) continue;
    const n = dayNumber(scan.at);
    if (n <= today - days || n > today) continue;
    const realm = realmKey(scan.realm);
    if (!names.has(realm)) names.set(realm, scan.realm);
    const day = new Date(n * DAY_MS).toISOString().slice(0, 10);
    const key = `${realm}\u0000${scan.house}\u0000${day}`;
    const entry = markets.get(key) ?? { row: { day, realm, house: scan.house, scans: 0, scanners: 0 }, installs: new Set<string>() };
    entry.row.scans += 1;
    entry.installs.add(scan.install);
    markets.set(key, entry);
  }
  const rows = [...markets.values()].map(({ row, installs }) => ({ ...row, realm: names.get(row.realm)!, scanners: installs.size }));
  return sortRows(rows);
}

/** Complete scans per market per day from one set of records, as one tally would count them (the CLI's table). */
export function marketScanCounts(scans: readonly CountedScan[], now: Date, days = MARKET_WINDOW_DAYS): ScanCountRow[] {
  return tallyRows(tallyScans(emptyTally(), scans, now, days, Number.POSITIVE_INFINITY).tally, now, days);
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
