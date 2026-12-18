/**
 * "What's the best X?" read for what "best" means (#2060). No model: bounded wording in English and Spanish.
 *
 * "Best" has five meanings a player can intend, and the answer never picks one silently:
 *   1. level     the highest item level, from the game files (unconfirmed, with the client build)
 *   2. class     best for a class or spec; we have no class rankings yet, and say so
 *   3. build     the current build, talents or patch picks; we have none yet, and say so
 *   4. value     item level per gold at the day price for the realm and house (BEST_VALUE_FORMULA)
 *   5. cheapest  the lowest current day price in the category, per realm and house, with the scan date
 * The day price is the median of the newest eligible solid day: a day AUCTION_AGREEMENT installs agree on, not thin
 * and not an outlier. It is not the site's market value, which is a weighted mean across days (kb/src/market.ts).
 * One clear meaning gets the answer and one line naming the meaning. No clear meaning, or several, gets one
 * short question back listing them. Prices are player data: only days 3 installs agree on, never filled in
 * when stale or missing.
 *
 * Pure: the chat route and the question eval pass in what they can read (item levels, names, prices).
 */
import { AUCTION_HOUSES, type AuctionHouse } from "@everloot/protocol";
import { AUCTION_AGREEMENT } from "./auction-history.js";
import type { Taxonomy } from "./item-taxonomy.js";

export type BestMeaning = "level" | "class" | "build" | "value" | "cheapest";
export const BEST_MEANINGS: readonly BestMeaning[] = ["level", "class", "build", "value", "cheapest"];
export type BestLang = "en" | "es";

/**
 * Best value, as a formula the owner reviews (#2060, step 7). One number per item:
 *
 *   item level per gold = item level / (day price in copper / 10,000)
 *
 * - Item level is the game files' (unconfirmed), never a guess; an item without one is left out.
 * - Day price is the median of the newest eligible solid day for the realm and house (3 installs agree, thin days
 *   and outliers dropped), never the minimum listing, so one cheap listing cannot top the list. It is not the
 *   site's market value (a weighted mean across days). A day older than STALE_DAYS, or no solid day, is left out.
 * - Higher is better. Ties go to the higher item level, then the lower item id, so the order is stable.
 * It says nothing about stats, class fit or whether the item is an upgrade for the player.
 */
export const BEST_VALUE_FORMULA = {
  label: "item level per gold",
  text: "item level / (newest eligible solid day's median in copper / 10,000)",
  score: (itemLevel: number, marketCopper: number): number => itemLevel / (marketCopper / 10_000),
} as const;

/** Days a price stays current: the market chat's STALE_DAYS (web/src/lib/chat/market-question.ts). */
export const BEST_STALE_DAYS = 2;
/** How many items an answer lists per house or category. */
export const BEST_TOP = 3;
export const BEST_LEVEL_TOP = 5;

export const MEANING_LINE: Record<BestLang, Record<BestMeaning, string>> = {
  en: {
    level: "Best here means highest item level.",
    class: "Best here means best for a class or spec.",
    build: "Best here means the current build.",
    value: "Best here means best value: item level per gold.",
    cheapest: "Best here means cheapest on the auction house.",
  },
  es: {
    level: "Aquí 'mejor' es el nivel de objeto más alto.",
    class: "Aquí 'mejor' es lo mejor para una clase o spec.",
    build: "Aquí 'mejor' es el build actual.",
    value: "Aquí 'mejor' es el mejor valor: nivel de objeto por oro.",
    cheapest: "Aquí 'mejor' es el más barato en la subasta.",
  },
};

/** What we cannot answer yet, said plainly (meanings 2 and 3 wait on #2061). */
export const NOT_YET_LINE: Record<BestLang, Record<"class" | "build", string>> = {
  en: { class: "We don't have class rankings yet.", build: "We don't have current-build picks yet." },
  es: { class: "Todavía no tenemos rankings por clase.", build: "Todavía no tenemos builds actuales." },
};

export interface BestCategory { classId: number; subclassId?: number; label: string }
export interface BestQuestion { lang: BestLang; meanings: BestMeaning[]; category: BestCategory | null; realm: string | null; house: AuctionHouse | null }

