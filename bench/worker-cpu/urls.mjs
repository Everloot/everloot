// The benchmark's URL set: about 200 unique pages in five weighted groups (plan section 2).
// Every URL is a different cache key, and each is requested once per pass against an empty cache,
// so every request is a full render. The data behind these URLs is the synthetic seed described in
// README.md; no real player data is used.

const GUILDS = [
  ["us", "iron-vigil", 180], ["us", "ashen-court", 150], ["us", "quiet-harbor", 120],
  ["eu", "ember-tide", 90], ["eu", "glass-lantern", 60], ["eu", "moss-circle", 40],
];

// Ten roster views per guild, written in the canonical query order (class, level, active, sort+dir, p)
// so none of them redirects.
const ROSTER_VIEWS = [
  "", "?p=2", "?sort=name&dir=asc", "?sort=level&dir=desc", "?class=mage", "?level=60",
  "?active=7d", "?sort=item-level&dir=desc", "?class=warrior&level=60", "?active=30d&sort=last-login&dir=desc",
];

const roster = GUILDS.flatMap(([region, slug]) => ROSTER_VIEWS.map((q) => `/armory/${region}/guilds/${slug}${q}`));

const CHARACTERS = [
  "us/belbelre8-vigil", "us/belbelve80-court", "us/beldrathi16-vigil", "us/belfamir21-court", "us/belgradra24-vigil",
  "us/belgralo39-vigil", "us/belkalo16-court", "us/bellomir69-court", "us/belloqua85-harbor", "us/belnytor42-vigil",
  "us/belreny45-vigil", "us/belreos170-vigil", "us/belselgra113-vigil", "us/belselka100-harbor", "us/belseltor132-vigil",
  "us/belvebel121-vigil", "us/belvebel122-vigil", "us/belvetor44-court", "us/belzufa71-harbor", "us/belzutor71-court",
  "us/drabelny74-vigil", "us/drabelve75-vigil", "us/dradrathi30-court", "us/drafagra92-court",
  "eu/belbelbel2-lantern", "eu/belfasel12-lantern", "eu/belgradra34-lantern", "eu/belgraos5-tide", "eu/belkaka8-lantern",
  "eu/belmirny43-lantern", "eu/belmirre6-lantern", "eu/belmirre81-tide", "eu/belosre3-tide", "eu/belrezu16-tide",
  "eu/beltordra75-tide", "eu/beltortor1-lantern", "eu/dradramir9-circle", "eu/dradrathi11-lantern", "eu/drakafa1-tide",
  "eu/dramirgra10-tide",
];
const character = CHARACTERS.map((c) => `/armory/${c}`);

// /database renders in its "client layer only" shape here: its facts come from R2, which the bench does
// not have, so these pages undercount real /database CPU (README.md, "Known gaps"). Achievement, title,
// mount and zone detail pages 404 without R2, so they are left out. Faction ids use their canonical slug.
const DATABASE_LISTS = [
  "", "/achievements", "/bosses", "/coverage", "/currencies", "/drops", "/factions", "/holidays", "/instances",
  "/item-sets", "/items", "/mounts", "/npcs", "/objects", "/pet-families", "/pets", "/quest-chains", "/quests",
  "/recent", "/spells", "/titles", "/toys", "/vendors", "/zones", "/terrain", "/download",
];
const DATABASE_DETAILS = [
  "/items/19019", "/items/17182", "/items/18832", "/items/16922", "/items/2589", "/items/6948",
  "/npcs/448", "/npcs/11502", "/npcs/10184", "/npcs/1748",
  "/quests/7", "/quests/783", "/quests/4641", "/quests/8288",
  "/spells/133", "/spells/116", "/spells/2061",
  "/factions/72-stormwind", "/factions/529-argent-dawn",
  "/items/18803", "/items/19347", "/npcs/12017", "/quests/5", "/spells/10",
];
const database = [...DATABASE_LISTS, ...DATABASE_DETAILS].map((p) => `/database${p}`);

// Lore comes from the sample knowledge release in local D1. Only pages that exist in that release are
// used (README.md lists the excluded npc, quest and item pages and why).
// Canonical "<id>-<name>" slugs: a bare id answers 308 to this form.
const LORE_PAGES = ["2-stub", "6-redirected-road", ...Array.from({ length: 21 }, (_, i) => `${100 + i}-zone-${i + 1}`)];
const lore = ["/lore", "/lore/zones", ...LORE_PAGES.map((s) => `/lore/${s}`)];

const misc = [
  "/", "/rankings", "/armory",
  "/armory/rankings/item-level", "/armory/rankings/gear-score", "/players", "/players?region=eu", "/players?region=us",
  "/news", "/news/item-names-are-live",
  "/news/wow-forever-disenchanting-guide-green-armor", "/news/wow-forever-fishing-guide-catch-rates",
  "/news/wow-forever-raid-week-boss-loot-tables", "/news/wow-forever-two-part-names-explained",
  "/news/wow-forever-rulesets-explained-pvp-rp-pvp-hardcore", "/news/wow-forever-4-month-patch-cadence",
  "/news/wow-forever-beta-closed-priority-fixes-podcast", "/news/wow-forever-beta-ends-world-bosses-legendaries-scourge",
  "/news/wow-forever-beta-over-endgame-question", "/news/wow-forever-beta-stats-8-million-characters",
  "/news/wow-forever-character-creation-opens-tomorrow-checklist", "/news/datamined-30-xp-potions-patch-12-1-7-not-forever",
  "/armory/rankings/item-level?region=eu", "/armory/rankings/gear-score?region=us", "/rankings?region=eu",
];

/** Group name, weight in percent, URLs. Weights add up to 100. */
export const GROUPS = [
  { name: "roster", weight: 40, urls: roster },
  { name: "character", weight: 20, urls: character },
  { name: "database", weight: 20, urls: database },
  { name: "lore", weight: 10, urls: lore },
  { name: "misc", weight: 10, urls: misc },
];

/** Warm-up requests: never in the measured set, so they cannot pre-fill a measured cache key. */
export const WARMUP = Array.from({ length: 20 }, (_, i) => `/armory?warmup=${i + 1}`);

export function allUrls() {
  return GROUPS.flatMap((g) => g.urls.map((url) => ({ group: g.name, url })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const all = allUrls();
  const unique = new Set(all.map((u) => u.url));
  for (const g of GROUPS) console.log(`${g.name}\t${g.weight}%\t${g.urls.length}`);
  console.log(`total\t${all.length}\tunique ${unique.size}`);
  if (unique.size !== all.length) process.exit(1);
}
