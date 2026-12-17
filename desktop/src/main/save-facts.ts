import { indexLedger, type LedgerIndex } from "./reports";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { asksIn, type Ask } from "../../../companion/src/bridge/asks";
import { linkedInventory } from "../../../companion/src/inventory-sender";
import { neutralRealmsIn, realmsIn } from "../../../companion/src/prices";
import { parseEverlootTable } from "../../../web/src/lib/sv-parse";
import type { CharactersInfo, FileSummary, ScanAge } from "../shared/types";
import { auctionLedgerIn, auctionLedgerReport, type AuctionLedgerSnapshot } from "./auction-ledger-report";
import { characterActivityIn, type CharacterActivity } from "./character-activity";
import { charactersAt, collectCharacters, type CharacterBase } from "./characters";
import { cooldownsIn, type CooldownCharacter } from "./cooldown-report";
import { linkedCombatHistory } from "./combat-history";
import { dungeonRecordingsIn } from "./dungeon-recordings";
import { readFacts, readRecipeEvidence } from "./save-reader";

/**
 * What the Upload page shows of the records the upload would send, with the error parseEverlootLua would give
 * (null when it would read the file). `installId` finds the file's confirmed count in sent.json.
 */
export type UploadFacts = Pick<FileSummary, "error" | "addonVersion" | "clientBuild" | "kinds" | "records"> & { installId: string | null };

/**
 * What the jobs and pages read from an account file besides its upload records, and its characters (null for a file
 * the Characters page skips).
 */
export interface SaveFacts {
  reports: LedgerIndex; realms: string[]; neutralRealms: string[]; scans: ScanAge[]; asks: Ask[];
  characters: CharacterBase | null; upload: UploadFacts; inventorySync: ReturnType<typeof linkedInventory>;
  cooldowns: CooldownCharacter[];
  auctionLedger: AuctionLedgerSnapshot | null;
  combatHistory: ReturnType<typeof linkedCombatHistory>;
  dungeonRecordings: ReturnType<typeof dungeonRecordingsIn>;
  activity: Map<string, CharacterActivity>;
}

/** One parse per file write (size and write time), shared by the prices and ask jobs, the state push and the pages. */
const memo = new Map<string, { key: string; facts: SaveFacts | Error }>();
const listeners = new Set<(file: string) => void>();

/** The write a parse belongs to: the file's write time and size. Throws the file's stat error. */
export const writeKey = (file: string): string => { const st = statSync(file); return `${st.mtimeMs}:${st.size}`; };

/**
 * The file's realms, scan ages and pending asks. A file that cannot be read throws its read error; one that does not
 * parse throws the parse error, kept until the next write. Each caller keeps its own handling of either. After
 * readyFacts, this reads the parse the save reader made off the main thread; only a miss parses here.
 */
export function saveFacts(file: string): SaveFacts {
  const key = writeKey(file);
  let hit = memo.get(file);
  if (!hit || hit.key !== key) {
    const text = readFileSync(file, "utf8");
    let facts: SaveFacts | Error;
    try { facts = factsFrom(text); } catch (err) { facts = err instanceof Error ? err : new Error(String(err)); }
    hit = { key, facts };
    memo.set(file, hit);
  }
  if (hit.facts instanceof Error) throw hit.facts;
  return hit.facts;
}

/** Everything saveFacts keeps of one file's text, from one parseEverlootTable. Throws the parse error. */
export function factsFrom(text: string): SaveFacts {
  const check = { extra: null as string | null };
  const db = parseEverlootTable(text, check);
  const upload = uploadIn(db, check.extra);
  return {
    reports: indexLedger(db), realms: realmsIn(db), neutralRealms: [...neutralRealmsIn(db)], scans: scanAgesIn(db),
    asks: asksIn(db), characters: charactersIn(db), cooldowns: cooldownsIn(db), upload,
    auctionLedger: check.extra ? null : auctionLedgerIn(db),
    inventorySync: upload.error ? [] : linkedInventory(db),
    combatHistory: upload.error ? [] : linkedCombatHistory(db),
    dungeonRecordings: dungeonRecordingsIn(db),
    activity: characterActivityIn(db),
  };
}