/** Accents off, lower case, hyphens and quotes as spaces: "Más barato" and "mas barato" read the same. */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[\u2018\u2019']/g, "").replace(/[-_/]/g, " ").replace(/\s+/g, " ").trim();
const words = (s: string) => new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${s})(?=$|[^\\p{L}\\p{N}])`, "u");

const TRIGGER = words("best|mejor|mejores|cheapest|mas barat[oa]s?|highest item level|highest ilvl|worth the gold|vale la pena|valen la pena|nivel de objeto mas alto|mayor nivel de objeto|lowest price|precio mas bajo|menor precio");
const SELLING = words("sell|sells|selling|sold|vender|vende|venden|vendo");
/** "The best price for Linen Cloth" asks one item's price: the market chat's question, not a list. */
const ONE_ITEM = words("price (?:of|for)|precio (?:de|del|para)|how much|cuanto (?:cuesta|vale|valen)");
const SPANISH = words("cual|cuales|mejor|mejores|que|para|barat[oa]s?|subasta|nivel|vale|valen|tengo|mi|en la|el|los|las|del");

const MEANING_WORDS: Record<BestMeaning, RegExp> = {
  level: words("item level|ilvl|i lvl|highest level|highest|nivel de objeto|nivel mas alto|mas alto|mas altos"),
  class: words([
    "warriors?|paladins?|hunters?|rogues?|priests?|shamans?|mages?|warlocks?|druids?",
    "guerreros?|paladin|paladines|cazador|cazadores|picaros?|sacerdotes?|chaman|chamanes|magos?|brujos?|druidas?",
    "tanks?|tanking|healers?|healing|dps|tanques?|sanador(?:es)?",
    "my class|my spec|for (?:a|my|each) spec|class|spec|specs|mi clase|mi spec|clase|clases",
    "fury|arms|retribution|beast mastery|marksmanship|survival|assassination|subtlety|discipline|elemental|enhancement|restoration|affliction|demonology|destruction|feral|balance",
  ].join("|")),
  build: words("build|builds|talent|talents|talentos|patch|hotfix|hotfixes|parche|meta"),
  value: words("value|best value|worth the gold|worth it|for the price|for the money|bang for (?:the|your) buck|valor|mejor valor|vale la pena|valen la pena|calidad precio|por el precio|por su precio"),
  cheapest: words("cheapest|cheap|lowest price|lowest cost|mas barat[oa]s?|barat[oa]s?|menor precio|precio mas bajo"),
};
/** "On the AH" points at cheapest only when nothing else names a meaning: "best value on the AH" is value. */
const AH_WORDS = words("ah|auction|auctions|auction house|subasta|la subasta|el ah");

const HOUSE_WORDS: Record<string, AuctionHouse> = { alliance: "Alliance", alianza: "Alliance", horde: "Horde", horda: "Horde", neutral: "Neutral" };
const houseOf = (word: string): AuctionHouse | null => {
  const h = HOUSE_WORDS[fold(word)];
  return h && (AUCTION_HOUSES as readonly string[]).includes(h) ? h : null;
};

/**
 * Spanish names for item classes and subclasses, as players say them; the English names match too. Keyed by the
 * class id and the English label (the class label, or the subclass name). The first name is the one an answer
 * prints; `fem` picks the article. Bare "espadas", "hachas" and "mazas" are left out: one or two hands is unclear.
 */
const SPANISH_NAMES: readonly { classId: number; en: string; es: readonly string[]; fem: boolean }[] = [
  { classId: 2, en: "Weapons", es: ["armas", "arma"], fem: true },
  { classId: 4, en: "Armor", es: ["armaduras", "armadura"], fem: true },
  { classId: 0, en: "Consumables", es: ["consumibles", "consumible"], fem: false },
  { classId: 1, en: "Containers", es: ["bolsas", "bolsa", "contenedores"], fem: true },
  { classId: 3, en: "Jewelry", es: ["joyas", "joya"], fem: true },
  { classId: 5, en: "Reagents", es: ["reactivos"], fem: false },
  { classId: 6, en: "Projectiles", es: ["proyectiles"], fem: false },
  { classId: 9, en: "Recipes", es: ["recetas"], fem: true },
  { classId: 11, en: "Quivers", es: ["carcajs", "carcaj"], fem: false },
  { classId: 13, en: "Keys", es: ["llaves"], fem: true },
  { classId: 2, en: "Daggers", es: ["dagas", "daga"], fem: true },
  { classId: 2, en: "Bows", es: ["arcos", "arco"], fem: false },
  { classId: 2, en: "Guns", es: ["armas de fuego", "arma de fuego", "fusiles"], fem: true },
  { classId: 2, en: "Crossbows", es: ["ballestas", "ballesta"], fem: true },
  { classId: 2, en: "Wands", es: ["varitas", "varita"], fem: true },
  { classId: 2, en: "Staves", es: ["bastones", "baston"], fem: false },
  { classId: 2, en: "Polearms", es: ["armas de asta", "arma de asta"], fem: true },
  { classId: 2, en: "Fist Weapons", es: ["armas de puño", "arma de puño"], fem: true },
  { classId: 2, en: "Thrown", es: ["armas arrojadizas", "arma arrojadiza"], fem: true },
  { classId: 2, en: "Spears", es: ["lanzas", "lanza"], fem: true },
  { classId: 2, en: "Fishing Pole", es: ["cañas de pescar", "caña de pescar"], fem: true },
  { classId: 2, en: "One-Handed Axes", es: ["hachas de una mano", "hacha de una mano"], fem: true },
  { classId: 2, en: "Two-Handed Axes", es: ["hachas de dos manos", "hacha de dos manos"], fem: true },
  { classId: 2, en: "One-Handed Maces", es: ["mazas de una mano", "maza de una mano"], fem: true },
  { classId: 2, en: "Two-Handed Maces", es: ["mazas de dos manos", "maza de dos manos"], fem: true },
  { classId: 2, en: "One-Handed Swords", es: ["espadas de una mano", "espada de una mano"], fem: true },
  { classId: 2, en: "Two-Handed Swords", es: ["espadas de dos manos", "espada de dos manos"], fem: true },
  { classId: 4, en: "Shields", es: ["escudos", "escudo"], fem: false },
  { classId: 4, en: "Cloth", es: ["armaduras de tela", "armadura de tela"], fem: true },
  { classId: 4, en: "Leather", es: ["armaduras de cuero", "armadura de cuero"], fem: true },
  { classId: 4, en: "Mail", es: ["armaduras de malla", "armadura de malla"], fem: true },
  { classId: 4, en: "Plate", es: ["armaduras de placas", "armadura de placas"], fem: true },
];
const SPANISH_BY_LABEL = new Map(SPANISH_NAMES.map((n) => [`${n.classId}:${n.en}`, n]));

/** A category's Spanish name and gender for an English class label or subclass name, or null when we have none. */
export function spanishCategory(classId: number, en: string): { name: string; fem: boolean } | null {
  const n = SPANISH_BY_LABEL.get(`${classId}:${en}`);
  return n ? { name: n.es[0]!, fem: n.fem } : null;
}

interface CategoryName { key: string; category: BestCategory; exact?: string }

/** Category labels that are also everyday words ("the best quest", "best key to farm"): matched only as the label is written, capitalised. */
const EVERYDAY = new Set(["quest", "money", "generic", "permanent", "miscellaneous", "key", "keys"]);

const namesCache = new WeakMap<Taxonomy, CategoryName[]>();
/** Every way to name an item class or subclass, longest first: "One-Handed Swords" before "Swords". */
function categoryNames(t: Taxonomy): CategoryName[] {
  const kept = namesCache.get(t);
  if (kept) return kept;
  const out: CategoryName[] = [];
  const push = (name: string | null | undefined, category: BestCategory) => {
    const key = name ? fold(name.replace(/\(obsolete\)/i, "")) : "";
    if (key.length >= 3 && !out.some((n) => n.key === key)) out.push({ key, category, ...(EVERYDAY.has(key) ? { exact: name!.replace(/\(obsolete\)/i, "").trim() } : {}) });
  };
  for (const c of t.classes) { push(c.label, { classId: c.id, label: c.label }); push(c.name, { classId: c.id, label: c.label }); }
  for (const s of t.subclasses) if (s.name && fold(s.name) !== "miscellaneous") push(s.name, { classId: s.classId, subclassId: s.id, label: s.name });
  for (const n of SPANISH_NAMES) {
    const c = t.classes.find((x) => x.id === n.classId && x.label === n.en);
    const sub = c ? null : t.subclasses.find((x) => x.classId === n.classId && x.name === n.en);
    const category: BestCategory | null = c ? { classId: c.id, label: c.label } : sub ? { classId: sub.classId, subclassId: sub.id, label: sub.name! } : null;
    if (category) for (const name of n.es) push(name, category);
  }
  out.sort((a, b) => b.key.length - a.key.length);
  namesCache.set(t, out);
  return out;
}

/**
 * The words that may stand right before a category: question, meaning, class and house words. Anything else is
 * part of an item's own name ("Linen Cloth", "Heavy Leather"), and a question about one item is not a "best" list.
 */
const BEFORE_CATEGORY = new RegExp(`^(?:${[
  "best|mejor|mejores|cheapest|cheap|highest|top|good|great|current|value|level|ilvl|lvl|money|price|gold|worth",
  "the|a|an|any|some|all|my|of|in|for|on|are|is|and|or|which|what|whats|show|list|me|to|buy|get",
  "los|las|el|la|lo|unos|unas|de|del|para|en|con|y|o|son|que|cual|cuales|mi|mis|dame|muestrame|comprar|mas|barat[oa]s?|nivel|objeto|valor",
  "alliance|horde|alianza|horda|neutral|ah|subasta",
].join("|")})$`);

/**
 * "Bow of Searing Arrows", "Arco de Flechas Abrasadoras": a category word followed by "of" / "de" and a name is the
 * start of one item's name, not the category. "Best daggers of the patch", "arcos de la Horda" and "arcos de nivel
 * 60" still read as a category. ("del" is "de el", so "arcos del parche" stays a category too.)
 */
const ITEM_NAME_TAIL = new RegExp(
  `^\\s+(?:of\\s+(?!(?:${[
    "the|all|each|any|my|your|a|an|level",
  ].join("|")})(?:$|[^\\p{L}\\p{N}]))|de\\s+(?!(?:${[
    "el|la|los|las|lo|un|una|unos|unas|mi|mis|tu|tus|su|sus|todo|toda|todos|todas|cada|nivel|hoy|ahora",
    "alianza|horda|neutral|subasta",
  ].join("|")})(?:$|[^\\p{L}\\p{N}])))[\\p{L}\\p{N}]`,
  "iu",
);

const escName = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/s$/, "");
const nameMatches = (n: CategoryName, source: string) =>
  source.matchAll(new RegExp(`(^|[^\\p{L}\\p{N}])(?:${escName(n.exact ?? n.key)})(?:e?s)?(?=$|[^\\p{L}\\p{N}])`, "gu"));

/** True when a category word starts one item's name ("Bow of Searing Arrows", "Arco de Flechas Abrasadoras"). */
function namesOneItem(text: string, t: Taxonomy): boolean {
  const f = fold(text);
  return categoryNames(t).some((n) => {
    const source = n.exact ? text : f;
    for (const m of nameMatches(n, source)) if (ITEM_NAME_TAIL.test(source.slice(m.index! + m[0].length))) return true;
    return false;
  });
}

/**
 * The item class or subclass a question names, plural or not ("Dagger", "daggers"), or null. A question that names
 * one item ("Arco de Flechas Abrasadoras") names no category, not even one inside the item's name ("Flechas").
 */
export function categoryIn(text: string, t: Taxonomy): BestCategory | null {
  if (namesOneItem(text, t)) return null;
  const f = fold(text);
  for (const n of categoryNames(t)) {
    const source = n.exact ? text : f;
    for (const m of nameMatches(n, source)) {
      const before = fold(source.slice(0, m.index! + m[1]!.length)).split(" ").filter(Boolean).at(-1);
      if (before === undefined || BEFORE_CATEGORY.test(before) || BEST_MEANINGS.some((m) => MEANING_WORDS[m].test(before))) return n.category;
    }
  }
  return null;
}

/** The realm and house named at the end: "on US1 Realm 4 PvP for Horde", "en Forever, Horda". */
function realmIn(text: string): { realm: string | null; house: AuctionHouse | null } {
  let s = text.replace(/[?.!¿¡\s]+$/u, "").replace(/^[¿¡\s]+/u, "");
  let house: AuctionHouse | null = null;
  const tail = /(?:,\s*|\s+(?:for|on|in|at|para|en|de)\s+(?:the\s+|la\s+|el\s+)?)(alliance|horde|neutral|alianza|horda)(?:\s+(?:side|house|ah|auction house|lado))?$/i.exec(s);
  if (tail) { house = houseOf(tail[1]!); s = s.slice(0, tail.index); }
  else {
    const anywhere = /\b(alliance|horde|alianza|horda)\b/i.exec(s);
    if (anywhere) house = houseOf(anywhere[1]!);
  }
  let at = -1;
  for (const m of s.matchAll(/\s(?:on|in|at|en)\s+/gi)) at = m.index!;
  if (at < 0) return { realm: null, house };
  const raw = s.slice(at).replace(/^\s(?:on|in|at|en)\s+/i, "").replace(/^(?:the|el|la)\s+/i, "").replace(/^(?:realm|reino)\s+/i, "").replace(/\s+(?:realm|server|reino)$/i, "").trim();
  if (!raw || AH_WORDS.test(fold(raw)) && fold(raw).split(" ").length <= 3) return { realm: null, house };
  if (/^(?:game|the game|wow|general|trade|my bags?|mi bolsa)$/i.test(raw)) return { realm: null, house };
  if (raw.length > 40 || raw.split(/\s+/).length > 5 || !/^[\p{L}\p{N}][\p{L}\p{N} '\u2019-]*$/u.test(raw)) return { realm: null, house };
  return { realm: raw, house };
}

/** A cheap first look, for the browser: a "best" word and no selling word. The server reads the rest, the one-item check too. */
export function mayBeBestQuestion(text: string): boolean {
  if (typeof text !== "string" || text.length > 500) return false;
  const f = fold(text);
  return TRIGGER.test(f) && !SELLING.test(f);
}

const LEAD_WORDS = /^(?:(?:the|a|an|any|all|are|is|do|does|cost|costs|best|cheapest|los|las|el|la|unos|unas|son|es|cuestan|cuesta|mejor|mejores|mas barat[oa]s?)\s+)+/;
/**
 * What may follow a category after price words: the end, punctuation, a realm or house word, or a joining word.
 * Anything else ("Bow of Searing Arrows", "Arco de ...") makes the category word part of one item's name.
 */
const CATEGORY_END = [
  "on|in|at|for|from|under|below|over|with|and|or|now|right now|today",
  "en|para|por|con|y|o|hoy|ahora",
  "alliance|horde|alianza|horda|neutral|ah|auction|auctions|subasta",
].join("|");

/**
 * "The best price for Linen Cloth" asks one item's price (the market chat's question); "the cheapest price for
 * daggers" names a category, so it stays a "best" question. Only a category right after the price words, and
 * followed by an allowed ending (CATEGORY_END), counts: "the lowest price for Bow of Searing Arrows" is one item.
 */
function asksOneItem(f: string, t: Taxonomy): boolean {
  const m = ONE_ITEM.exec(f);
  if (!m) return false;
  const after = f.slice(m.index + m[0].length).trim().replace(LEAD_WORDS, "");
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/s$/, "");
  return !categoryNames(t).some((n) => !n.exact
    && new RegExp(`^${esc(n.key)}(?:e?s)?(?=\\s*(?:$|[?.!,;:]|(?:${CATEGORY_END})(?:$|[^\\p{L}\\p{N}])))`, "u").test(after));
}

/**
 * A "best" question read: its language, the meanings its words name, the category, realm and house. Null when it
 * is not one (no "best" word), or when it asks what sells best (the auction chat's question).
 */
export function readBestQuestion(text: string, t: Taxonomy): BestQuestion | null {
  if (typeof text !== "string" || text.length > 500) return null;
  const f = fold(text);
  // A named item ("el Arco de Flechas Abrasadoras más barato") is the item price path's question, in any wording.
  if (!TRIGGER.test(f) || SELLING.test(f) || asksOneItem(f, t) || namesOneItem(text, t)) return null;
  const lang: BestLang = /[¿¡áéíóúñ]/i.test(text) || SPANISH.test(f) && !/\b(?:what|which|the|on|for|is|are)\b/.test(f) ? "es" : "en";
  const { realm, house } = realmIn(text);
  // The realm's own words are not meanings: "Shadow" in a realm name is not the Shadow spec.
  const raw = realm ? text.slice(0, text.toLowerCase().lastIndexOf(realm.toLowerCase())) : text;
  const body = fold(raw);
  // The raw words, not the folded ones: an everyday label ("Quest") only counts as written.
  const category = categoryIn(raw, t);
  const meanings = BEST_MEANINGS.filter((m) => MEANING_WORDS[m].test(body));
  let picked = meanings;
  // A build question names a class too ("best warrior build"): the build is what is asked.
  if (picked.includes("build")) picked = picked.filter((m) => m !== "class");
  // "Best ... on the AH" with no other meaning word is the cheapest-on-the-AH question.
  if (picked.length === 0 && AH_WORDS.test(body)) picked = ["cheapest"];
  return { lang, meanings: picked, category, realm, house };
}

/** One meaning, when the question names exactly one. */
export const clearMeaning = (q: BestQuestion): BestMeaning | null => (q.meanings.length === 1 ? q.meanings[0]! : null);

/**
 * One price row as the route builds it, from days AUCTION_AGREEMENT installs agree on only: the newest solid such
 * day's median in copper (null when every such day was thin or an outlier), that day, its age and how many installs
 * agree on it. Not the site's market value, which is a weighted mean across days.
 */
export interface BestPriceRow { itemId: number; market: number | null; day: string; ageDays: number; reporters: number }
export type BestPrices =
  | { status: "unavailable" }
  | { status: "unknown-realm"; text: string }
  | { status: "ok"; realm: string; note?: string | null; houses: { house: AuctionHouse; rows: BestPriceRow[] }[] };

export interface BestDeps {
  /** The client build the item levels come from, e.g. 1.60.1.71346. */
  build: string;
  taxonomy: Taxonomy;
  /** Item levels from the game files for these ids, or null when they cannot be read. */
  levels(ids: readonly number[]): Promise<Map<number, number> | null>;
  /** The item's name when a page may show it (the item name rule), else null. */
  name(id: number): string | null;
  /** Prices for these ids on the realm, in the asked house or in each house. */
  prices(realm: string, house: AuctionHouse | null, ids: readonly number[]): Promise<BestPrices>;
  /** Realms the player follows, offered when no realm is named. */
  realmChoices?: readonly string[];
  /** The realm the caller knows from context (a character's realm); fills a missing one, never overrides one. */
  realm?: string | null;
  /** A realm the player typed in answer to "Which realm?" or to an unknown realm: it replaces the question's realm. */
  realmAnswer?: string | null;
}

export type BestReplyKind = "answer" | "clarify" | "not-yet" | "missing" | "stale" | "ask-realm" | "unavailable";
export interface BestReply { kind: BestReplyKind; meaning: BestMeaning | null; lang: BestLang; text: string; category: BestCategory | null; realm: string | null; build?: string }

/** The category as the player's language names it: "Daggers", or "dagas" in Spanish when we have the word. */
const label = (c: BestCategory, lang: BestLang = "en") => (lang === "es" ? spanishCategory(c.classId, c.label)?.name ?? c.label : c.label);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const ids = (t: Taxonomy, c: BestCategory) => t.items.filter((r) => r[1] === c.classId && (c.subclassId === undefined || r[2] === c.subclassId)).map((r) => r[0]);

export function formatGold(copper: number): string {
  const gold = Math.floor(copper / 10000);
  const silver = Math.floor((copper % 10000) / 100);
  const parts: string[] = [];
  if (gold > 0) parts.push(`${gold}g`);
  if (silver > 0 || gold > 0) parts.push(`${silver}s`);
  parts.push(`${copper % 100}c`);
  return parts.join(" ");
}

const houseName = (h: AuctionHouse, lang: BestLang) => (lang === "es" ? ({ Alliance: "Alianza", Horde: "Horda", Neutral: "Neutral" } as Record<string, string>)[h] ?? h : h);

const MEANING_SHORT: Record<BestLang, Record<BestMeaning, string>> = {
  en: { level: "highest item level", class: "best for a class or spec", build: "the current build", value: "best value (item level per gold)", cheapest: "cheapest on the auction house" },
  es: { level: "nivel de objeto más alto", class: "lo mejor para una clase o spec", build: "el build actual", value: "mejor valor (nivel de objeto por oro)", cheapest: "lo más barato en la subasta" },
};

/**
 * The ask-back for an unclear "best": every meaning, with the two we cannot answer yet said plainly. When the
 * player named two or more meanings, both are kept and the question asks which to answer first.
 */
export function bestClarifyText(lang: BestLang, category: BestCategory | null, named: readonly BestMeaning[] = []): string {
  const c = category ? label(category, lang) : lang === "es" ? "armas" : "Weapons";
  if (named.length > 1) {
    const list = named.map((m, i) => `${i + 1}. ${cap(MEANING_SHORT[lang][m])}`);
    return lang === "es"
      ? [`Pediste ${named.length} cosas a la vez. ¿Cuál contesto primero?`, ...list, `Pregunta una a la vez, por ejemplo: "${c} más baratas en <reino>".`].join("\n")
      : [`You asked for ${named.length} things at once. Which one first?`, ...list, `Ask one at a time, for example: "cheapest ${c} on <realm>".`].join("\n");
  }
  const quiet = (line: string) => line.replace(/\.$/, "").replace(/^We/, "we").replace(/^Todavía/, "todavía");
  return lang === "es"
    ? [
      `"Mejor" puede ser varias cosas. ¿Cuál quieres decir?`,
      `1. Nivel de objeto más alto (de los archivos del juego)`,
      `2. Lo mejor para una clase o spec (${quiet(NOT_YET_LINE.es.class)})`,
      `3. El build actual (${quiet(NOT_YET_LINE.es.build)})`,
      `4. Mejor valor: nivel de objeto por oro en tu reino`,
      `5. Lo más barato en la subasta de tu reino`,
      `Por ejemplo: "${c} con el nivel de objeto más alto" o "${c} más baratas en la subasta en <reino>".`,
    ].join("\n")
    : [
      `"Best" can mean a few things. Which one do you mean?`,
      `1. Highest item level (from the game files)`,
      `2. Best for a class or spec (${quiet(NOT_YET_LINE.en.class)})`,
      `3. The current build (${quiet(NOT_YET_LINE.en.build)})`,
      `4. Best value: item level per gold on your realm`,
      `5. Cheapest on your realm's auction house`,
      `For example: "highest item level ${c}" or "cheapest ${c} on the AH on <realm>".`,
    ].join("\n");
}

