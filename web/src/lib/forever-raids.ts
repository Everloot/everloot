// What Blizzard published about the two December 9 raids with no attunement chain: the raid overview (news article
// 24303009, also forum post 30552119) and the launch article (24320506) give the same level, size and location.
// Neither names an attunement for these two, and the weekly reset is Blizzard's current plan for every raid, so both
// stay labelled until players enter. No boss names, loot or lockout length: Blizzard gives none for them yet.
export const RAID_LAUNCH_SOURCE = "https://news.blizzard.com/en-us/article/24320506/world-of-warcraft-forever-raids-go-live-december-9";
export const RAID_OVERVIEW_SOURCE = "https://news.blizzard.com/en-us/article/24303009/world-of-warcraft-forever-raid-overviewlocations-raid-sizes-and-attunement";
/** The news guide with the weekly reset times per region. */
export const RAID_PREP = "/news/wow-forever-raids-dec-9-onyxia-attunement";

export const NO_ATTUNEMENT = "No attunement named by Blizzard";
export const ENTRY_UNVERIFIED = "unverified until players enter";

export interface ForeverRaid {
  name: string;
  /** Matches the name the game files or 3 installs give the instance. */
  catalogName: RegExp;
  level: number;
  players: number;
  location: string;
}

export const FOREVER_RAIDS: readonly ForeverRaid[] = [
  { name: "The Barrow Deeps", catalogName: /^(the )?barrow deeps$/i, level: 60, players: 10,
    location: "Within Mount Hyjal; entrances through Mount Hyjal, Winterspring and Blackmaw Hold" },
  { name: "Hyjal Summit", catalogName: /^hyjal summit$/i, level: 60, players: 20,
    location: "Summit of Mount Hyjal, near the World Tree Nordrassil" },
];

export function foreverRaid(name: string | null): ForeverRaid | undefined {
  return name === null ? undefined : FOREVER_RAIDS.find((r) => r.catalogName.test(name));
}
