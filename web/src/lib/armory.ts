import { utcStamp } from "./time";

/**
 * The armory (plan docs/superpowers/plans/2026-11-09-armory-blizzard-intake.md): a page for every WoW: Forever
 * character and guild the crawler read from the Blizzard Forever API. The crawler (kb/src/armory) writes the rows; the
 * pages under app/armory only read them, through armory-store.ts. Behind EVERLOOT_ARMORY=1, which the owner turns on
 * after applying the migration. Blizzard's terms: no ad on these pages, the credit line on each, rows kept 30 days at
 * most, and a character hidden on request is deleted and never read again.
 */

export function armoryOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.EVERLOOT_ARMORY === "1";
}

/** Said on every armory page, with the time of the newest read. */
export const BLIZZARD_CREDIT = "Data from Blizzard Entertainment";
/** How long a row is kept after its last read, and when the crawler reads it again at the latest. */
export const ARMORY_KEPT_DAYS = 30;
export const ARMORY_RECHECK_DAYS = 20;

export const ARMORY_REGIONS = ["us", "eu"] as const;
export type ArmoryRegion = (typeof ARMORY_REGIONS)[number];
export const isArmoryRegion = (s: string | undefined): s is ArmoryRegion => s === "us" || s === "eu";
export const regionLabel = (r: string) => r.toUpperCase();

/** The Forever rulesets the API names (dynamic-forever ruleset index, read 2026-11-09). */
export const ARMORY_RULESETS = [
  { id: 1, label: "PvP" },
  { id: 2, label: "Normal" },
  { id: 3, label: "Roleplay" },
  { id: 15, label: "Roleplay PvP" },
] as const;
export const rulesetName = (id: number) => ARMORY_RULESETS.find((r) => r.id === id)?.label ?? "Unknown";

/**
 * A character or guild slug as the table checks it (`^[[:alnum:]]+(-[[:alnum:]]+)*$`, at most 64 characters): one or
 * more words of letters (any script) and digits joined by hyphens, in lower case. A single word is a slug too.
 */
const SLUG = /^[\p{L}\p{N}]+(-[\p{L}\p{N}]+)*$/u;
export const validArmorySlug = (s: string | undefined): s is string =>
  typeof s === "string" && [...s].length <= 64 && s === s.toLowerCase() && SLUG.test(s);

/** A slug from an address: decoded once (the segment may arrive percent-encoded), composed (NFC). Null if it does not decode. */
export function slugFromSegment(segment: string): string | null {
  try { return decodeURIComponent(segment).normalize("NFC"); } catch { return null; }
}

/**
 * The form fields: a first name and a surname, letters of any script. What a person types or pastes may be decomposed
 * (a letter and a combining accent), so the browser patterns and the server's first check take letters and combining
 * marks alike. The server then composes the text (NFC) and checks letters only, so a mark that does not compose into
 * its letter is refused there and never reaches a slug.
 */
// Room for combining marks: 24 code points in the browser and in the first check; the letter limits come after NFC.
export const NAME_PATTERN = "[\\p{L}\\p{M}]{2,24}";
export const SURNAME_PATTERN = "[\\p{L}\\p{M}]{2,24}";
export const NAME_INPUT_RULE = new RegExp(`^${NAME_PATTERN}$`, "u");
export const SURNAME_INPUT_RULE = new RegExp(`^${SURNAME_PATTERN}$`, "u");
/** After composing: letters only, 2 to 12 and 2 to 24 of them. */
export const NAME_RULE = /^\p{L}{2,12}$/u;
export const SURNAME_RULE = /^\p{L}{2,24}$/u;
/** `name-surname` composed (NFC) and in lower case, as the API's `slug`; null when either part is not letters only. */
export function characterSlugOf(name: string, surname: string): string | null {
  const rawName = name.trim(), rawSurname = surname.trim();
  if (!NAME_INPUT_RULE.test(rawName) || !SURNAME_INPUT_RULE.test(rawSurname)) return null;
  const n = rawName.normalize("NFC"), s = rawSurname.normalize("NFC");
  return NAME_RULE.test(n) && SURNAME_RULE.test(s) ? `${n}-${s}`.toLowerCase() : null;
}

