import { validPlayerName } from "@everloot/protocol";
import { z } from "zod";
import { validId } from "./saved-builds";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const timestamp = z.string().datetime({ offset: true });
const observedAt = timestamp.regex(/T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/);
const revision = z.number().int().min(1).max(2_147_483_647);
const total = z.number().int().min(0).max(1_000_000_000_000);
const count = z.number().int().min(0).max(1_000_000);
const gameId = z.number().int().min(1).max(2_000_000_000);

const spell = z.strictObject({
  spellId: z.number().int().min(0).max(2_000_000_000),
  damage: total,
  healing: total,
  casts: count,
  interrupts: count,
  dispels: count,
});

const entry = z.strictObject({
  sourceId: digest,
  kind: z.enum(["boss", "arena", "world-pvp-kill"]),
  observedAt,
  mapId: z.number().int().min(0).max(2_000_000_000).nullish(),
  encounterId: gameId.nullish(),
  elapsedMs: z.number().int().min(0).max(86_400_000).nullish(),
  outcome: z.enum(["success", "failure", "win", "loss", "unknown"]).optional(),
  damage: total.nullish(),
  healing: total.nullish(),
  damageTaken: total.nullish(),
  casts: count.optional(),
  interrupts: count.optional(),
  dispels: count.optional(),
  deaths: count.optional(),
  killingBlows: count.optional(),
  spells: z.array(spell).max(50).refine((spells) => new Set(spells.map(({ spellId }) => spellId)).size === spells.length).optional(),
});

const sourceRef = z.strictObject({
  installId: z.string().min(8).max(64),
  characterKey: z.string().regex(/^[0-9a-f]{8}$/),
});

export const combatHistoryIdentity = sourceRef.extend({
  name: z.string().refine(validPlayerName),
  realm: z.string().trim().min(2).max(40),
});

export const combatHistoryAppend = z.strictObject({
  revision,
  sourceRef,
  entries: z.array(entry).min(1).max(25),
});

export const combatHistoryChange = z.strictObject({
  enabled: z.boolean().optional(),
  clear: z.boolean().optional(),
}).refine(({ enabled, clear }) => enabled !== undefined || clear === true);

export const combatHistoryState = z.strictObject({
  enabled: z.boolean(),
  revision,
  acceptAfter: timestamp.nullable(),
});

export const combatHistoryPreflight = combatHistoryState.extend({ linkId: z.string().refine(validId) });
export const COMBAT_HISTORY_PAGE_SIZE = 25;
export const combatHistoryRows = combatHistoryState.extend({ entries: z.array(entry).max(COMBAT_HISTORY_PAGE_SIZE + 1) });
export const combatHistoryReceipt = z.strictObject({ stored: count.max(25), duplicate: count.max(25), older: count.max(25) });

export type CombatHistoryEntry = z.infer<typeof entry>;
export type CombatHistoryIdentity = z.infer<typeof combatHistoryIdentity>;
export type CombatHistoryAppend = z.infer<typeof combatHistoryAppend>;
export type CombatHistoryChange = z.infer<typeof combatHistoryChange>;

const cursor = entry.pick({ observedAt: true, sourceId: true });
export type CombatHistoryCursor = z.infer<typeof cursor>;

export function encodeCombatHistoryCursor({ observedAt, sourceId }: CombatHistoryCursor): string {
  return Buffer.from(JSON.stringify({ observedAt, sourceId })).toString("base64url");
}

export function decodeCombatHistoryCursor(value: string): CombatHistoryCursor | null {
  if (value.length > 200 || !/^[a-zA-Z0-9_-]+$/.test(value)) return null;
  try {
    const parsed = cursor.safeParse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    return parsed.success && encodeCombatHistoryCursor(parsed.data) === value ? parsed.data : null;
  } catch {
    return null;
  }
}

export function combatHistoryTimesCurrent(entries: CombatHistoryEntry[], now = Date.now()): boolean {
  return entries.every(({ observedAt }) => {
    const at = Date.parse(observedAt);
    return at >= Date.UTC(2004, 0, 1) && at <= now;
  });
}
