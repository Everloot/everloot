import { createHash } from "node:crypto";
import { validPlayerName } from "../../../packages/protocol/src/records";
import { adler32 } from "../../../companion/src/bridge/lua";
import type { SentState } from "../../../companion/src/sent-state";
import { isCombatLogPlayerGuid, type CombatLogReport } from "../shared/combat-log";
import type { CombatHistorySync } from "../shared/combat-history";
import { keySiteOrigin } from "./account";

export interface CombatHistoryIdentity {
  installId: string;
  characterKey: string;
  name: string;
  realm: string;
}

interface CombatHistoryEntry {
  sourceId: string;
  kind: "boss" | "arena" | "world-pvp-kill";
  observedAt: string;
  mapId?: number | null;
  encounterId?: number;
  elapsedMs?: number | null;
  outcome?: "success" | "failure" | "win" | "loss" | "unknown";
  damage?: number | null;
  healing?: number | null;
  damageTaken?: number | null;
  casts?: number;
  interrupts?: number;
  dispels?: number;
  deaths?: number;
  killingBlows?: number;
  spells?: { spellId: number; damage: number; healing: number; casts: number; interrupts: number; dispels: number }[];
}

const batchLimit = 25;
const maxSpells = 50;
const maxGameId = 2_000_000_000;
const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const object = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const positive = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const amount = (value: number | null): number | null =>
  value !== null && Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000_000 ? value : null;
const count = (value: number): number | undefined => Number.isInteger(value) && value >= 0 && value <= 1_000_000 ? value : undefined;

/** Keep GUIDs in the Desktop main process and match a link to this exact SavedVariables capture. */
export function linkedCombatHistory(db: Record<string, unknown>): { guid: string; identity: CombatHistoryIdentity; entries: CombatHistoryEntry[] }[] {
  const installId = db.installId;
  const links = object(db.records)?.character_link;
  if (typeof installId !== "string" || !/^[a-zA-Z0-9_-]{8,64}$/.test(installId) || !Array.isArray(links)) return [];

  const journal = object(db.toggles)?.worldpvp !== false ? object(db.worldPvP) : undefined;
  const groups = new Map<string, ReturnType<typeof linkedCombatHistory>[number]>();
  for (const item of links) {
    const link = object(item);
    if (!link || (link.installId !== undefined && link.installId !== installId) || !isCombatLogPlayerGuid(link.guid) || !validPlayerName(link.name)) continue;
    const realm = typeof link.realm === "string" ? link.realm.trim() : "";
    if (realm.length < 2 || realm.length > 40) continue;
    const characterKey = adler32(`${installId}:${link.guid}`).toString(16).padStart(8, "0");
    if (link.completionKey !== characterKey) continue;
    const local = journal?.[link.guid];
    const entries = new Map<string, CombatHistoryEntry>();
    if (Array.isArray(local)) for (const value of local.slice(-200)) {
      const row = object(value);
      if (!positive(row?.id) || !positive(row.capturedAt) || row.capturedAt > 4_102_444_800) continue;
      const sourceId = sha(["world-pvp-kill", installId, characterKey, row.id, row.capturedAt]);
      entries.set(sourceId, { sourceId, kind: "world-pvp-kill", observedAt: new Date(row.capturedAt * 1000).toISOString(), killingBlows: 1 });
    }
    groups.set(link.guid.toUpperCase(), { guid: link.guid.toUpperCase(), identity: { installId, characterKey, name: link.name, realm }, entries: [...entries.values()] });
  }
  return [...groups.values()];
}

