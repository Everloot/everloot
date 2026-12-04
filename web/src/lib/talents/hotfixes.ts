import type { TalentCatalog, TalentEntry } from "./types";

export const HOTFIX_BUILD = "1.60.1.71139";
export const HOTFIX_REVIEW_DATE = "2026-12-03";
export const HOTFIX_REVIEW_LABEL = "Dec 3, 2026";
export const BALANCE_HOTFIX_LABEL = "Nov 25";
export const BLIZZARD_HOTFIXES = "https://us.forums.blizzard.com/en/wow/t/wow-forever-hotfixes-december-3-2026/2403040";

type EntryUpdate = {
  oldSpellId: number;
  name?: string;
  spellId?: number;
  maxRanks?: number;
  hotfix: NonNullable<TalentEntry["hotfix"]>;
};

type ClassNote = { date: string; text: string };

/** Gameplay changes from Blizzard's posts, kept out of the talent allocation rules. */
export const CLASS_HOTFIX_NOTES: Readonly<Record<string, readonly ClassNote[]>> = {
  druid: [
    { date: "2026-12-01", text: "Feral Charge (Cat) keeps Prowl when the cast fails for pathing or line of sight." },
    { date: "2026-11-25", text: "Balance has Starlight Wrath, Moon and Stars, two ranks of Improved Starfire and Dreamstate in the old Moonfury slot. Eclipse and Moonkin Form gained effects. Genesis now benefits Hurricane and Tranquility as intended." },
  ],
  hunter: [{ date: "2026-11-25", text: "The Summoned Hawks received targeting, dismissal and critical strike fixes." }],
  mage: [{ date: "2026-12-01", text: "Blizzard checks Fingers of Frost once per wave. Clearcasting rolls from Blizzard, the Arcane Blast bonus to Frostfire Bolt and back-to-back Pyroblast’s Heating Up stacks also received fixes." }],
  paladin: [
    { date: "2026-12-03", text: "Eye for an Eye retaliates against the attacker and skips critical heal-over-time ticks. Sanctified Judgements no longer grants excess mana with Benediction." },
    { date: "2026-11-25", text: "Oath of Light lasts 60 minutes. Judgement refresh and Exorcism critical strikes received fixes." },
  ],
  priest: [{ date: "2026-12-01", text: "Shadow Focus affects Mana Burn’s chance to land. Soulstone can resurrect the priest after Spirit of Redemption ends." }],
  rogue: [
    { date: "2026-12-03", text: "Relentless Strikes uses the purchased rank. Preparation resets Shank." },
    { date: "2026-12-01", text: "Hack and Slash reapplies after resurrection in battlegrounds." },
  ],
  shaman: [
    { date: "2026-12-01", text: "Windfury Totem applies its bonus attack power to the attack." },
    { date: "2026-11-25", text: "Chain Lightning consumes Clearcasting when used at five Maelstrom Weapon stacks." },
  ],
  warlock: [
    { date: "2026-12-03", text: "Demon Skin and Demon Armor persist when crossing instance boundaries with Demonic Aegis." },
    { date: "2026-12-01", text: "Demonic Sacrifice persists when logging in with a Demonic Pact pet active. Wrack’s action-bar behavior and Bane of Havoc when a target dies or despawns received fixes." },
  ],
  warrior: [{ date: "2026-11-25", text: "Weaponmaster reapplies after death in battlegrounds." }],
};

// Blizzard's Nov 25 notes and push 114344 in the 71139 US client cache agree.
// TraitNodeEntry 129593 caps definition 134394 at two ranks. The same node for
// definition 134397 now points to Dreamstate (408258). Keep the game's node IDs.
const balance: Readonly<Record<number, EntryUpdate>> = {
  104923: { oldSpellId: 16814, name: "Starlight Wrath", hotfix: { append: true,
    ranks: [0.1, 0.2, 0.3, 0.4, 0.5].map((seconds) => `Also shortens Starfire's cast by ${seconds} sec.`) } },
  104931: { oldSpellId: 16821, name: "Moon and Stars", hotfix: { append: true,
    ranks: [50, 100].map((chance) => `Starfire has a ${chance}% chance to resist pushback from damage.`) } },
  104933: { oldSpellId: 16850, maxRanks: 2, hotfix: {
    ranks: [8, 15].map((chance) => `Starfire has a ${chance}% chance to stun its target.`) } },
  104935: { oldSpellId: 408248, hotfix: { append: true,
    ranks: [7, 13, 20].map((chance) => `Also increases Wrath's critical strike chance by ${chance} percentage points at all times.`) } },
  104936: { oldSpellId: 16896, name: "Dreamstate", spellId: 408258, hotfix: { newSpell: true,
    ranks: [20, 40, 60, 80, 100].map((benefit) => `Casting Innervate on an ally also gives you ${benefit}% of its benefit.`) } },
  104937: { oldSpellId: 24858, hotfix: { append: true,
    ranks: ["In Moonkin Form, your Arcane and Nature spells deal 10% more damage."] } },
};

const frost: Readonly<Record<number, EntryUpdate>> = {
  105764: { oldSpellId: 400647, hotfix: { append: true, sourceDate: "Dec 1", ranks: ["Blizzard rolls for Fingers of Frost once per wave across all targets hit."] } },
};

const updates: Readonly<Record<string, Readonly<Record<number, EntryUpdate>>>> = { druid: balance, mage: frost };

/** Only correct rows that match the client build and the expected spell. */
export function applyTalentHotfixes(catalog: TalentCatalog): TalentCatalog {
  const classUpdates = updates[catalog.classSlug];
  if (catalog.build !== HOTFIX_BUILD || !classUpdates) return catalog;
  return { ...catalog, nodes: catalog.nodes.map((node) => {
    const update = classUpdates[node.id];
    const entry = node.entries[0];
    if (!update || node.kind !== "single" || !entry || (entry.spellId !== update.oldSpellId && entry.spellId !== update.spellId)) return node;
    const previous = (update.name && entry.name !== update.name) || (update.maxRanks && node.maxRanks !== update.maxRanks)
      ? { name: entry.name, maxRanks: node.maxRanks } : entry.hotfix?.previous;
    return {
      ...node, maxRanks: update.maxRanks ?? node.maxRanks,
      entries: [{
        ...entry, name: update.name ?? entry.name, spellId: update.spellId ?? entry.spellId,
        maxRanks: update.maxRanks ?? entry.maxRanks, hotfix: { ...update.hotfix, previous },
      }],
    };
  }) };
}
