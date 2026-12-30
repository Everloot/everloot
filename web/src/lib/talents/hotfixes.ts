import type { TalentCatalog, TalentEntry } from "./types";

export const HOTFIX_BUILD = "1.60.1.71619";
export const HOTFIX_REVIEW_DATE = "2026-12-17";
export const HOTFIX_REVIEW_LABEL = "Dec 17, 2026";
export const BALANCE_HOTFIX_LABEL = "Nov 25";
export const BLIZZARD_HOTFIXES = "https://us.forums.blizzard.com/en/wow/t/wow-forever-hotfixes-december-17-2026/2403040/28";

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
  mage: [
    { date: "2026-12-17", text: "Arcane Wrath now correctly benefits from the Gnome racial Eureka! and the Arcane Subtlety talent. Counterspell now correctly benefits from the Arcane Subtlety talent." },
    { date: "2026-12-14", text: "Winter’s Chill’s chance to apply with Frostbolt depends on that Frostbolt’s cast time compared with the maximum Frostbolt cast time. On average, any rank of Frostbolt reaches 5 stacks as fast as 5 maximum-rank Frostbolts." },
    { date: "2026-12-01", text: "Blizzard checks Fingers of Frost once per wave. Clearcasting rolls from Blizzard, the Arcane Blast bonus to Frostfire Bolt and back-to-back Pyroblast’s Heating Up stacks also received fixes." },
  ],
  paladin: [
    { date: "2026-12-15", text: "Holy Shock’s base healing doubled. Oath of Light costs no mana, and at max level adds 600 to Holy Shock (was 345) and 350 to Flash of Light (was 175). Infusion of Light has no charges and makes Holy Light cast 1 second faster for its full 15 seconds. Illumination refunds 70% of base mana cost (was 50%). Light’s Vigil costs 20% less mana." },
    { date: "2026-12-03", text: "Eye for an Eye retaliates against the attacker and skips critical heal-over-time ticks. Sanctified Judgements no longer grants excess mana with Benediction." },
    { date: "2026-11-25", text: "Oath of Light lasts 60 minutes. Judgement refresh and Exorcism critical strikes received fixes." },
  ],
  priest: [
    { date: "2026-12-15", text: "Penance’s base healing doubled. Soul Warding cuts the mana cost of Power Word: Shield by 60% (was 15%). Power Infusion always applies to the priest as well as the target, and Power Word: Shield benefits from it." },
    { date: "2026-12-01", text: "Shadow Focus affects Mana Burn’s chance to land. Soulstone can resurrect the priest after Spirit of Redemption ends." },
  ],
  rogue: [
    { date: "2026-12-03", text: "Relentless Strikes uses the purchased rank. Preparation resets Shank." },
    { date: "2026-12-01", text: "Hack and Slash reapplies after resurrection in battlegrounds." },
  ],
  shaman: [
    { date: "2026-12-15", text: "Riptide has an 8 second cooldown (was 12), heals once on application, gains 20% of spell power per tick (was 10%) and adds 50% to Chain Heal (was 25%). Purification also cuts the cast time of Healing Wave and Chain Heal by 0.1/0.2/0.3/0.4/0.5 seconds. Tidal Focus cuts the mana cost of healing spells by 2/4/6/8/10% (was 1/2/3/4/5%). Mana Tide Totem grants 25% more mana." },
    { date: "2026-12-01", text: "Windfury Totem applies its bonus attack power to the attack." },
    { date: "2026-11-25", text: "Chain Lightning consumes Clearcasting when used at five Maelstrom Weapon stacks." },
  ],
  warlock: [
    { date: "2026-12-17", text: "Rain of Fire’s channel no longer benefits from Haste." },
    { date: "2026-12-03", text: "Demon Skin and Demon Armor persist when crossing instance boundaries with Demonic Aegis." },
    { date: "2026-12-01", text: "Demonic Sacrifice persists when logging in with a Demonic Pact pet active. Wrack’s action-bar behavior and Bane of Havoc when a target dies or despawns received fixes." },
  ],
  warrior: [
    { date: "2026-12-16", text: "Enrage grants the correct damage increase after a critical strike hits the warrior." },
    { date: "2026-12-15", text: "Mortal Strike deals 150% weapon damage (was 100%). Spearing Strike generates 15 Rage (was a 15 Rage cost), has a 15 second cooldown (was 20) and deals its increased damage to targets with an active physical absorb. Enrage has a 30% chance to add 2/4/6/8/10% physical damage after any damaging attack, and always adds 5/10/15/20/25% after a critical strike, for 12 seconds. Iron Will is a 3-point talent that shortens fears and stuns by 5/10/15% (was 5 points for up to 15%)." },
    { date: "2026-11-25", text: "Weaponmaster reapplies after death in battlegrounds." },
  ],
};

// Build 71309 carries Blizzard's Nov 25 Balance changes in its own files: the names Starlight Wrath and Moon and
// Stars, two ranks of Improved Starfire, Dreamstate (408258) in the former Moonfury node, and the Eclipse and Moonkin
// Form text (checked against the 71309 Spell rows; the 71139 overlay that carried them is in the history). What stays
// is the name each node had before the hotfix, so an armory snapshot taken before Nov 25 still finds its node.
const balance: Readonly<Record<number, EntryUpdate>> = {
  104923: { oldSpellId: 16814, hotfix: { ranks: [], previous: { name: "Improved Wrath", maxRanks: 5 } } },
  104931: { oldSpellId: 16821, hotfix: { ranks: [], previous: { name: "Improved Moonfire", maxRanks: 2 } } },
  104933: { oldSpellId: 16850, hotfix: { ranks: [], previous: { name: "Improved Starfire", maxRanks: 5 } } },
  104936: { oldSpellId: 408258, hotfix: { ranks: [], previous: { name: "Moonfury", maxRanks: 5 } } },
};

// Not in the 71309, 71346 or 71619 files: Blizzard's Dec 1 note on how Fingers of Frost rolls.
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
        maxRanks: update.maxRanks ?? entry.maxRanks, hotfix: { ...update.hotfix, previous: previous ?? update.hotfix.previous },
      }],
    };
  }) };
}
