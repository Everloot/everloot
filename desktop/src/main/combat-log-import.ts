import { lstat, open, readdir, type FileHandle } from "node:fs/promises";
import { basename, join } from "node:path";
import { isCombatLogPlayerGuid, type CombatLogReport, type CombatLogSummary } from "../shared/combat-log";
import { combatLogIdentity, combatLogReader } from "./combat-log-summary";

const MAX_BYTES = 128 * 1024 * 1024;
const MAX_LINE_LENGTH = 64 * 1024;
const MAX_FIGHTS = 200;
const MAX_RETAINED_SPELLS = 12_000;
const logName = /^WoWCombatLog[^/\\]*\.txt$/i;

export async function latestCombatLog(gameFolder: string): Promise<string | null> {
  const logs = join(gameFolder, "Logs");
  try {
    if (!(await lstat(logs)).isDirectory()) return null;
    const entries = await readdir(logs, { withFileTypes: true });
    let latest: { path: string; modified: number } | undefined;
    for (const entry of entries) {
      if (!entry.isFile() || !logName.test(entry.name)) continue;
      const path = join(logs, entry.name);
      const stat = await lstat(path).catch(() => null);
      if (stat?.isFile() && (!latest || stat.mtimeMs > latest.modified ||
          (stat.mtimeMs === latest.modified && path > latest.path))) latest = { path, modified: stat.mtimeMs };
    }
    return latest?.path ?? null;
  } catch { return null; }
}

async function readLines(file: FileHandle, size: number, use: (line: string) => void): Promise<void> {
  const accept = (line: string) => {
    if (line.length > MAX_LINE_LENGTH) throw new Error("A line is too long for the Forever combat log reader.");
    use(line);
  };
  let carry = "";
  const stream = file.createReadStream({ autoClose: false, encoding: "utf8", start: 0, end: size - 1 });
  for await (const chunk of stream) {
    const lines = (carry + chunk).split("\n");
    carry = lines.pop()!;
    if (carry.length > MAX_LINE_LENGTH) throw new Error("A line is too long for the Forever combat log reader.");
    for (const line of lines) accept(line);
  }
  if (carry) accept(carry);
}

export async function importCombatLog(path: string, playerGuid: unknown): Promise<CombatLogReport> {
  if (!isCombatLogPlayerGuid(playerGuid)) throw new Error("Enter your character GUID from World of Warcraft.");
  return (await readCombatLog(path, playerGuid)).report;
}

/** The chosen file, path and selected GUID stay in the main process. */
export async function readCombatLog(path: string, playerGuid?: string): Promise<{ report: CombatLogReport; playerGuid?: string }> {
  if (playerGuid !== undefined && !isCombatLogPlayerGuid(playerGuid)) throw new Error("Enter your character GUID from World of Warcraft.");
  if (!logName.test(basename(path))) throw new Error("Choose a game-written WoWCombatLog text file.");
  const file = await open(path, "r").catch(() => { throw new Error("The selected combat log could not be opened."); });
  try {
    const before = await file.stat();
    if (!before.isFile()) throw new Error("Choose a regular combat log file.");
    if (before.size > MAX_BYTES) throw new Error("Choose a combat log up to 128 MiB.");
    if (before.size === 0) return { report: { status: "unwritten" } };

    const confirmUnchanged = async () => {
      const after = await file.stat();
      if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
        throw new Error("The combat log changed during import. Stop combat logging in the game, then try again.");
      }
    };
    if (!playerGuid) {
      const identity = combatLogIdentity();
      await readLines(file, before.size, identity.push);
      await confirmUnchanged();
      const result = identity.result();
      if ("status" in result) return { report: { status: result.status } };
      playerGuid = result.guid;
    }

    const reader = combatLogReader(playerGuid);
    const fights: { summary: CombatLogSummary; spells: number }[] = [];
    let totalEncounters = 0;
    let totalArenas = 0;
    let totalPvpObservations = 0;
    let retainedSpells = 0;
    const retain = (summary: CombatLogSummary | undefined) => {
      if (!summary) return;
      if (summary.kind === "encounter") totalEncounters++;
      else if (summary.kind === "arena") totalArenas++;
      else totalPvpObservations++;
      const spells = summary.participants.reduce((sum, participant) => sum + participant.spells.length, 0);
      const full = () => fights.length >= MAX_FIGHTS || retainedSpells + spells > MAX_RETAINED_SPELLS;
      if (summary.kind === "pvp-observation" && full()) {
        const marked = fights.filter(row => row.summary.kind !== "pvp-observation");
        if (marked.length >= MAX_FIGHTS || marked.reduce((sum, row) => sum + row.spells, spells) > MAX_RETAINED_SPELLS) return;
      }
      // Summaries with explicit game start and end markers take precedence within the existing budget.
      while (full()) {
        const oldestObservation = fights.findIndex(row => row.summary.kind === "pvp-observation");
        const [evicted] = fights.splice(Math.max(0, oldestObservation), 1);
        retainedSpells -= evicted.spells;
      }
      fights.push({ summary, spells });
      retainedSpells += spells;
    };
    await readLines(file, before.size, line => retain(reader.push(line)));
    retain(reader.finish());
    await confirmUnchanged();
    if (!reader.recognized) return { report: { status: reader.recognizedBasic ? "basic" : "unsupported" } };
    if (fights.length === 0) return { report: { status: "empty" } };
    const rows = fights.reverse().map(({ summary }) => summary);
    return { playerGuid, report: { status: "ready", encounters: rows.filter(row => row.kind === "encounter"), totalEncounters,
      arenas: rows.filter(row => row.kind === "arena"), totalArenas,
      pvpObservations: rows.filter(row => row.kind === "pvp-observation"), totalPvpObservations } };
  } catch (error) {
    // Node filesystem errors can include the path. Only the messages above may cross to the page.
    if (error instanceof Error && "code" in error) throw new Error("The selected combat log could not be read.");
    throw error;
  } finally {
    await file.close().catch(() => {});
  }
}