/** The last facts read for the file, whichever write they belong to; null before any read, or when it did not parse. Never reads the file. */
export function peekFacts(file: string): SaveFacts | null {
  const facts = memo.get(file)?.facts;
  return facts && !(facts instanceof Error) ? facts : null;
}

/**
 * Has the save reader parse each file's current write off the main thread and keeps the facts for saveFacts. Resolves
 * when each file is done. A file that cannot be read, or no reader (it stopped, or none was set up), leaves the file to
 * saveFacts, which reads it as before. Never rejects.
 */
export async function readyFacts(files: string[]): Promise<void> {
  await Promise.all(files.map(async (file) => {
    // A write that lands while the reader works on the one before is read too; past three, saveFacts takes over.
    for (let tries = 0; tries < 3; tries++) {
      let key: string;
      try { key = writeKey(file); } catch { return; }
      if (memo.get(file)?.key === key) return;
      const got = await readFacts(file);
      if (!got) return;
      let now: string;
      try { now = writeKey(file); } catch { return; }
      if (got.key !== now) continue;
      if (memo.get(file)?.key === now) return;
      memo.set(file, { key: now, facts: got.facts });
      for (const l of listeners) l(file);
      return;
    }
  }));
}

/** Called when readyFacts keeps a new write's facts, so the state push can show them. Returns the function that stops it. */
export function onFacts(listener: (file: string) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** When the player last ran a full scan on each realm (`EverlootDB.lastScans`), newest first. */
export function scanAgesIn(db: Record<string, unknown>): ScanAge[] {
  const scans = db.lastScans;
  if (!scans || typeof scans !== "object") return [];
  const out: ScanAge[] = [];
  for (const [realm, v] of Object.entries(scans as Record<string, unknown>)) {
    const savedAt = v && typeof v === "object" ? (v as { at?: unknown }).at : null;
    const scanTime = typeof savedAt === "number" && Number.isSafeInteger(savedAt) && savedAt > 0
      ? new Date(savedAt * 1000) : null;
    const at = typeof savedAt === "string" ? savedAt
      : scanTime && Number.isFinite(scanTime.getTime()) ? scanTime.toISOString() : null;
    if (realm.trim().length >= 2) out.push({ realm: realm.trim(), at });
  }
  return out.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
}

/**
 * The record counts by kind, from the same parse, with parseEverlootLua's checks and errors in its order, so the Upload
 * page shows what the upload job would read without parsing the file again.
 */
function uploadIn(db: Record<string, unknown>, extra: string | null): UploadFacts {
  const refused = (error: string): UploadFacts => ({ error, addonVersion: null, clientBuild: null, kinds: [], records: 0, installId: null });
  if (extra) return refused(extra);
  const { version, installId, records: groups, clientBuild } = db;
  if (typeof version !== "string" || typeof installId !== "string") return refused("EverlootDB needs version + installId strings");
  if (!groups || typeof groups !== "object") return refused("EverlootDB.records is not a table");
  const counts = new Map<string, number>();
  let records = 0;
  // An empty or list-shaped records table has no named groups; parseEverlootLua reads only the named part (not __array).
  for (const [kind, rows] of Array.isArray(groups) ? [] : Object.entries(groups)) {
    if (kind === "__array") continue;
    if (!Array.isArray(rows)) return refused(`records.${kind} is not a list`);
    for (const row of rows) if (!row || typeof row !== "object" || Array.isArray(row)) return refused(`records.${kind} holds a non-row`);
    counts.set(kind, (counts.get(kind) ?? 0) + rows.length);
    records += rows.length;
  }
  const kinds = [...counts].filter(([, count]) => count > 0).map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));
  return { error: null, addonVersion: version, clientBuild: typeof clientBuild === "string" ? clientBuild : null, kinds, records, installId };
}

/**
 * The characters in the file, from the same parse, so the Characters page, the chat's my_characters and the realm
 * suggestions do not read every save again. Null for a file parseEverlootLua would refuse: no version or installId,
 * or a records group that is not a list of rows.
 */
