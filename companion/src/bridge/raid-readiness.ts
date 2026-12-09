import catalog from "../../../addon/data/attunements.json";
import type { AttunementStep } from "../../../web/src/lib/attunements";
import { ONYXIA_RAID_LEVEL, onyxiaAttunementHref, type OnyxiaFaction } from "../../../web/src/lib/onyxia-attunement";
import type { Ask } from "./asks";

const onyxia = catalog.find((chain) => chain.id === "onyxia");
const MAX_CAPTURE_AGE_MS = 30 * 60_000;

export interface OnyxiaObservation {
  entry: "carried" | "equipped" | "missing" | "unknown";
  faction?: OnyxiaFaction;
  complete?: boolean;
  questId?: number;
  active?: boolean;
}

export function readOnyxiaObservation(value: unknown): OnyxiaObservation | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { entry, faction, complete, questId, active } = value as Record<string, unknown>;
  if (entry !== "carried" && entry !== "equipped" && entry !== "missing" && entry !== "unknown") return undefined;
  return {
    entry,
    faction: faction === "Alliance" || faction === "Horde" ? faction : undefined,
    complete: typeof complete === "boolean" ? complete : undefined,
    questId: typeof questId === "number" && Number.isSafeInteger(questId) && questId > 0 ? questId : undefined,
    active: active === true,
  };
}

const entryText: Record<OnyxiaObservation["entry"], string> = {
  carried: "Your Drakefire Amulet was in your bags at this check.",
  equipped: "Your Drakefire Amulet was equipped at this check. Carry it in your bags for entry.",
  missing: "Your Drakefire Amulet was missing from the bags checked.",
  unknown: "Everloot could not check your bags for the Drakefire Amulet.",
};

export function isOnyxiaReadinessQuestion(question: string): boolean {
  const words = question.toLowerCase().replace(/['’]/g, "").replace(/[^a-z]+/g, " ");
  return /\bonyxias?\b/.test(words) && /\b(?:ready|readiness|enter|get into|attun[a-z]*|unlock|access)\b/.test(words)
    && !/\b(?:classic era|retail|hardcore|anniversary)\b/.test(words);
}

export function answerOnyxiaReadiness(
  ask: Pick<Ask, "question" | "askedAt" | "onyxia" | "player">,
  now: Date,
): { answer: string; source: string; guide: string; capturedAt?: string; questHref?: string } | undefined {
  const observation = ask.onyxia;
  if (!observation || !onyxia || !isOnyxiaReadinessQuestion(ask.question)) return undefined;
  const words = ask.question.toLowerCase();
  const faction = observation.faction;
  if ((/\balliance\b/.test(words) && faction !== "Alliance") || (/\bhorde\b/.test(words) && faction !== "Horde")) return undefined;

  const capturedAt = Date.parse(ask.askedAt);
  const age = now.getTime() - capturedAt;
  const guide = `https://everloot.app${onyxiaAttunementHref(faction)}`;
  if (!(age >= 0 && age <= MAX_CAPTURE_AGE_MS)) {
    return { answer: "There is no recent Onyxia check for this question. Ask again in game for a fresh check.", source: guide, guide };
  }

  const lines = [entryText[observation.entry]];
  if (ask.player?.level !== undefined && ask.player.level < ONYXIA_RAID_LEVEL) {
    lines.push(`Onyxia’s Lair is a level ${ONYXIA_RAID_LEVEL} raid. Your character was level ${ask.player.level}.`);
  }
  if (onyxia.opensAt && now.getTime() < onyxia.opensAt * 1000) {
    lines.push(`The raid is scheduled to open ${new Date(onyxia.opensAt * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC.`);
  }
  let questHref: string | undefined;
  if (observation.entry === "missing" || observation.entry === "unknown") {
    const quest: Pick<AttunementStep, "name" | "coords" | "location" | "npc"> | undefined =
      onyxia.routes.find((route) => route.faction === faction)?.steps.find((step) => step.id === observation.questId);
    if (quest && !observation.complete) {
      const coords = quest.coords?.length === 2 ? ` (${quest.coords.join(", ")})` : "";
      const place = quest.location ? ` in ${quest.location}${coords}` : "";
      const npc = quest.npc ? ` with ${quest.npc}` : "";
      lines.push(`${observation.active ? "In progress" : "Next quest"}: ${quest.name}${npc}${place}.`);
      questHref = `https://everloot.app/database/quests/${observation.questId}`;
    } else if (observation.complete) {
      lines.push("Your attunement was complete. Check for the amulet before heading to the raid.");
    } else {
      lines.push("Open Attunements in Everloot to check the route and its waypoints.");
    }
  }
  const captured = new Date(capturedAt).toISOString();
  return { answer: lines.join(" "), source: `Your addon, ${captured} · ${guide}`, guide, capturedAt: captured, questHref };
}