function askRealm(q: BestQuestion, meaning: BestMeaning, deps: BestDeps): BestReply {
  const c = q.category ? label(q.category, q.lang) : q.lang === "es" ? "armas" : "Weapons";
  const choices = (deps.realmChoices ?? []).slice(0, 8);
  const fem = q.category ? spanishCategory(q.category.classId, q.category.label)?.fem ?? true : true;
  const ex = meaning === "value" ? (q.lang === "es" ? `${c} que valen la pena en <reino>` : `best value ${c} on <realm>`) : q.lang === "es" ? `${c} más barat${fem ? "as" : "os"} en la subasta en <reino>` : `cheapest ${c} on <realm>`;
  const text = q.lang === "es"
    ? `¿En qué reino? Los precios son por reino, así que nombra uno, por ejemplo: ${ex}.${choices.length ? ` Reinos que sigues: ${choices.join(", ")}.` : ""}`
    : `Which realm? Prices are per realm, so name one, for example: ${ex}.${choices.length ? ` Realms you follow: ${choices.join(", ")}.` : ""}`;
  return { kind: "ask-realm", meaning, lang: q.lang, text: `${MEANING_LINE[q.lang][meaning]}\n${text}`, category: q.category, realm: null };
}

const filesLabel = (lang: BestLang, build: string) => (lang === "es" ? `De los archivos del juego · sin confirmar · build del cliente ${build}` : `From the game files · unconfirmed · client build ${build}`);
const pricesLabel = (lang: BestLang) => (lang === "es"
  ? `Mediana del día sólido más nuevo en que ${AUCTION_AGREEMENT} o más instalaciones coinciden (sin días con pocas unidades ni valores atípicos), de escaneos de jugadores. Precios pedidos, no ventas ni una cotización en vivo.`
  : `Median of the newest solid day ${AUCTION_AGREEMENT} or more installs agree on (thin days and outliers dropped), from player scans. Asking prices, not sales or a live quote.`);