function charactersIn(db: Record<string, unknown>): CharacterBase | null {
  const groups = db.records;
  if (typeof db.version !== "string" || typeof db.installId !== "string" || !groups || typeof groups !== "object") return null;
  const records: Array<Record<string, unknown>> = [];
  // An empty records table reads as an empty list.
  for (const [kind, rows] of Array.isArray(groups) ? [] : Object.entries(groups)) {
    if (!Array.isArray(rows)) return null;
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row)) return null;
      // As parseEverlootLua: the file's install id, unless the row carries its own, so a character row keeps it.
      records.push({ installId: db.installId, ...(row as Record<string, unknown>), kind });
    }
  }
  return collectCharacters(records, { ledger: db.ledger, roster: db.roster, inventory: db.inventory, inventoryCapture: db.inventoryCapture });
}

function savedCharacters(files: string[], now: number) {
  const all: CharactersInfo = { characters: [], progress: [] };
  const rows: { character: CharactersInfo["characters"][number]; file: string }[] = [];
  const counts = new Map<string, number>();
  for (const file of files) {
    let base: CharacterBase | null;
    try { base = saveFacts(file).characters; } catch { continue; }
    if (!base) continue;
    const one = charactersAt(base, now);
    for (const character of one.characters) {
      rows.push({ character, file });
      counts.set(character.id, (counts.get(character.id) ?? 0) + 1);
    }
    all.progress.push(...one.progress);
  }
  // A copied account can have the same roster key. Give both rows distinct local renderer identities without
  // handing the renderer an account file path or silently changing which copy an open drawer points at.
  const sources = rows.map(({ character, file }) => ({ character, file, id: (counts.get(character.id) ?? 0) === 1 ? character.id
    : `file:${createHash("sha256").update(file).digest("hex").slice(0, 16)}:${character.id}` }));
  return { sources, progress: all.progress };
}

/** Every account file's characters at `now`, in file order. A file that cannot be read shows on the Upload page. */
export function charactersFromFiles(files: string[], now = Date.now()): CharactersInfo {
  const { sources, progress } = savedCharacters(files, now);
  return { characters: sources.map(({ character, id }) => id === character.id ? character : { ...character, id }), progress };
}

function characterSource(files: string[], id: string) {
  const source = savedCharacters(files, Date.now()).sources.find((row) => row.id === id);
  if (!source || !source.character.id.startsWith("key:")) return null;
  return { file: source.file, who: { key: source.character.id.slice(4), name: source.character.character, realm: source.character.realm } };
}

export async function characterRecipeFromFiles(files: string[], id: string, query: number | string) {
  const source = characterSource(files, id);
  return source && readRecipeEvidence(source.file, source.who, query);
}

export function characterActivityFromFiles(files: string[], id: string): CharacterActivity | null {
  const source = characterSource(files, id);
  if (!source) return null;
  try { return saveFacts(source.file).activity.get(source.who.key) ?? null; } catch { return null; }
}

/** Use only complete snapshots from the selected installation's account files. */
export function auctionLedgerFromFiles(files: string[], exportedAt: number) {
  const sources = files.flatMap((file) => {
    try {
      const before = statSync(file);
      const snapshot = saveFacts(file).auctionLedger;
      const after = statSync(file);
      return snapshot && before.mtimeMs === after.mtimeMs && before.size === after.size
        ? [{ mtimeMs: after.mtimeMs, ...snapshot }] : [];
    } catch { return []; }
  });
  const newest = new Map<string, (typeof sources)[number]>();
  for (const source of sources.sort((a, b) => b.mtimeMs - a.mtimeMs)) {
    const earlier = newest.get(source.installId);
    if (!earlier) {
      newest.set(source.installId, source);
    } else if (earlier.mtimeMs === source.mtimeMs && JSON.stringify(earlier.characters) !== JSON.stringify(source.characters)) {
      throw new Error("Two copies of an account save have the same write time and different auction data. Use the current copy before exporting.");
    }
  }
  return auctionLedgerReport([...newest.values()], exportedAt);
}
