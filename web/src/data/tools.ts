// Single source of truth for the tool catalog.
// Add a new tool here and it automatically appears in nav + landing page cards.

export type ToolStatus = "live" | "collecting" | "coming-soon";

/** Lookup holds live data, Tools the planners, Guides static reference, Profile the player's own pages. */
export const TOOL_GROUP_TITLES = ["Lookup", "Tools", "Guides", "Profile"] as const;
export type ToolGroup = (typeof TOOL_GROUP_TITLES)[number];

export interface Tool {
  slug: string;
  group?: ToolGroup; // The header menu it sits in, in catalogue order. None: it is a top bar item of its own (Database, Chat).
  line: string;
  private?: boolean; // Device-only lists stay out of the sitemap and search.
  /** Hidden until polished: the route still answers, but no menu, card, sitemap, search or llms.txt list links it. */
  hidden?: true;
  href?: string;
  title: string;
  shortTitle: string;
  tagline: string;
  description: string;
  status: ToolStatus;
  keywords: string[]; // for <meta>
}

export const tools: Tool[] = [
  {
    slug: "census",
    group: "Lookup",
    line: "Races, classes and levels, counted from players who turned the census on.",
    href: "/census",
    title: "Census",
    shortTitle: "Census",
    tagline: "Races, classes and levels, counted from players who turned the census on.",
    description: "Races, classes and levels, counted from players who turned the census on.",
    status: "collecting",
    keywords: [],
  },
  {
    slug: "rankings",
    group: "Lookup",
    line: "WoW: Forever week by week, from players who turned the census on.",
    href: "/rankings",
    title: "Rankings",
    shortTitle: "Rankings",
    tagline: "WoW: Forever week by week, from players who turned the census on.",
    description: "WoW: Forever week by week, from players who turned the census on.",
    status: "collecting",
    keywords: [],
  },
  {
    slug: "guild-tracker",
    group: "Lookup",
    line: "Roster, progression, loot and item level for a guild, from officer uploads.",
    href: "/tools/guild-board",
    title: "Guild board",
    shortTitle: "Guild board",
    tagline: "Roster, progression, loot and item level for a guild, from officer uploads.",
    description:
      "Raid progression, roster, loot, and item level for WoW: Forever guilds from authorized officer uploads. A figure is public when two uploads agree. A combined guild score is not available.",
    status: "collecting",
    keywords: [
      "wow forever guild tracker",
      "wow forever guild progression",
      "forever guild rankings",
      "guild progression",
    ],
  },
  {
    slug: "auctions",
    group: "Lookup",
    line: "Auction House prices by realm, from player scans. A price shows once 3 reporters agree, or from Everloot's own scans.",
    href: "/tools/auctions",
    title: "Auction House",
    shortTitle: "Auction House",
    tagline: "Auction House prices by realm, from player scans. A price shows once 3 reporters agree, or from Everloot's own scans.",
    description: "Auction House prices by realm, from player scans. A price shows once 3 reporters agree, or from Everloot's own scans.",
    status: "collecting",
    keywords: [],
  },
  {
    slug: "bags",
    group: "Lookup",
    hidden: true,
    line: "The cheapest bag of each size on your auction house, and what each added slot costs. Slot counts from the game files, prices from player scans.",
    href: "/tools/bags",
    title: "Bag upgrades",
    shortTitle: "Bag upgrades",
    tagline: "The cheapest bag of each size on your auction house, and what each added slot costs.",
    description: "The cheapest bag of each size on your auction house, and what each added slot costs. Slot counts from the game files, prices from player scans.",
    status: "collecting",
    keywords: [],
  },
  {
    slug: "disenchanting",
    group: "Lookup",
    line: "What disenchanting gives by item level band, from recorded disenchants, its value on your auction house, and the items worth buying to disenchant.",
    href: "/tools/disenchanting",
    title: "Disenchanting",
    shortTitle: "Disenchanting",
    tagline: "What disenchanting gives by item level band, and the items worth buying to disenchant on your auction house.",
    description: "What disenchanting gives by item level band, from recorded disenchants, its value on your auction house, and the items worth buying to disenchant.",
    status: "collecting",
    keywords: [],
  },
  {
    slug: "addons",
    group: "Lookup",
    line: "Addons made for WoW: Forever, ranked by GitHub stars.",
    href: "/addons",
    title: "Addons",
    shortTitle: "Addons",
    tagline: "Addons made for WoW: Forever, ranked by GitHub stars.",
    description: "Addons made for WoW: Forever, ranked by GitHub stars.",
    status: "live",
    keywords: [],
  },
  {
    slug: "database",
    line: "Browse uploaded observations and agreed facts.",
    href: "/database",
    title: "Forever Database",
    shortTitle: "Database",
    tagline: "Browse uploaded observations and agreed facts.",
    description:
      "Loot-window observations, NPC sightings, quests and vendors from addon uploads. Install counts are not proof of independent players; observations are not kill-based drop probabilities.",
    status: "collecting",
    keywords: [
      "wow forever database",
      "wow forever drop rates",
      "wow forever items",
      "wow forever quests",
    ],
  },
  {
    slug: "raid",
    group: "Tools",
    line: "Fill a 10, 20 or 40 player raid and see which buffs and debuffs it covers.",
    title: "Raid Group Builder",
    shortTitle: "Raid builder",
    tagline: "Plan a raid and see which buffs it covers.",
    description:
      "Fill a 10, 20 or 40 player raid with classes and talent trees, and see which buffs and debuffs each group and the raid gets. Rules are stamped with a game build and marked unconfirmed. The plan lives in the link.",
    status: "live",
    keywords: ["wow forever raid composition", "raid builder", "raid buffs", "wow forever raid planner"],
  },
  {
    slug: "talents",
    group: "Tools",
    line: "Plan a talent build for any class and share it with its game build attached.",
    title: "Talent Calculator",
    shortTitle: "Talent calculator",
    tagline: "Plan a build, share it with its game build attached.",
    description:
      "Plan WoW: Forever talents for any class: point rules, two talent sets, undo and reset, and a share link that names the game build. Trees and rules are unconfirmed, read from build 1.60.1.",
    status: "live",
    keywords: [
      "wow forever talent calculator",
      "wow forever talents",
      "wow forever builds",
      "talent tree planner",
    ],
  },
  {
    slug: "item-compare",
    group: "Tools",
    line: "Compare two item tooltips, slots and the stats players have confirmed.",
    title: "WoW Forever Item Compare",
    shortTitle: "Compare items",
    tagline: "Compare two items side by side.",
    description: "Compare the tooltips, slots, item levels and confirmed stats of two WoW: Forever items.",
    status: "live",
    keywords: ["wow forever item compare", "compare gear"],
  },
  {
    slug: "professions",
    group: "Tools",
    line: "Plan crafting levels and your shopping list, or find gathering zones and trainers.",
    title: "WoW Forever Profession Guides",
    shortTitle: "Profession guides",
    tagline: "Crafting routes, shopping lists and gathering zones.",
    description:
      "Level your WoW: Forever professions with crafting routes, shopping lists, gathering zones and trainers.",
    status: "collecting",
    keywords: [
      "wow forever professions",
      "wow forever profession leveling",
      "forever profession perks",
    ],
  },
  {
    slug: "delivery-cost",
    group: "Tools",
    line: "Compare the material bundles for a Waylaid Crate or a Craftsman's Writ, and see what the delivery costs after its reward.",
    href: "/tools/professions/delivery-cost",
    title: "Delivery cost",
    shortTitle: "Delivery cost",
    tagline: "Compare the material bundles for a Waylaid Crate or a Craftsman's Writ, and see what the delivery costs after its reward.",
    description: "Compare the material bundles for a Waylaid Crate or a Craftsman's Writ, and see what the delivery costs after its reward.",
    status: "live",
    keywords: ["wow forever waylaid crate", "wow forever craftsman's writ"],
  },
  {
    slug: "farming-routes",
    group: "Tools",
    line: "Compare mob farms by observed loot and Auction House prices.",
    title: "Forever Farming",
    shortTitle: "Farming",
    tagline: "Compare mob farms on your auction house.",
    description:
      "Rank open-world mob farms from Forever loot observations and community auction prices. Gathering is on the profession pages, and dungeons have their own list.",
    status: "collecting",
    keywords: [
      "wow forever farming",
      "wow forever gold farm",
      "wow forever routes",
    ],
  },
  {
    slug: "legacy",
    group: "Tools",
    line: "Plan and share Legacy ranks, and read the prerequisites and spend gates from the game files.",
    href: "/tools/legacy",
    title: "Legacy perks",
    shortTitle: "Legacy perks",
    tagline: "Plan and share Legacy ranks across the three WoW: Forever perk trees.",
    description: "Plan and share Legacy ranks across the three WoW: Forever perk trees, with sourced prerequisites and clearly labeled estimates.",
    status: "live",
    keywords: [],
  },
  {
    slug: "chat",
    line: "Ask a question in plain words. Your own AI model looks it up in Everloot's data and names the sources.",
    href: "/chat",
    title: "Chat",
    shortTitle: "Chat",
    tagline: "Ask a question in plain words. Your own AI model looks it up in Everloot's data and names the sources.",
    description: "Ask a question in plain words. Your own AI model looks it up in Everloot's data and names the sources.",
    status: "live",
    keywords: [],
  },
  {
    slug: "gold-ledger",
    group: "Profile",
    line: "Lifetime gold across linked characters, with a local view of balances, income and spending.",
    href: "/tools/gold-ledger",
    title: "Gold ledger",
    shortTitle: "Gold ledger",
    tagline: "Lifetime gold across linked characters, with a local view of balances, income and spending.",
    description: "Lifetime gold across linked characters, with a local view of balances, income and spending.",
    status: "live",
    keywords: [],
  },
  {
    slug: "builds",
    group: "Profile",
    line: "Talent plans kept by name in this browser, with a backup to restore them. No account needed, and nothing is uploaded.",
    private: true,
    href: "/tools/builds",
    title: "Plans on this device",
    shortTitle: "Plans on this device",
    tagline: "Talent plans kept by name in this browser, with a backup to restore them. No account needed, and nothing is uploaded.",
    description: "Talent plans kept by name in this browser, with a backup to restore them. No account needed, and nothing is uploaded.",
    status: "live",
    keywords: [],
  },
  {
    slug: "alts",
    group: "Profile",
    line: "Your characters kept in this browser, with their realm, class, level, professions, notes and plans. Add them by hand or from your Everloot.lua. No account needed, and nothing is uploaded.",
    private: true,
    href: "/tools/alts",
    title: "Alts on this device",
    shortTitle: "Alts on this device",
    tagline: "Your characters kept in this browser, with their realm, class, level, professions, notes and plans. Add them by hand or from your Everloot.lua. No account needed, and nothing is uploaded.",
    description: "Your characters kept in this browser, with their realm, class, level, professions, notes and plans. Add them by hand or from your Everloot.lua. No account needed, and nothing is uploaded.",
    status: "live",
    keywords: [],
  },
  {
    slug: "completionist",
    group: "Profile",
    hidden: true,
    line: "Owned and missing in a collection, and what a character has done in achievements, reputation, titles and quest chains.",
    href: "/tools/collections",
    title: "Collections",
    shortTitle: "Collections",
    tagline: "Owned and missing in a collection, and what a character has done in achievements, reputation, titles and quest chains.",
    description:
      "Owned versus missing in a collection, and per character what is done and closest to done in achievements, reputation, titles and quest chains. A list appears when 3 installs agree. Owned is one install's upload. Not a Battle.net profile.",
    status: "collecting",
    keywords: [
      "wow completionist",
      "mount tracker",
      "pet collection",
      "achievement tracker",
      "reputation tracker",
    ],
  },
  {
    slug: "upload",
    group: "Profile",
    hidden: true,
    line: "Upload what the Everloot addon recorded. You preview everything before it is sent.",
    href: "/upload",
    title: "Upload Addon Data",
    shortTitle: "Upload a save file",
    tagline: "Send addon records with explicit sharing choices.",
    description: "Upload Everloot addon files. Public observations require corroboration; named sharing requires a reviewed grant.",
    status: "live",
    keywords: ["everloot upload", "wow forever addon"],
  },
];

