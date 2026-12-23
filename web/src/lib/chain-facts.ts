import { npcPage, npcZonesOf, questPage, type WorldFacts } from "@kb/world-pages";
import { zoneByMapId } from "./zones";

/**
 * What the world rollup says of a quest chain, each part only from what three installs agree on: the lowest and highest
 * agreed quest level, the agreed giver of the first quest, and the zone where three installs placed that giver.
 * Nothing is read from a quest's title or guessed from a neighbour.
 */
export interface ChainFacts {
  levels: { min: number; max: number } | null;
  startNpcId: number | null;
  zone: { mapId: number; name: string } | null;
}

export const NO_CHAIN_FACTS: ChainFacts = { levels: null, startNpcId: null, zone: null };

export function chainFacts(questIds: readonly number[], facts: (WorldFacts & { unreachable?: boolean }) | null): ChainFacts {
  if (!facts || facts.unreachable || questIds.length === 0) return NO_CHAIN_FACTS;
  const levels = questIds.flatMap((id) => {
    const level = questPage(id, facts).level;
    return level === null ? [] : [level];
  });
  const startNpcId = questPage(questIds[0]!, facts).giverNpcId;
  const pin = startNpcId === null ? undefined : npcPage(startNpcId, facts).pins.find((p) => zoneByMapId(p.mapId));
  const zone = pin ? zoneByMapId(pin.mapId)! : undefined;
  return {
    levels: levels.length ? { min: Math.min(...levels), max: Math.max(...levels) } : null,
    startNpcId,
    zone: zone ? { mapId: zone.mapId, name: zone.name } : null,
  };
}

/** The agreed levels and start of many chains at once, for the chain list: each quest's reports are found once, not per chain. */
export function chainListFacts(chains: readonly { questLineId: number; questIds: readonly number[] }[], facts: (WorldFacts & { unreachable?: boolean }) | null): Map<number, Pick<ChainFacts, "levels" | "startNpcId">> {
  if (!facts || facts.unreachable) return new Map();
  const byQuest = new Map<number, WorldFacts["quests"]>();
  for (const row of facts.quests) {
    const rows = byQuest.get(row.questId);
    if (rows) rows.push(row); else byQuest.set(row.questId, [row]);
  }
  const zones = npcZonesOf(facts);
  const page = (id: number) => (byQuest.has(id) ? questPage(id, { ...facts, quests: byQuest.get(id)! }, zones) : null);
  return new Map(chains.map(({ questLineId, questIds }) => {
    const pages = questIds.map(page);
    const levels = pages.flatMap((p) => p?.level ?? []);
    return [questLineId, { levels: levels.length ? { min: Math.min(...levels), max: Math.max(...levels) } : null, startNpcId: pages[0]?.giverNpcId ?? null }];
  }));
}

/** "10–14", or "12" when the chain's agreed quests share one level. */
export const levelRange = (levels: { min: number; max: number }) => (levels.min === levels.max ? String(levels.min) : `${levels.min}–${levels.max}`);