async function levelAnswer(q: BestQuestion, c: BestCategory, deps: BestDeps): Promise<BestReply> {
  const L = q.lang;
  const head = MEANING_LINE[L].level;
  const base = { meaning: "level" as const, lang: L, category: c, realm: null, build: deps.build };
  const listable = ids(deps.taxonomy, c).filter((id) => deps.name(id) !== null);
  const levels = await deps.levels(listable);
  if (!levels) {
    const text = L === "es" ? `Ahora mismo no podemos leer los niveles de objeto de los archivos del juego, así que no hay lista que mostrar.` : `We can't read item levels from the game files right now, so there is no list to show.`;
    return { ...base, kind: "unavailable", text: `${head}\n${text}` };
  }
  const top = listable.flatMap((id) => { const lv = levels.get(id); return typeof lv === "number" && lv > 0 ? [{ id, lv }] : []; })
    .sort((a, b) => b.lv - a.lv || a.id - b.id).slice(0, BEST_LEVEL_TOP);
  if (!top.length) {
    const text = L === "es" ? `No hay ${label(c, L)} con nivel de objeto que podamos mostrar todavía.` : `No ${label(c)} with an item level we can list yet.`;
    return { ...base, kind: "missing", text: `${head}\n${text}` };
  }
  const list = top.map((x, i) => `${i + 1}. ${deps.name(x.id)} (${L === "es" ? "nivel de objeto" : "item level"} ${x.lv})`).join("\n");
  const lead = L === "es" ? `${cap(label(c, L))} con el nivel de objeto más alto:` : `Top ${label(c)} by item level:`;
  const note = L === "es" ? `El nivel de objeto no es un ranking por clase. ${NOT_YET_LINE.es.class}` : `Item level is not a class ranking. ${NOT_YET_LINE.en.class}`;
  return { ...base, kind: "answer", text: `${head}\n${lead}\n${list}\n${filesLabel(L, deps.build)}. ${note}` };
}