/** The cloud receives only the selected character's numeric facts, separate from the local group report. */
export function ownerCombatEntries(report: CombatLogReport): CombatHistoryEntry[] {
  if (report.status !== "ready") return [];
  return [...report.encounters, ...report.arenas].flatMap(fight => {
    const own = fight.participants.find(member => member.selected);
    if (!own || !fight.startedAt || !fight.endedAt) return [];
    const kind = fight.kind === "encounter" ? "boss" : "arena";
    const encounterId = fight.kind === "encounter" ? fight.encounterId : undefined;
    if (encounterId !== undefined && (!positive(encounterId) || encounterId > maxGameId)) return [];
    const sourceId = sha([kind, fight.startedAt, fight.mapId, encounterId, fight.kind === "encounter" ? fight.difficultyId : null]);
    const spells = own.spells.flatMap(({ spellId, damage, healing, casts, interrupts, dispels }) => {
      if (spellId < 0 || spellId > maxGameId || amount(damage) === null || amount(healing) === null ||
          [casts, interrupts, dispels].some(value => count(value) === undefined)) return [];
      return [{ spellId, damage, healing, casts, interrupts, dispels }];
    }).slice(0, maxSpells);
    const mapId = fight.mapId !== null && fight.mapId >= 0 && fight.mapId <= maxGameId ? fight.mapId : null;
    const elapsedMs = fight.elapsedMs !== null && fight.elapsedMs >= 0 && fight.elapsedMs <= 86_400_000 ? fight.elapsedMs : null;
    return [{ sourceId, kind, observedAt: fight.startedAt, mapId, ...(encounterId === undefined ? {} : { encounterId }),
      elapsedMs, outcome: fight.result, damage: amount(own.damageDone), healing: amount(own.healingDone), damageTaken: amount(own.damageTaken),
      casts: count(own.casts), interrupts: count(own.interrupts), dispels: count(own.dispels), deaths: count(own.deaths), killingBlows: count(own.killingBlows), spells }];
  });
}

interface SendOptions {
  endpoint: string;
  key: string;
  current?: () => boolean;
  state?: Pick<SentState, "has" | "add"> & Partial<Pick<SentState, "keepOnly">>;
  fetch?: typeof fetch;
  now?: () => number;
}

export async function sendCombatHistory(identity: CombatHistoryIdentity, entries: readonly CombatHistoryEntry[], options: SendOptions): Promise<CombatHistorySync> {
  const site = keySiteOrigin(options.endpoint);
  const current = options.current ?? (() => true);
  const send = options.fetch ?? fetch;
  let stored = 0;
  if (!site) return { status: "unavailable", stored };
  const receipt = `combat-history|${site}|${sha(options.key).slice(0, 16)}|${identity.installId}|${identity.characterKey}`;
  options.state?.keepOnly?.(receipt, new Set(entries.map(row => row.sourceId)));
  const now = (options.now ?? Date.now)();
  const pending = [...new Map(entries.filter(row => Date.parse(row.observedAt) <= now && !options.state?.has(receipt, row.sourceId))
    .map(row => [row.sourceId, row])).values()];
  if (!pending.length) return { status: "sent", stored };
  if (!current()) return { status: "retry", stored };

  const path = "/api/me/characters/combat-history";
  const post = (url: string, body: object) => send(`${site}${url}`, {
    method: "POST", headers: { authorization: `Bearer ${options.key}`, "content-type": "application/json", "user-agent": "everloot-desktop" },
    body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(10_000),
  });
  try {
    const preflight = await post(path, identity);
    if (preflight.status === 404 || preflight.status === 401 || preflight.status === 403) return { status: "unavailable", stored };
    if (!preflight.ok) return { status: "retry", stored };
    const grant = object(await preflight.json());
    const { linkId, revision, enabled, acceptAfter } = grant ?? {};
    const cutoff = acceptAfter === null ? -Infinity : typeof acceptAfter === "string" ? Date.parse(acceptAfter) : NaN;
    if (typeof linkId !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(linkId) || !positive(revision) ||
        typeof enabled !== "boolean" || Number.isNaN(cutoff)) return { status: "retry", stored };
    if (!enabled) return { status: "paused", stored };
    if (!current()) return { status: "retry", stored };

    const accepted = pending.filter(row => Date.parse(row.observedAt) > cutoff);
    const sourceRef = { installId: identity.installId, characterKey: identity.characterKey };
    for (let offset = 0; offset < accepted.length; offset += batchLimit) {
      if (!current()) return { status: "retry", stored };
      const batch = accepted.slice(offset, offset + batchLimit);
      const response = await post(`/api/me/characters/links/${linkId}/combat-history`, { revision, sourceRef, entries: batch });
      if (!response.ok) return { status: "retry", stored };
      const counts = object(await response.json());
      const results = [counts?.stored, counts?.duplicate, counts?.older];
      if (!results.every((n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0) ||
          results.reduce((sum, n) => sum + n, 0) !== batch.length) return { status: "retry", stored };
      stored += results[0];
      options.state?.add(receipt, batch.map(row => row.sourceId));
    }
    const older = pending.filter(row => Date.parse(row.observedAt) <= cutoff);
    if (older.length) options.state?.add(receipt, older.map(row => row.sourceId));
    return { status: "sent", stored, ...(accepted.length ? {} : { older: true }) };
  } catch {
    return { status: "retry", stored };
  }
}