export const toolHref = (tool: Tool): string => tool.href ?? `/tools/${tool.slug}`;

export const getTool = (slug: string): Tool | undefined =>
  tools.find((t) => t.slug === slug);

export const liveTools = () => tools.filter((t) => t.status === "live");

/** The catalogue tools a visitor can find: everything but the ones hidden until polished. */
export const shownTools = () => tools.filter((t) => !t.hidden);

/** The catalogue's links in each header menu, in catalogue order. The header and home page share these groups. */
export const TOOL_GROUPS = TOOL_GROUP_TITLES.map((title) => ({
  title,
  links: shownTools().filter((tool) => tool.group === title).map((tool) => ({ label: tool.shortTitle, href: toolHref(tool) })),
}));

/** One plain line per Tools menu link, for /tools and /about. */
export const TOOL_LINES: Record<string, string> = {
  ...Object.fromEntries(tools.map((tool) => [toolHref(tool), tool.line])),
  "/rankings#guilds": "Find a guild by name; guilds by gear and by progression.",
};

/** The Tools menu with the guild switch applied: with EVERLOOT_GUILDS on, "Guild board" becomes "Guilds", their home on /rankings. */
export function toolGroups(guilds: boolean): typeof TOOL_GROUPS {
  if (!guilds) return TOOL_GROUPS;
  return TOOL_GROUPS.map((g) => ({ ...g, links: g.links.map((l) => (l.href === "/tools/guild-board" ? { label: "Guilds", href: "/rankings#guilds" } : l)) }));
}