/** Parse an official armory link locally, without fetching user-supplied URLs. */
export function characterFromArmoryUrl(value: string): { region: ArmoryRegion; slug: string; name: string; surname: string } | null {
  if (value.length > 500) return null;
  try {
    const u = new URL(value.trim());
    if (u.protocol !== "https:" || u.host !== "worldofwarcraft.blizzard.com" || u.username || u.password) return null;
    const match = /^\/(?:[a-z]{2}-[a-z]{2}\/)?forever\/(us|eu)\/armory\/character\/([^/]+)\/?$/.exec(u.pathname);
    if (!match || !isArmoryRegion(match[1])) return null;
    const [n = "", s = "", extra] = decodeURIComponent(match[2]!).normalize("NFC").split("-");
    const slug = characterSlugOf(n, s);
    return slug && !extra ? { region: match[1], slug, ...namesFromSlug(slug) } : null;
  } catch { return null; }
}

/**
 * A name and surname read off a character slug, each part with a capital: for a roster member stored without its
 * names, which the roster allows. `ølvir-stål` reads "Ølvir" and "Stål"; a single-word slug has no surname.
 */
export function namesFromSlug(slug: string): { name: string; surname: string } {
  const cap = (w: string) => (w ? w.charAt(0).toLocaleUpperCase() + w.slice(1) : w);
  const [first = "", ...rest] = slug.split("-");
  return { name: cap(first), surname: rest.map(cap).join(" ") };
}

/** A search prefix: 2 to 24 letters of any script. */
export const SEARCH_RULE = /^\p{L}{2,24}$/u;

/**
 * A character search as armory_search reads it: lower case, trimmed, any run of spaces as one. One word (the start
 * of a first name or a surname) or a full first name and the start of a surname; null for anything else.
 */
export function armoryNameQuery(raw: string): string | null {
  const q = raw.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  return /^\p{L}{2,24}( \p{L}{1,24})?$/u.test(q) ? q : null;
}

export const ARMORY_PATH = "/armory";
export const ARMORY_HIDE_PATH = "/armory/hide";
export const ARMORY_SUBMIT_PATH = "/armory/submit";
export const armoryCharacterPath = (region: string, slug: string) => `/armory/${region}/${encodeURIComponent(slug)}`;
export const armoryGearPath = (region: string, slug: string) => `${armoryCharacterPath(region, slug)}/gear`;
export const armoryGuildPath = (region: string, slug: string) => `/armory/${region}/guilds/${encodeURIComponent(slug)}`;
/** The hide form, filled in for one character. */
export function armoryHidePath(c?: { region: string; name: string; surname: string }): string {
  return c ? `${ARMORY_HIDE_PATH}?${new URLSearchParams({ region: c.region, name: c.name, surname: c.surname })}` : ARMORY_HIDE_PATH;
}

export type ArmoryMetric = "item-level" | "gear-score" | "honorable-kills"
  | "quests-completed" | "creatures-killed" | "fish-caught" | "flight-paths" | "dungeons-entered" | "deaths";
/** The column armory_board ranks by; the play history ones are generated from details (20261121100000). */
export type ArmoryMetricKey = "item_level" | "gear_score" | "honorable_kills"
  | "quests_completed" | "creatures_killed" | "fish_caught" | "flight_paths" | "dungeons_entered" | "total_deaths";
/** The boards ranked from Blizzard's play history (achievements/statistics), in page order. */
export const PLAY_HISTORY_METRICS: readonly ArmoryMetric[] = ["quests-completed", "creatures-killed", "fish-caught", "flight-paths", "dungeons-entered", "deaths"];
/** The gear and PvP boards, first in every list of boards; the /rankings hub opens on the first. */
/** Said wherever a ranked item level or Gear Score is published (docs/DATA_POLICY.md, "Item levels from the game files"). */
export const FILE_LEVELS_NOTE = "Where Blizzard sends no item level, the game files' level may count.";
/** The same for an API answer, beside the numbers it gives under Blizzard's credit. */
export const GEAR_VALUES_NOTE = `Item levels and Gear Scores here are worked out by Everloot from the worn items, not sent by Blizzard. ${FILE_LEVELS_NOTE}`;
export const HUB_PREVIEW_METRICS: readonly ArmoryMetric[] = ["item-level", "gear-score", "honorable-kills"];
export const ARMORY_METRICS: readonly ArmoryMetric[] = [...HUB_PREVIEW_METRICS, ...PLAY_HISTORY_METRICS];
export const isArmoryMetric = (s: string): s is ArmoryMetric => (ARMORY_METRICS as readonly string[]).includes(s);
const history = (key: ArmoryMetricKey, title: string, counts: string) =>
  ({ key, title, column: title, lede: `Characters by ${counts}, as Blizzard's play history gives it.` });
