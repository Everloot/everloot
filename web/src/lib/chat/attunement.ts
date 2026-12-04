import { mapHref } from "../map-view";
import { DRAKEFIRE_AMULET_PATH, ONYXIA_ATTUNEMENT_FACTIONS, ONYXIA_ATTUNEMENT_SOURCE, ONYXIA_RAID_LEVEL, ONYXIA_RAID_SIZE,
  ONYXIA_ROUTES, ONYXIA_ROUTE_SOURCE, UPPER_SPIRE_KEY_PATH, onyxiaAttunementHref, onyxiaAttunementQuestion, type OnyxiaFaction } from "../onyxia-attunement";
import type { ChatReply, ChatStep } from "./agent";

const TOOL = "raid_attunement";
const markdownLink = (label: string, href: string) => `[${label}](${href})`;

function startLine(faction: OnyxiaFaction) {
  const start = ONYXIA_ROUTES[faction].start;
  const pin = markdownLink(`${start.position.x}, ${start.position.y}`, mapHref(start.position));
  return `**${faction} · Level ${start.minLevel}+** — Take **${start.quest}** from ${start.giver} in ${start.place} (${pin}).`;
}

export function attunementReply(question: string, previous: ChatStep[]): ChatReply | null {
  const prompt = onyxiaAttunementQuestion(question);
  const followUp = previous.some((step) => step.tool === TOOL)
    ? ONYXIA_ATTUNEMENT_FACTIONS.find((faction) => new RegExp(`^(?:i['’]m |i play |for )?${faction}[?.!]*$`, "i").test(question.trim()))
    : undefined;
  if (!prompt && !followUp) return null;
  const faction = prompt?.faction ?? followUp;
  const page = onyxiaAttunementHref(faction);
  const lines = [
    `Every player entering Onyxia’s Lair needs the ${markdownLink("Drakefire Amulet", DRAKEFIRE_AMULET_PATH)} in their bags. It can stay unequipped. The WoW: Forever raid is level ${ONYXIA_RAID_LEVEL} for ${ONYXIA_RAID_SIZE} players.`,
    "",
  ];
  if (faction) {
    lines.push(startLine(faction), "", ...ONYXIA_ROUTES[faction].steps.map(({ quest, detail, href }, index) =>
      `${index + 1}. ${href ? markdownLink(quest, href) : `**${quest}**`}. ${detail}`));
  } else {
    lines.push(...ONYXIA_ATTUNEMENT_FACTIONS.map((side) => `- ${startLine(side)}`), "", "Which faction are you playing? I can walk you through its route.");
  }
  lines.push("", `Both routes finish with General Drakkisath. Bring someone with the ${markdownLink("Seal of Ascension", UPPER_SPIRE_KEY_PATH)} for Upper Blackrock Spire.`,
    "", markdownLink(faction ? `Open the ${faction} checklist` : "Open the attunement checklist", page));
  const text = lines.join("\n");
  const sources = [ONYXIA_ATTUNEMENT_SOURCE, ONYXIA_ROUTE_SOURCE, ...(faction ? [ONYXIA_ROUTES[faction].start.source] : ONYXIA_ATTUNEMENT_FACTIONS.map((side) => ONYXIA_ROUTES[side].start.source))];
  return { text, model: null, sources, pages: [`https://everloot.app${page}`], steps: [{ tool: TOOL, input: faction ?? "both", chars: text.length }] };
}

export function attunementFollowUps(steps: ChatStep[]) {
  const plan = steps.find((step) => step.tool === TOOL);
  return plan ? ONYXIA_ATTUNEMENT_FACTIONS.filter((faction) => faction !== plan.input)
    .map((faction) => ({ label: `${faction} route`, question: `Onyxia attunement for ${faction}` })) : [];
}
