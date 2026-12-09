import type { Crumb } from "./jsonld";
import { CLASSES } from "@/design/tokens";
import { DISENCHANT_OR_SELL_HREF, DISENCHANT_OR_SELL_TITLE } from "@/app/guides/disenchant-or-sell/review";

/**
 * Where a page sits, for the visible breadcrumb and its BreadcrumbList. /tools is the index of the menu, but a
 * tool's trail still goes from Home straight to the tool. Pages without an entry have no breadcrumb.
 */
const NAMES: Record<string, string> = {
  "/blizzard-auctions": "Blizzard auction house data",
  "/database/objects": "Objects",
  "/database/items": "Items",
  "/guides": "Guides",
  [DISENCHANT_OR_SELL_HREF]: DISENCHANT_OR_SELL_TITLE,
  "/guilds": "Guilds",
  "/classes": "Classes",
  "/classes/choose": "Class chooser",
  "/classes/group": "Group",
  "/players": "Players",
  "/players/opt-out": "Hide a character",
  "/guilds/hide": "Hide a guild",
  "/chat": "Ask Everloot",
  "/addon": "Get the addon",
  "/methodology": "How we count",
  "/account": "Account",
  "/settings": "Settings",
  "/me": "My builds",
  "/armory": "Armory",
  "/armory/hide": "Hide a character",
  "/armory/submit": "Add a character",
  "/showcase/character": "Sample character",
  "/about": "About",
  "/tools": "Tools",
  "/privacy": "Privacy",
  "/terms": "Terms of use",
  "/security": "Security",
  "/accessibility": "Accessibility",
  "/contact": "Contact",
  "/report": "Report a problem",
  "/upload": "Upload addon data",
  "/search": "Search",
  "/changes": "Patch notes and Blizzard posts",
  "/map": "World map",
  "/map/eastern-kingdoms": "Eastern Kingdoms",
  "/map/kalimdor": "Kalimdor",
  "/wow-forever": "What is WoW: Forever",
  "/census": "Census",
  "/rankings": "Rankings",
  "/wiki": "Wiki",
  "/news": "News",
  "/lore": "Lore archive",
  "/lore/coverage": "What the archive covers",
  "/lore/npcs": "NPCs",
  "/lore/items": "Items",
  "/lore/quests": "Quests",
  "/lore/zones": "Zones",
  "/lore/spells": "Spells",
  "/database": "Database",
  "/database/drops": "Loot observations",
  "/database/npcs": "NPC lookup",
  "/database/quests": "Quest lookup",
  "/database/vendors": "Vendor lookup",
  "/database/zones": "Zones",
  "/database/instances": "Dungeons and raids",
  "/database/bosses": "Bosses",
  "/database/terrain": "Terrain and speed gear",
  "/database/achievements": "Achievements",
  "/database/factions": "Factions",
  "/database/titles": "Titles",
  "/database/quest-chains": "Quest chains",
  "/database/item-sets": "Item sets",
  "/database/mounts": "Mounts",
  "/database/pets": "Companion pets",
  "/database/currencies": "Currencies",
  "/database/toys": "Toys",
  "/database/holidays": "Holidays and world events",
  "/database/pet-families": "Hunter pet families",
  "/database/spells": "Spell lookup",
  "/database/coverage": "Coverage",
  "/database/download": "Download the data",
  "/addons": "Addons",
  "/addons/popular": "Popular addons",
  "/addons/ecosystem": "Addon tracker",
  "/addons/polestar": "Polestar",
  "/addons/polestar/packs": "Guide packs",
  "/addons/polestar/wanted": "Pack ideas",
  "/tools/talents": "Talent calculator",
  "/tools/item-compare": "Compare items",
  "/tools/builds": "Plans on this device",
  "/tools/alts": "Alts on this device",
  "/tools/raid": "Raid builder",
  "/tools/legacy": "Legacy perks",
  "/tools/collections": "Collection gap",
  "/tools/guild-board": "Guild board",
  "/tools/auctions": "Auction House",
  "/tools/bags": "Bag upgrades",
  "/tools/disenchanting": "Disenchanting",
  "/tools/gold-ledger": "Gold ledger",
  "/tools/professions": "Profession guides",
  "/tools/professions/delivery-cost": "Delivery cost",
  "/tools/professions/herbalism": "Herbalism",
  "/tools/professions/herbalism/gathering": "Gathering",
  "/tools/farming-routes": "Farming",
  "/docs": "Docs",
};