export const ARMORY_BOARDS: Record<ArmoryMetric, { key: ArmoryMetricKey; title: string; column: string; lede: string }> = {
  "item-level": {
    key: "item_level", title: "Item level", column: "Item level",
    lede: `Characters by the average item level of what they wear: 17 slots, an empty one counting 0, a two-handed weapon filling both hands. ${FILE_LEVELS_NOTE}`,
  },
  "gear-score": {
    key: "gear_score", title: "Gear Score", column: "Gear Score",
    lede: `Characters by Everloot Gear Score: item level weighted by each slot's stat budget. ${FILE_LEVELS_NOTE}`,
  },
  "honorable-kills": {
    key: "honorable_kills", title: "Honorable kills", column: "Honorable kills",
    lede: "Characters by lifetime honorable kills, as their PvP summary gives them.",
  },
  "quests-completed": history("quests_completed", "Quests completed", "quests completed"),
  "creatures-killed": history("creatures_killed", "Creatures killed", "creatures killed"),
  "fish-caught": history("fish_caught", "Fish caught", "fish caught"),
  "flight-paths": history("flight_paths", "Flight paths taken", "flight paths taken"),
  "dungeons-entered": history("dungeons_entered", "Dungeons entered", "5-player dungeons entered"),
  "deaths": history("total_deaths", "Deaths", "total deaths"),
};
/**
 * Why Gear Score and item level nearly always read the same: Gear Score is the same 17 item levels averaged with each
 * slot weighted by its stat budget (kb/src/gear-score.ts), so a full kit at item level N scores N, and the two part only
 * when the heavy slots are ahead of or behind the rest.
 */
export const GEAR_SCORE_HINT = `Gear Score weighs the same item levels by slot (head, chest and legs count most), so it matches item level unless those slots are ahead of or behind the rest. ${FILE_LEVELS_NOTE}`;
export const metricOfKey = (key: string): ArmoryMetric | null => ARMORY_METRICS.find((m) => ARMORY_BOARDS[m].key === key) ?? null;
export const armoryBoardPath = (metric: ArmoryMetric) => `/armory/rankings/${metric}`;
/** The number a board or a fact shows: whole counts, item level and Gear Score to two decimals at most. */
export const metricValue = (metric: ArmoryMetric, value: number) =>
  value.toLocaleString("en-US", { maximumFractionDigits: metric === "item-level" || metric === "gear-score" ? 2 : 0 });

export const ARMORY_CLASSES = ["Warrior", "Paladin", "Hunter", "Rogue", "Priest", "Shaman", "Mage", "Warlock", "Druid"] as const;
export const ARMORY_FACTIONS = ["Alliance", "Horde"] as const;
export interface ArmoryBoardQuery { region: ArmoryRegion | null; ruleset: number | null; class?: string | null; faction?: string | null }

/** `?ruleset=1&region=eu`; null when a value is not one we know (the page answers 404 rather than guess). */
export function armoryBoardQuery(search: Record<string, string | string[] | undefined>): ArmoryBoardQuery | null {
  if (Array.isArray(search.class) || Array.isArray(search.faction)) return null;
  const one = (k: string) => (typeof search[k] === "string" ? (search[k] as string) : "");
  const rawRegion = one("region"), rawRuleset = one("ruleset");
  const region = rawRegion === "" ? null : isArmoryRegion(rawRegion) ? rawRegion : undefined;
  const ruleset = rawRuleset === "" ? null : ARMORY_RULESETS.find((r) => String(r.id) === rawRuleset)?.id ?? undefined;
  const classification = one("class"), side = one("faction");
  const className = classification ? ARMORY_CLASSES.find((c) => c.toLowerCase() === classification.toLowerCase()) : null;
  const faction = side ? ARMORY_FACTIONS.find((f) => f.toLowerCase() === side.toLowerCase()) : null;
  if (region === undefined || ruleset === undefined || className === undefined || faction === undefined) return null;
  return { region, ruleset, class: className, faction };
}

