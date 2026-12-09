import { MAX_QUESTS, type ProfileDetails } from "@kb/armory/details";

export interface AttunementStep {
  id: number;
  name: string;
  phase: "before" | "inside" | "after";
  location?: string;
  instruction?: string;
  allOf?: readonly number[];
  anyOf?: readonly number[];
  prerequisitesUnverified?: boolean;
  minLevel?: number;
  questLevel?: number;
  action?: string;
  coords?: readonly number[];
  mapId?: number;
  npc?: string;
}

interface AttunementRoute {
  faction: "Alliance" | "Horde" | "Both";
  start?: { minLevel?: number; requires?: readonly number[] };
  finish?: readonly number[];
  steps: readonly AttunementStep[];
}

export interface AttunementChain {
  id: string;
  name: string;
  /** `class`: a class quest chain (a mount, a weapon); the addon shows it, the Armory leaves it out. */
  kind: "raid" | "dungeon" | "class";
  instanceId?: number;
  opensAt?: number;
  entryItem?: { id: number; name: string };
  unlocks?: string;
  start?: { minLevel?: number; class?: string; faction?: string; requires?: readonly number[] };
  sources?: readonly string[];
  routes: readonly AttunementRoute[];
}

export type AttunementStepState = "complete" | "next" | "blocked" | "unknown";

/** The Armory can confirm completed quest IDs. A full, bounded response may omit some completed quests. */
export function evaluateAttunement(
  chain: AttunementChain,
  faction: string,
  quests: ProfileDetails["quests"],
  now: number,
  level?: number,
) {
  const route = chain.routes.find((r) => r.faction === faction) ?? chain.routes.find((r) => r.faction === "Both");
  const completed = new Set(quests?.completed);
  const maybeTruncated = quests?.partial === true || (quests?.completed.length ?? 0) >= MAX_QUESTS;
  const finish = route?.finish ?? route?.steps.map((step) => step.id) ?? [];
  const stateOf = (step: AttunementStep): AttunementStepState => {
    if (completed.has(step.id)) return "complete";
    if (step.minLevel !== undefined) {
      if (level === undefined) return "unknown";
      if (level < step.minLevel) return "blocked";
    }
    if (!quests || maybeTruncated || step.prerequisitesUnverified) return "unknown";
    const allMet = step.allOf?.every((id) => completed.has(id)) ?? true;
    const anyMet = step.anyOf?.some((id) => completed.has(id)) ?? true;
    return allMet && anyMet ? "next" : "blocked";
  };
  return {
    route,
    asOf: quests?.asOf,
    maybeTruncated,
    complete: finish.length > 0 && finish.every((id) => completed.has(id)),
    upcoming: chain.opensAt !== undefined && now < chain.opensAt,
    steps: route?.steps.map((step) => ({ step, state: stateOf(step) })) ?? [],
  };
}
