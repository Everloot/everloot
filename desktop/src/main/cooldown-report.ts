import { randomUUID } from "node:crypto";
import { renameSync, unlinkSync, writeFileSync } from "node:fs";

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_DURATION = 14 * 24 * 60 * 60;
const MIN_TIME = 1_000_000_000;
const MAX_TIME = 4_102_444_800;

interface CooldownTimer { id: string; name: string; readyAt: number | null; reportedAt: number | null }
export interface CooldownCharacter { name: string; realm: string; timers: CooldownTimer[] }
interface Source { savedAt: number; characters: CooldownCharacter[] }

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const label = (value: unknown) =>
  typeof value === "string" && value.length <= 64 && value.trim() && !/[\x00-\x1f\x7f-\x9f]/.test(value) ? value.trim() : null;
const timestamp = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= MIN_TIME && value <= MAX_TIME ? value : null;

/** Redacts a local save down to display names and timers. The roster keys never leave the process. */
export function cooldownsIn(db: Record<string, unknown>): CooldownCharacter[] {
  if (object(db.toggles).roster === false || !db.professionCooldowns || typeof db.professionCooldowns !== "object") return [];
  const timersByCharacter = object(db.professionCooldowns);
  return Object.entries(object(db.roster)).flatMap(([key, rawCharacter]) => {
    const entries = Object.hasOwn(timersByCharacter, key) ? timersByCharacter[key] : null;
    const character = object(rawCharacter);
    const first = label(character.name), surname = label(character.surname), realm = label(character.realm);
    if (!first || !realm) return [];
    const byID: [string, unknown][] = Array.isArray(entries)
      ? entries.map((timer, index) => [String(index + 1), timer])
      : Object.entries(object(entries));
    const timers = byID.flatMap(([id, raw]) => {
      if (id !== "saltShaker" && !/^[1-9]\d{0,9}$/.test(id)) return [];
      const timer = object(raw);
      const name = label(timer.name) ?? (id === "saltShaker" ? "Salt Shaker" : null);
      if (!name) return [];
      return [{ id, name, readyAt: timer.unknown === true ? null : timestamp(timer.readyAt), reportedAt: timestamp(timer.reportedAt) }];
    });
    return [{ name: surname ? `${first} ${surname}` : first, realm, timers }];
  });
}

/** One versioned snapshot of the exported characters. A newer complete save supersedes older copies. */
export function cooldownReport(files: Source[], exportedAt: number) {
  const characters = new Map<string, CooldownCharacter & { savedAt: number }>();
  for (const file of [...files].sort((a, b) => b.savedAt - a.savedAt)) {
    if (!timestamp(file.savedAt)) continue;
    for (const character of file.characters) {
      const key = JSON.stringify([character.realm, character.name].map((value) => value.normalize("NFC").toLowerCase()));
      if (characters.has(key)) continue;
      const timers = character.timers.map((timer) => ({
        ...timer, readyAt: timer.readyAt !== null && timer.readyAt <= exportedAt + MAX_DURATION ? timer.readyAt : null,
      }));
      characters.set(key, { ...character, savedAt: file.savedAt, timers });
    }
  }
  const rows = [...characters.values()].filter((character) => character.timers.length).sort((a, b) => a.name.localeCompare(b.name) || a.realm.localeCompare(b.realm));
  return { schema: "everloot.cooldowns/1", exportedAt, characters: rows };
}

export function writeCooldownReport(destination: string, report: ReturnType<typeof cooldownReport>): void {
  const text = JSON.stringify(report);
  if (report.characters.length > 200 || report.characters.some((character) => character.timers.length > 1_026) ||
      Buffer.byteLength(text) > MAX_BYTES) throw new Error("This cooldown report is too large to open on iPhone.");
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, text, { encoding: "utf8", mode: 0o600, flag: "wx" });
    renameSync(temporary, destination);
  } catch (error) {
    try { unlinkSync(temporary); } catch { /* Nothing written, or the temporary file is already gone. */ }
    throw error;
  }
}