export function armoryBoardHref(metric: ArmoryMetric, q: ArmoryBoardQuery): string {
  const params = new URLSearchParams();
  if (q.ruleset !== null) params.set("ruleset", String(q.ruleset));
  if (q.region) params.set("region", q.region);
  if (q.class) params.set("class", q.class.toLowerCase());
  if (q.faction) params.set("faction", q.faction.toLowerCase());
  const s = params.toString();
  return s ? `${armoryBoardPath(metric)}?${s}` : armoryBoardPath(metric);
}

/**
 * Class and race by the API's ids, for the roster, which carries ids only. Only the ids the plan confirmed; any other
 * id reads "Unknown" rather than a guess. The class is the addon's token, so the class colours and names apply.
 */
const CLASS_BY_ID: Record<number, string> = {
  1: "WARRIOR", 2: "PALADIN", 3: "HUNTER", 4: "ROGUE", 5: "PRIEST", 7: "SHAMAN", 8: "MAGE", 9: "WARLOCK", 11: "DRUID",
};
const RACE_BY_ID: Record<number, string> = {
  1: "Human", 2: "Orc", 3: "Dwarf", 4: "Night Elf", 5: "Undead", 6: "Tauren", 7: "Gnome", 8: "Troll",
  // Blizzard's playable-race index for Forever (static-forever-us, read 2026-11-27) and the client's ChrRaces agree.
  95: "High Order Skyborne", 96: "Windshaper Skyborne",
};
/** The race names the armory stores, as Blizzard's API spells them: Skyborne is one race per side. */
export const ARMORY_RACES: readonly string[] = Object.values(RACE_BY_ID);
/** A stored race as /census and /rankings word it: Skyborne with its side (game-data races.json: 95 Alliance, 96 Horde). */
const RACE_LABEL: Record<string, string> = { "High Order Skyborne": "Skyborne (Alliance)", "Windshaper Skyborne": "Skyborne (Horde)" };
export const raceLabel = (name: string): string => RACE_LABEL[name] ?? name;
export const UNKNOWN = "Unknown";
export const classTokenOfId = (id: number | null | undefined): string | null => (id == null ? null : CLASS_BY_ID[id] ?? null);
export const raceOfId = (id: number | null | undefined): string => (id == null ? UNKNOWN : RACE_BY_ID[id] ?? UNKNOWN);
/** The addon's class token for the API's class name ("Hunter" → "HUNTER"). */
export const classTokenOfName = (name: string) => name.trim().toUpperCase();

/** The equipment slot types the API names, as a page labels them. */
const SLOT_LABEL: Record<string, string> = {
  HEAD: "Head", NECK: "Neck", SHOULDER: "Shoulder", SHIRT: "Shirt", CHEST: "Chest", WAIST: "Waist", LEGS: "Legs",
  FEET: "Feet", WRIST: "Wrist", HANDS: "Hands", FINGER_1: "Finger", FINGER_2: "Finger", TRINKET_1: "Trinket",
  TRINKET_2: "Trinket", BACK: "Back", MAIN_HAND: "Main hand", OFF_HAND: "Off hand", RANGED: "Ranged", TABARD: "Tabard",
};
export const slotLabel = (slot: string) => SLOT_LABEL[slot] ?? UNKNOWN;

/**
 * How a board rank reads (owner decision D5, the benchmark's recommended default, awaiting the owner): the rank, how many
 * others share its value, and on a large board near the top the share of characters at or above it. Each part is one
 * constant to change. `tied` is absent before 20261126110000_armory_honest_ranks.sql is applied; the rank then reads
 * "#n of N" as it always has, since without the tie count the share could not be told honestly.
 */
