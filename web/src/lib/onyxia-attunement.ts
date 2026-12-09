export const ONYXIA_RAID_ID = 249;
export const ONYXIA_RAID_PATH = "/database/instances/249-onyxia-s-lair";
export const ONYXIA_RAID_LEVEL = 60;
export const ONYXIA_RAID_SIZE = 40;
export const ONYXIA_ENTRY_CHECKLIST = `Onyxia’s Lair is a level ${ONYXIA_RAID_LEVEL} raid. Carry the Drakefire Amulet in your bags to enter.`;
export const ONYXIA_ATTUNEMENT_SOURCE = "https://news.blizzard.com/en-us/article/24320506/world-of-warcraft-forever-raids-go-live-december-9";
export const ONYXIA_ROUTE_SOURCE = "https://www.wowhead.com/forever/guide/raids/onyxias-lair-attunement-guide";
export const ONYXIA_CHARACTER_CHECK = "I’d need a current character check to confirm whether you’re ready.";
export const DRAKEFIRE_AMULET_PATH = "/database/items/16309";
export const UPPER_SPIRE_KEY_PATH = "/database/items/12344";
export const ONYXIA_ATTUNEMENT_FACTIONS = ["Alliance", "Horde"] as const;
export type OnyxiaFaction = (typeof ONYXIA_ATTUNEMENT_FACTIONS)[number];

type Step = { quest: string; detail: string; href?: string };
type Route = {
  start: { quest: string; giver: string; place: string; minLevel: number; position: { mapId: number; x: number; y: number }; source: string };
  steps: readonly Step[];
};

const SPIRE = "/database/instances/229-blackrock-spire";
const DEPTHS = "/database/instances/230-blackrock-depths";
const FINAL_BOSS = "/database/bosses/3069-general-drakkisath";

// WoW: Forever launch guide, December 3, 2026. Grouped by where the player needs to go next.
export const ONYXIA_ROUTES: Record<OnyxiaFaction, Route> = {
  Alliance: {
    start: { quest: "Dragonkin Menace", giver: "Helendis Riverhorn", place: "Morgan’s Vigil, Burning Steppes", minLevel: 48,
      position: { mapId: 1428, x: 85.8, y: 69 }, source: "https://bindonforever.com/quest/4182" },
    steps: [
      { quest: "The True Masters", detail: "Follow the six quests with this name until Marshal Maxwell sends you to find Marshal Windsor." },
      { quest: "Marshal Windsor and Abandoned Hope", detail: "Speak to Windsor in his cell in Blackrock Depths, then report back to Maxwell at Morgan’s Vigil.", href: DEPTHS },
      { quest: "A Crumpled Up Note", detail: "After turning in Abandoned Hope, go back to Blackrock Depths and loot the note from an Anvilrage dwarf. Take it to Windsor." },
      { quest: "A Shred of Hope and Jail Break!", detail: "Recover Windsor’s information from Golem Lord Argelmach and General Angerforge. Get your group onto the escort step before starting it. Then escort Windsor out and return to Maxwell." },
      { quest: "Stormwind Rendezvous and The Great Masquerade", detail: "Meet Squire Rowe at the Stormwind gates to call Windsor, then follow Windsor through the city with a group." },
      { quest: "The Dragon’s Eye and Drakefire Amulet", detail: "From Bolvar, go to Haleh in Winterspring. Step on the rune inside Mazthoril to reach her. Defeat General Drakkisath in Upper Blackrock Spire, then take the Blood of the Black Dragon Champion back to Haleh.", href: FINAL_BOSS },
    ],
  },
  Horde: {
    start: { quest: "Blood and Thunder", giver: "Warlord Goretooth", place: "Kargath, Badlands", minLevel: 55,
      position: { mapId: 1418, x: 5.8, y: 47.5 }, source: "https://bindonforever.com/quest/98325" },
    steps: [
      { quest: "Warlord’s Command", detail: "Kill Highlord Omokk, War Master Voone and Overlord Wyrmthalak in Lower Blackrock Spire and pick up the Important Blackrock Documents. Return to Goretooth, then speak to Eitrigg and Thrall in Orgrimmar.", href: SPIRE },
      { quest: "For the Horde!", detail: "Defeat Warchief Rend Blackhand in Upper Blackrock Spire and bring his head to Thrall.", href: "/database/bosses/3063-warchief-rend-blackhand" },
      { quest: "The Champion of the Horde and The Testament of Rexxar", detail: "After hearing Thrall out in What the Wind Carries, find Rexxar on the roads of Desolace. Deliver his testament to Myranda the Hag in Western Plaguelands." },
      { quest: "Oculus Illusions and Emberstrife", detail: "Gather 20 Black Dragonspawn Eyes in Upper Blackrock Spire for Myranda. Use her disguise amulet inside Emberstrife’s Den in southern Dustwallow Marsh." },
      { quest: "The Test of Skulls", detail: "Start with Scryer in Winterspring, Chronalis in Tanaris and Somnus in Swamp of Sorrows. Hand in those three skulls to unlock Axtroz in Wetlands. Take the dull amulet back to Rexxar for Ascension…" },
      { quest: "Blood of the Black Dragon Champion", detail: "Defeat General Drakkisath in Upper Blackrock Spire for his blood. Return to Rexxar for the completed amulet.", href: FINAL_BOSS },
    ],
  },
};

export function onyxiaAttunementHref(faction?: OnyxiaFaction) {
  return `${ONYXIA_RAID_PATH}#attunement${faction ? `-${faction.toLowerCase()}` : ""}`;
}

export function onyxiaAttunementQuestion(question: string): { faction?: OnyxiaFaction; readiness?: true } | null {
  const q = question.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  if (/\b(?:classic era|retail|hardcore|anniversary)\b/.test(q)) return null;
  const raid = /\b(?:ony|onys|onyxia|onyxias)\b/.test(q);
  const readiness = raid && /\b(?:ready|readiness)\b/.test(q);
  const attune = /\b(?:attu(?:n(?:e|t)?|t)ments?|attun(?:e|ed|ing))\b/.test(q);
  const access = /\b(?:enter|unlock|access|attunement|raid preparation)\b/.test(q);
  const amulet = /\b(?:drakefire|dragonfire) amulet\b/.test(q) && /\b(?:get|obtain|earn|quest|chain|need|equip|wear|carry)\b/.test(q);
  if (!amulet && !readiness && !(raid && (attune || access))) return null;
  const words = q.split(" ");
  const factions = ONYXIA_ATTUNEMENT_FACTIONS.filter((faction) => words.includes(faction.toLowerCase()));
  return { ...(factions.length === 1 ? { faction: factions[0] } : {}), ...(readiness ? { readiness: true } : {}) };
}