/** The parent of a page, when it is not Home. */
const PARENT: Record<string, string> = {
  "/guides/disenchant-or-sell": "/guides",
  // The lists kept in this browser are part of Profile, beside the account pages.
  "/tools/builds": "/settings",
  "/tools/alts": "/settings",
  "/tools/item-compare": "/tools",
  "/tools/professions/delivery-cost": "/tools/professions",
  "/tools/professions/herbalism": "/tools/professions",
  "/tools/professions/herbalism/gathering": "/tools/professions/herbalism",
  "/database/objects": "/database",
  "/database/items": "/database",
  "/classes/choose": "/classes",
  "/classes/group": "/classes",
  "/players/opt-out": "/players",
  "/guilds/hide": "/rankings",
  "/armory/hide": "/armory",
  "/armory/submit": "/armory",
  "/lore/coverage": "/lore",
  "/lore/npcs": "/lore",
  "/lore/items": "/lore",
  "/lore/quests": "/lore",
  "/lore/zones": "/lore",
  "/lore/spells": "/lore",
  "/database/drops": "/database",
  "/database/npcs": "/database",
  "/database/quests": "/database",
  "/database/vendors": "/database",
  "/database/zones": "/database",
  "/database/instances": "/database",
  "/database/bosses": "/database",
  "/database/terrain": "/database",
  "/database/achievements": "/database",
  "/database/factions": "/database",
  "/database/titles": "/database",
  "/database/quest-chains": "/database",
  "/database/item-sets": "/database",
  "/database/mounts": "/database",
  "/database/pets": "/database",
  "/database/currencies": "/database",
  "/database/toys": "/database",
  "/database/holidays": "/database",
  "/database/pet-families": "/database",
  "/database/coverage": "/database",
  "/database/download": "/database",
  "/map/eastern-kingdoms": "/map",
  "/map/kalimdor": "/map",
  "/addons/popular": "/addons",
  "/addons/ecosystem": "/addons",
  "/addons/polestar": "/addons",
  "/addons/polestar/packs": "/addons/polestar",
  "/addons/polestar/wanted": "/addons/polestar",
};

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const PROFESSIONS = ["alchemy", "blacksmithing", "enchanting", "engineering", "herbalism", "leatherworking", "mining", "skinning", "tailoring", "cooking", "first-aid", "fishing"];

/** Home, each ancestor and the page. Null for Home itself and for pages with no trail. */
export function trailFor(pathname: string): Crumb[] | null {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  const home: Crumb = { name: "Home", path: "/" };
  const cls = path.match(/^\/tools\/talents\/([a-z]+)$/);
  if (cls && (CLASSES as readonly string[]).includes(cls[1])) {
    return [home, { name: NAMES["/tools/talents"], path: "/tools/talents" }, { name: titleCase(cls[1]), path: path }];
  }
  const profession = path.match(/^\/tools\/professions\/([a-z-]+)$/);
  if (profession && PROFESSIONS.includes(profession[1])) {
    return [...trailFor("/tools/professions")!, { name: profession[1].split("-").map(titleCase).join(" "), path }];
  }
  // A realm's Market changes view: the realm page (named from its slug, as that page does without a board) sits between.
  const changes = path.match(/^\/tools\/auctions\/([\p{L}\p{N}][\p{L}\p{N}-]*)\/changes$/u);
  if (changes) {
    const realm = `/tools/auctions/${changes[1]}`;
    return [...trailFor("/tools/auctions")!, { name: changes[1].split("-").map(titleCase).join(" "), path: realm }, { name: "Market changes", path }];
  }
  if (!NAMES[path]) return null;
  const trail: Crumb[] = [];
  for (let p: string | undefined = path; p; p = PARENT[p]) trail.unshift({ name: NAMES[p], path: p });
  return [home, ...trail];
}