export const RANK_SHOW_TIES = true;
/** The "top N%" part shows on boards of at least this many characters... */
export const RANK_TOP_SHARE_MIN_BOARD = 100;
/** ...and only while the share is at most this many percent. */
export const RANK_TOP_SHARE_MAX_PERCENT = 25;

/** "top 0.2%" below one percent (rounded up to a tenth), "top 2%" above (rounded up): never better than the truth. */
function topShare(percent: number): string {
  return percent < 1 ? `top ${(Math.ceil(percent * 10) / 10).toFixed(1)}%` : `top ${Math.ceil(percent)}%`;
}

/** "#6 (tied with 9) of 20,943 · top 0.1%", "#2 of 40", or "#1 of 20,943" when the database gives no tie count. */
export function rankText(r: { rank: number; of: number; tied?: number | null }): string {
  const base = (tie: string) => `#${r.rank.toLocaleString("en-US")}${tie} of ${r.of.toLocaleString("en-US")}`;
  if (r.tied === undefined || r.tied === null) return base("");
  const tie = RANK_SHOW_TIES && r.tied > 0 ? ` (tied with ${r.tied.toLocaleString("en-US")})` : "";
  // Everyone above, plus the character and everyone on its value.
  const percent = ((r.rank + r.tied) / r.of) * 100;
  return r.of >= RANK_TOP_SHARE_MIN_BOARD && percent <= RANK_TOP_SHARE_MAX_PERCENT ? `${base(tie)} · ${topShare(percent)}` : base(tie);
}

/** A count of 0 shares the last place with everyone else at 0, so it shows without a rank. */
export const rankable = (value: number | null | undefined): boolean => typeof value === "number" && value > 0;

/** The character's own value on each board, by the database's metric key; undefined when it was not read. */
export function boardValue(
  c: { itemLevel: number | null; gearScore: number | null; honorableKills: number | null; details?: { playHistory?: { ranked: Partial<Record<string, number>> } } },
  key: string,
): number | null | undefined {
  const ranked = c.details?.playHistory?.ranked;
  switch (key) {
    case "item_level": return c.itemLevel;
    case "gear_score": return c.gearScore;
    case "honorable_kills": return c.honorableKills;
    case "quests_completed": return ranked?.quests;
    case "creatures_killed": return ranked?.creatures;
    case "fish_caught": return ranked?.fish;
    case "flight_paths": return ranked?.flights;
    case "dungeons_entered": return ranked?.dungeons;
    case "total_deaths": return ranked?.deaths;
    default: return undefined;
  }
}

/** "Nov 9, 2026, 14:05 UTC": the time in readLine's form, for a sentence that words "read" itself; null when unrecorded. */
export function readAt(at: string | null | undefined): string | null {
  return utcStamp(at);
}

/** A board row's place: its rank, and whether a row beside it stands on the same value. */
export interface BoardRank { rank: number; tied: boolean }

/**
 * The ranks a board's rows show, highest value first: a row on the same value as the one above it shares that row's
 * rank, as a character page's rank does. `rankOf` is the board's own running count (the SQL's row_number), the
 * position by default. A board knows only the rows it shows, so it says a row is tied, never with how many.
 */
export function boardRanks<T>(rows: readonly T[], valueOf: (row: T) => number | null, rankOf: (row: T, i: number) => number = (_, i) => i + 1): BoardRank[] {
  const out: BoardRank[] = [];
  rows.forEach((row, i) => {
    const v = valueOf(row);
    const same = (j: number) => j >= 0 && j < rows.length && v !== null && valueOf(rows[j]!) === v;
    out.push({ rank: same(i - 1) ? out[i - 1]!.rank : rankOf(row, i), tied: RANK_SHOW_TIES && (same(i - 1) || same(i + 1)) });
  });
  return out;
}

/** "#2 (tied)" or "#1": a board row's rank in words, in rankText's wording. */
export const boardRankText = (r: BoardRank) => `#${r.rank.toLocaleString("en-US")}${r.tied ? " (tied)" : ""}`;

/** "Read Nov 9, 2026, 14:05 UTC": when the crawler last read the row, or that it is unrecorded. The one read-time form. */
export function readLine(at: string | null | undefined): string {
  const stamp = readAt(at);
  return stamp ? `Read ${stamp}` : "Read time unrecorded";
}