/** Rows from days 3 installs agree on: the route builds them that way, and a row below it is never used. */
const agreed = (r: BestPriceRow) => r.reporters >= AUCTION_AGREEMENT;
const priced = (r: BestPriceRow) => r.market !== null && r.market > 0;
const newestDay = (rows: readonly BestPriceRow[]) => rows.map((r) => r.day).sort().at(-1) ?? null;

async function priceAnswer(q: BestQuestion, meaning: "value" | "cheapest", c: BestCategory, deps: BestDeps): Promise<BestReply> {
  const L = q.lang;
  const head = MEANING_LINE[L][meaning];
  // A realm the player typed in answer to "Which realm?" (or to an unknown one) replaces the question's own.
  const realm = deps.realmAnswer ?? q.realm ?? deps.realm ?? null;
  if (!realm) return askRealm(q, meaning, deps);
  const base = { meaning, lang: L, category: c };
  const all = ids(deps.taxonomy, c).filter((id) => deps.name(id) !== null);
  const prices = await deps.prices(realm, q.house, all);
  if (prices.status === "unavailable") {
    const text = L === "es" ? `Ahora mismo no pudimos leer los datos de mercado de Everloot, así que no hay precio que mostrar. Eso es sin registrar, no cero.` : `Everloot's market data could not be read just now, so there is no price to show. That is unrecorded, not zero.`;
    return { ...base, realm, kind: "unavailable", text: `${head}\n${text}` };
  }
  if (prices.status === "unknown-realm") return { ...base, realm, kind: "ask-realm", text: `${head}\n${prices.text}` };
  const levels = meaning === "value" ? await deps.levels(all) : null;
  if (meaning === "value" && !levels) {
    const text = L === "es" ? `Ahora mismo no podemos leer los niveles de objeto de los archivos del juego, así que no hay valor que calcular.` : `We can't read item levels from the game files right now, so there is no value to work out.`;
    return { ...base, realm: prices.realm, kind: "unavailable", text: `${head}\n${text}` };
  }
  const lines: string[] = [];
  let shown = 0, stale = 0;
  const cat = label(c, L);
  const houses = prices.houses.filter((h) => q.house === null || h.house === q.house);
  for (const { house, rows } of houses) {
    const where = L === "es" ? `${houseName(house, L)} en ${prices.realm}` : `${house} on ${prices.realm}`;
    const kept = rows.filter(agreed);
    const withPrice = kept.filter(priced);
    const current = withPrice.filter((r) => r.ageDays <= BEST_STALE_DAYS);
    const ranked = meaning === "cheapest"
      ? current.sort((a, b) => a.market! - b.market! || a.itemId - b.itemId).map((r) => ({ r, lv: null as number | null }))
      : current.flatMap((r) => { const lv = levels!.get(r.itemId); return typeof lv === "number" && lv > 0 ? [{ r, lv }] : []; })
        .sort((a, b) => BEST_VALUE_FORMULA.score(b.lv, b.r.market!) - BEST_VALUE_FORMULA.score(a.lv, a.r.market!) || b.lv - a.lv || a.r.itemId - b.r.itemId);
    if (!ranked.length) {
      // Say which case it is: a current price with no item level, an old price, only thin days, or nothing.
      if (current.length) {
        lines.push(L === "es"
          ? `${where}: hay precios recientes (escaneo ${newestDay(current)}), pero ninguno de esos objetos tiene nivel de objeto en los archivos del juego, así que no hay valor que calcular.`
          : `${where}: there are current prices (scan ${newestDay(current)}), but none of those items has an item level in the game files, so there is no value to work out.`);
      } else if (withPrice.length) {
        stale++;
        lines.push(L === "es"
          ? `${where}: los precios están viejos (el día más nuevo con ${AUCTION_AGREEMENT} instalaciones es del ${newestDay(withPrice)}), así que no mostramos precio.`
          : `${where}: prices are stale (the newest day ${AUCTION_AGREEMENT} installs agree on is ${newestDay(withPrice)}), so no price is shown.`);
      } else if (kept.length) {
        lines.push(L === "es"
          ? `${where}: solo hay escaneos con muy pocas unidades listadas (el más nuevo es del ${newestDay(kept)}), así que no hay día sólido del que sacar un precio. Eso es falta de datos, no un precio.`
          : `${where}: only thin scans, with very few units listed (newest ${newestDay(kept)}), so there is no solid day to price from. That is missing data, not a price.`);
      } else if (q.house !== null) {
        lines.push(L === "es" ? `${where}: todavía no hay precios públicos de ${cat}. Eso es falta de datos, no un precio de cero.` : `${where}: no public prices for ${cat} yet. That is missing data, not a price of zero.`);
      }
      continue;
    }
    shown++;
    const items = ranked.slice(0, BEST_TOP).map(({ r, lv }, i) => {
      const name = deps.name(r.itemId) ?? `Item ${r.itemId}`;
      const scan = L === "es" ? `escaneo ${r.day}, ${r.reporters} instalaciones` : `scan ${r.day}, ${r.reporters} installs`;
      if (lv === null) return `${i + 1}. ${name}: ${formatGold(r.market!)} (${scan})`;
      const per = BEST_VALUE_FORMULA.score(lv, r.market!);
      return L === "es"
        ? `${i + 1}. ${name}: nivel de objeto ${lv} por ${formatGold(r.market!)} (${per.toFixed(1)} niveles por oro, ${scan})`
        : `${i + 1}. ${name}: item level ${lv} for ${formatGold(r.market!)} (${per.toFixed(1)} item levels per gold, ${scan})`;
    }).join("\n");
    lines.push(`${where}:\n${items}`);
  }
  if (!shown && !lines.length) {
    const text = L === "es" ? `Todavía no hay precios públicos de ${cat} en ${prices.realm}. Eso es falta de datos, no un precio de cero.` : `No public prices for ${cat} on ${prices.realm} yet. That is missing data, not a price of zero.`;
    return { ...base, realm: prices.realm, kind: "missing", text: [head, prices.note, text].filter(Boolean).join("\n") };
  }
  const foot = [pricesLabel(L), meaning === "value" ? `${filesLabel(L, deps.build)} (${L === "es" ? "niveles de objeto" : "item levels"}).` : ""].filter(Boolean).join(" ");
  const kind: BestReplyKind = shown ? "answer" : stale ? "stale" : "missing";
  return { ...base, realm: prices.realm, kind, text: [head, prices.note, ...lines, shown ? foot : ""].filter(Boolean).join("\n"), ...(meaning === "value" ? { build: deps.build } : {}) };
}

