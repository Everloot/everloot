import { periodStart } from "../shared/ledger";

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_CHARACTERS = 200;
const MAX_ENTRIES = 1_000;
const WINDOW_DAYS = 90;

interface AuctionLedgerEntry {
  kind: "paid-sale" | "purchase";
  at: number;
  totalCopper: number;
  itemName?: string;
  quantity?: number;
  itemId?: number;
}

export interface AuctionLedgerCharacter {
  name: string;
  realm: string;
  entries: AuctionLedgerEntry[];
}

export interface AuctionLedgerSnapshot {
  installId: string;
  characters: AuctionLedgerCharacter[];
}

interface Source { mtimeMs: number; characters: AuctionLedgerCharacter[] }

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const positive = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const label = (value: unknown, limit: number): string | undefined =>
  typeof value === "string" && value.length <= limit && !/[\p{Cc}\p{Cf}]/u.test(value) ? value.trim() || undefined : undefined;

/** Redact the two local receipt sources before caching them. Roster keys are used only within this save. */
export function auctionLedgerIn(db: Record<string, unknown>): AuctionLedgerSnapshot | null {
  const { installId } = db;
  if (typeof installId !== "string" || !installId.trim()) return null;
  const ledger = object(db.ledger);
  const toggles = object(db.toggles);
  const optedOut = toggles.roster === false || toggles.gold === false;
  const { events, sales } = ledger;

  const roster = new Map<string, AuctionLedgerCharacter>();
  for (const [key, raw] of Object.entries(object(db.roster))) {
    const row = object(raw);
    const first = label(row.name, 64), surname = label(row.surname, 64), realm = label(row.realm, 64);
    if (first && realm) roster.set(key, { name: surname ? `${first} ${surname}` : first, realm, entries: [] });
  }
  // Keep empty copies so a reset or capture opt-out supersedes an older exportable copy.
  if (optedOut) return { installId, characters: [...roster.values()] };
  // The addon's ledger writes both lists. An incomplete file cannot replace a complete snapshot.
  if (!Array.isArray(events) || !Array.isArray(sales)) return null;

  for (const kind of ["paid-sale", "purchase"] as const) {
    const rows = kind === "paid-sale" ? sales : events;
    for (const raw of rows) {
      const row = object(raw);
      const character = typeof row.key === "string" ? roster.get(row.key) : undefined;
      if (!character || !positive(row.at)) continue;
      if (kind === "paid-sale" ? row.status !== "paid" : row.category !== "auction_spend") continue;
      const totalCopper = kind === "paid-sale" ? row.total : row.copper;
      if (!positive(totalCopper)) continue;
      const entry: AuctionLedgerEntry = { kind, at: row.at, totalCopper };
      const itemName = label(row.itemName, 80);
      if (itemName) entry.itemName = itemName;
      if (positive(row.count)) entry.quantity = row.count;
      if (positive(row.itemId)) entry.itemId = row.itemId;
      character.entries.push(entry);
    }
  }
  return { installId, characters: [...roster.values()] };
}

export function auctionLedgerReport(files: Source[], exportedAt: number) {
  const from = periodStart(exportedAt * 1_000, WINDOW_DAYS) / 1_000;
  const latest = new Map<string, AuctionLedgerCharacter & { savedAt: number }>();
  for (const { mtimeMs, characters } of [...files].sort((a, b) => b.mtimeMs - a.mtimeMs)) {
    const savedAt = Math.floor(mtimeMs / 1_000);
    if (!positive(savedAt) || savedAt > exportedAt) continue;
    for (const { name, realm, entries } of characters) {
      const key = JSON.stringify([name, realm].map((value) => value.normalize("NFC").toLowerCase()));
      if (latest.has(key)) continue;
      const inWindow = entries.filter(({ at }) => at >= from && at <= exportedAt).sort((a, b) => b.at - a.at);
      latest.set(key, { name, realm, savedAt, entries: inWindow });
    }
  }
  const characters = [...latest.values()].filter(({ entries }) => entries.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name) || a.realm.localeCompare(b.realm));
  return { schema: "everloot.auction-ledger/1", exportedAt, characters } as const;
}

export function encodeAuctionLedgerReport(report: ReturnType<typeof auctionLedgerReport>): string {
  const tooLarge = "This Auction House ledger is too large to open on iPhone.";
  if (report.characters.length > MAX_CHARACTERS || report.characters.some(({ entries }) => entries.length > MAX_ENTRIES)) {
    throw new Error(tooLarge);
  }
  const text = JSON.stringify(report);
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Error(tooLarge);
  return text;
}