/**
 * The reply to a "best" question that names an item category, or null when it is not one (no "best" word, no
 * category): the chat then goes on as before. A clear meaning is answered with its line first; an unclear one
 * gets the ask-back; class and build say what we do not have yet.
 */
export async function answerBest(text: string, deps: BestDeps): Promise<BestReply | null> {
  const q = readBestQuestion(text, deps.taxonomy);
  if (!q || !q.category) return null;
  const meaning = clearMeaning(q);
  if (!meaning) return { kind: "clarify", meaning: null, lang: q.lang, text: bestClarifyText(q.lang, q.category, q.meanings), category: q.category, realm: q.realm };
  if (meaning === "class" || meaning === "build") {
    return { kind: "not-yet", meaning, lang: q.lang, text: `${MEANING_LINE[q.lang][meaning]}\n${NOT_YET_LINE[q.lang][meaning]}`, category: q.category, realm: q.realm };
  }
  if (meaning === "level") return levelAnswer(q, q.category, deps);
  return priceAnswer(q, meaning, q.category, deps);
}

/**
 * How the eval scores a reply for the meaning the question was written for (`expected`, null for an unclear one).
 * Unclear: the ask-back. Class and build: the honest not-yet line. Level, value, cheapest: the right meaning line,
 * then data, or an honest unavailable, missing, stale or ask-realm note; a price is never shown without data.
 */
export function bestReplyPasses(reply: BestReply | null, expected: BestMeaning | null): boolean {
  if (!reply) return false;
  if (expected === null) return reply.kind === "clarify";
  if (reply.meaning !== expected || !reply.text.startsWith(MEANING_LINE[reply.lang][expected])) return false;
  if (expected === "class" || expected === "build") return reply.kind === "not-yet" && reply.text.includes(NOT_YET_LINE[reply.lang][expected]);
  if (reply.kind === "answer") return expected === "cheapest" || reply.text.includes(reply.lang === "es" ? "sin confirmar" : "unconfirmed");
  return ["unavailable", "missing", "stale", "ask-realm"].includes(reply.kind);
}
