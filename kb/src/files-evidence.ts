/**
 * The game files as an evidence kind: what the committed game-data files (web/src/data/game-data) say about
 * the instances, bosses, zones, flight masters, mounts, achievements and talents a question names. Ids and
 * facts with a link to the page, never the files' own text: achievement descriptions and criteria stay on
 * the page, as docs/DATA_POLICY.md asks of game text through the API and MCP. Every piece is labelled
 * found in game files, unconfirmed, with its build. The question bank's eval asked for this: 87% of
 * achievement and 56% of mount questions resolved nowhere in the 2023 wiki
 * (docs/evals/question-eval-2026-10-27-aliases.md).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { GAME_DATA_CREDIT, LICENCE, SITE, TALENT_CLASSES } from "@everloot/protocol";
import { CLIENT_LABEL } from "./edges.js";
import { FlightMap, flightPathClaim } from "./flight-evidence.js";
import { readFrenchLookup } from "./french.js";
import { slugify } from "./lore-slug.js";
import { expandAliases } from "./name-aliases.js";
import { allTerms, askingWord } from "./search.js";

export type FilesFactKind = "instance" | "boss" | "zone" | "flight" | "mount" | "achievement" | "talent";

/** Requested gameplay predicates. A subject mention or an arbitrary number is not an answer. */
const PREDICATES: readonly [string, RegExp, RegExp][] = [
  ["flight destination", /^[¿\s]*(?:how (?:do|can) i fly to|c[oó]mo (?:vuelo|volar) a)\b/i, /: (?:destination flight master in\b|punto de vuelo en\b|point de vol à\s)/i],
  ["history", /\b(?:(?:price|auction|market)\s+(?:history|historical|trend)|(?:history|historical|trend|historial)\s+(?:of\s+)?(?:price|prices|auction|market|precio|precios))\b/i, /\b(?:history|trend)\b[^.]*\d{4}-\d{2}-\d{2}/i],
  ["class", /\b(?:which class|clase)\b/i, /\b\p{L}+(?: \p{L}+)? talent\b/iu],
  ["riding skill", /\b(?:riding|ride|equitaci[oó]n)\b/i, /\briding skill\s+\d/i],
  ["profession leveling", /\bhow (?:do|can) i level\b|\bc[oó]mo (?:subo|subir)\b/i, /: to gain skill, /i],
  ["profession recipes", /^[¿\s]*(?:what can\s+make|qu[eé] puedo hacer con)\s*[?!.]*$/i, /\brecipes produce items\b/i],
  // The last form is a bare "VC level": one word (or nothing, once the subject's name is removed) then "level".
  ["level", /\b(?:(?:what|which)\s+levels?(?!\s+\d)|(?<!to )levels?\s+(?:of|range|requirement)|de qu[eé] nivel)\b|^[¿\s]*(?:\S+\s+)?levels?\s*[?!.]*$/i, /\blevels?\s+\d/i],
  ["drop source", /\b(?:drop|drops|dropped|loot|dropea|suelta)\b/i, /\b(?:dropped from|drops from|loot from|obtained from|reward from)\b/i],
  ["acquisition", /\b(?:obtain|acquire|consigo)\b|how (?:do|can) i get\b(?!\s+(?:to|from|there|back|exalted|honored|revered|friendly)\b)/i, /\b(?:taught by|riding skill|criteria|dropped from|drops from|loot from|obtained from|reward from)\b/i],
  ["vendor", /\b(?:vendor|buy|sells|comprar|vende)\b/i, /\b(?:sold by|sells|vendor)\b.*\d|\b(?:sold by|sells)\s+\p{L}/iu],
  ["price", /\b(?:price|cost|precio|cuesta)\b|\bworth\b(?!\s+it\b)|cu[aá]nto vale|how much (?:is|are)\b/i, /\b(?:price|cost|value)\b[^.]*\d+\s*(?:copper|silver|gold|c\b|s\b|g\b)/i],
  ["bosses", /\b(?:bosses|jefes)\b/i, /\bboss(?:es)?\s*:\s*\p{L}/iu],
  // "how do I get to BWL" asks the way in; acquisition above leaves "get to" out for this.
  ["location", /\b(?:where|entrance|d[oó]nde|entrada)\b|^[¿\s]*how (?:do|can) i get to\b/i, /\b(?:entered from|was seen (?:in|on)|flight master in|zone of)\b|\b(?:under|located in|in)\s+(?!the game files)\p{Lu}/u],
];

const SPANISH_CURRENT_LEVEL = /^[¿\s]*(?:qu[eé]\s+nivel\s+(?:es|son|tiene|tienen)|cu[aá]l\s+es\s+(?:el\s+)?nivel(?:\s+actual)?\s+de)\b/i;
const HISTORICAL_LEVEL = /\b(?:wiki|lore|hist[oó]ric[oa]s?|antes|originalmente|classic|vanilla|20\d\d)\b|\barchivos?\b(?!\s+del juego)/i;

/** Remove subject names before interpreting question words (including names containing colons). */
export function requestedPredicate(question: string, names: readonly string[] = []): string | undefined {
  let rest = readFrenchLookup(question)?.query ?? question;
  for (const name of [...names].sort((a, b) => b.length - a.length)) {
    if (name && rest.toLowerCase().includes(name.toLowerCase())) rest = rest.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${escape(name)}(?=$|[^\\p{L}\\p{N}])`, "giu"), " ");
  }
  if (/\b(?:best|mejor)\b/i.test(rest)) return undefined;
  if (/\b(?:where|d[oó]nde)\b.*\b(?:riding|ride|equitaci[oó]n)\b/i.test(rest)) return "location";
  const spanishCurrentLevel = SPANISH_CURRENT_LEVEL.test(rest) && !HISTORICAL_LEVEL.test(rest);
  return PREDICATES.find(([name, asked]) => asked.test(rest) || (name === "level" && spanishCurrentLevel))?.[0];
}

export function claimSubject(question: string, claim: string): string {
  const prefixes = [...claim.matchAll(/:/g)].map((m) => claim.slice(0, m.index));
  return prefixes.reverse().find((name) => mentions(question, name)) ?? "";
}

export function claimAnswers(question: string, claim: string, name: string | null = requestedPredicate(question, [claimSubject(question, claim)]) ?? null): boolean {
  if (/not available from permitted facts|unrecorded|no .* reached|known (?:item|NPC);/i.test(claim)) return false;
  const predicate = PREDICATES.find(([key]) => key === name);
  if (name === "location" && /: a zone\b/.test(claim)) {
    // A zone's continent says where it is, not the way there.
    if (/^[¿\s]*how (?:do|can) i get to\b/i.test(question)) return false;
    const words = new Set(allTerms(claimSubject(question, claim)).split(" "));
    const extra = allTerms(question).split(" ").filter((t) => !askingWord(t) && !words.has(t) && !/^(?:dónde|donde|queda|está|esta|es|en|de|la|el)$/.test(t));
    if (extra.length) return false;
  }
  return predicate ? predicate[2].test(claim) : false;
}

export interface FilesFact {
  kind: FilesFactKind;
  name: string;
  /** One short statement of ids and facts, no file text. */
  claim: string;
  /** The everloot.app page that shows it, absolute; absent when none shows it yet. */
  url?: string;
}

export interface FilesIndex {
  /** The build the facts come from, as the files name it ("1.60.1.70634"). */
  build: string;
  /** When the files were read. */
  extractedAt: string | null;
  facts: FilesFact[];
  /** Zone names by map id, the released zones only, so an observed position can name its zone. */
  zones?: Readonly<Record<number, string>>;
  /** Each dungeon and raid with the level its entrance gives, for "what dungeon at level 30". */
  instances?: readonly { name: string; level: number; raid: boolean }[];
  /**
   * Every boss name the encounter file lists, on any map, each once. The boss facts above cover only maps with an
   * entrance, since an answer names the instance; a boss on a map the files give no name is still a game-file
   * subject, so the question eval resolves boss names against this list. Names only, unconfirmed like the rest.
   */
  bosses?: readonly string[];
  flightMap?: FlightMap;
  professions?: readonly {
    name: string; items: number[]; build: string; asOf: string | null;
    starter?: { spellId: number; min: number; yellow: number; grey: number };
  }[];
}

/** The committed game-data files, already parsed; each optional, so the index grows as files land. */
export interface GameDataFiles {
  map?: unknown;
  encounters?: unknown;
  mounts?: unknown;
  achievements?: unknown;
  recipes?: unknown;
  /** One catalog per class, keyed by its slug. */
  talents?: Readonly<Record<string, unknown>>;
}

const rec = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const segment = (id: number, name: string) => { const words = slugify(name); return words ? `${id}-${words}` : String(id); };

const GATHERING: Readonly<Record<string, string>> = {
  Herbalism: "gather herbs you can pick at your current skill, then move to harder herbs as your skill rises.",
  Mining: "mine deposits at your current skill, then move to harder deposits as your skill rises.",
  Skinning: "skin creatures you can handle at your current skill, then move to higher-level creatures as your skill rises.",
  Fishing: "fish in waters suited to your current skill. Use the guide's locations to choose where to fish.",
};

function buildProfessions(files: GameDataFiles): NonNullable<FilesIndex["professions"]> {
  const recipes = rec(files.recipes);
  const build = str(rec(recipes?.build)?.version);
  if (!build) return [];
  const asOf = str(rec(recipes?.build)?.extractedAt) || null;
  return arr(recipes?.professions).flatMap((p) => {
    const profession = rec(p);
    const name = str(profession?.name);
    if (!name) return [];
    const rows = arr(profession?.recipes).map(arr);
    const items = [...new Set(rows.map((row) => num(row[1])))].filter((item): item is number => item !== undefined && item > 0);
    const starter = rows.flatMap(([rawSpell, , rawMin, rawYellow, rawGrey]) => {
      const spellId = num(rawSpell); const min = num(rawMin); const yellow = num(rawYellow); const grey = num(rawGrey);
      return spellId && min && yellow && grey && min < yellow && grey >= yellow ? [{ spellId, min, yellow, grey }] : [];
    }).sort((a, b) => a.min - b.min)[0];
    return [{ name, items, build, asOf, ...(starter ? { starter } : {}) }];
  });
}

/** Builds the index from the parsed files. Facts are in file order, so the index is the same on every run. */
export function buildFilesIndex(files: GameDataFiles): FilesIndex {
  const facts: FilesFact[] = [];
  let build = "";
  let extractedAt: string | null = null;
  const stamp = (b: unknown) => {
    const r = rec(b);
    if (r && !build) { build = str(r.version); extractedAt = str(r.extractedAt) || null; }
  };

  const map = rec(files.map);
  const mapSource = rec(map?.source);
  stamp(mapSource);
  const zoneName = new Map<number, string>();
  const continents = new Map<number, string>();
  for (const c of arr(map?.continents)) { const r = rec(c); const id = num(r?.id); const name = str(r?.name); if (id !== undefined && name) continents.set(id, name); }
  for (const z of arr(map?.zones)) {
    const r = rec(z); const id = num(r?.uiMapId); const name = str(r?.name);
    if (id === undefined || !name) continue;
    zoneName.set(id, name);
    const continent = continents.get(num(r?.continentId) ?? -1);
    facts.push({ kind: "zone", name, claim: `${name}: a zone${continent ? ` of ${continent}` : ""}, in the game files.`, url: `${SITE}/database/zones/${segment(id, name)}` });
  }
  const encounters = rec(rec(files.encounters)?.instances);
  stamp(rec(files.encounters)?.build);
  const seenInstance = new Set<number>();
  const instances: { name: string; level: number; raid: boolean }[] = [];
  for (const e of arr(map?.entrances)) {
    const r = rec(e); const id = num(r?.mapId); const name = str(r?.name);
    if (id === undefined || !name || seenInstance.has(id)) continue;
    seenInstance.add(id);
    const kind = r?.raid === true ? "raid" : r?.raid === false ? "dungeon" : "instance";
    const min = num(r?.minLevel); const max = num(r?.maxLevel);
    if (min !== undefined && kind !== "instance") instances.push({ name, level: min, raid: kind === "raid" });
    const level = min !== undefined && max !== undefined ? (min === max ? `level ${min}` : `levels ${min} to ${max}`) : "";
    const zone = zoneName.get(num(r?.uiMapId) ?? -1);
    const bosses = arr(encounters?.[String(id)]);
    const url = `${SITE}/database/instances/${segment(id, name)}`;
    // Encounter names in order (docs/DATA_POLICY.md, "Game-file facts in answers"), each once: the files repeat a boss
    // per difficulty (Blackfathom Deeps lists 21 rows for 9 names), and which difficulty Forever uses is not known.
    const names = [...new Set(bosses.map((b) => str(rec(b)?.name)).filter(Boolean))];
    facts.push({
      kind: "instance", name,
      claim: `${name}: a ${kind}${level ? `, ${level}` : ""}${zone ? `, entered from ${zone}` : ""}${names.length ? `; the files name ${names.length} ${names.length === 1 ? "boss" : "bosses"}: ${names.join(", ")}` : ""}.`,
      url,
    });
    names.forEach((bossName, i) => {
      facts.push({ kind: "boss", name: bossName, claim: `${bossName}: boss ${i + 1} of ${names.length} in ${name}, in the game files.`, url });
    });
  }
  // A node in a zone the map holds back (unreleased, DATA_POLICY "held-back zones") is left out altogether, name and zone.
  const heldBack = new Set(arr(map?.heldBackZones).map((z) => num(rec(z)?.uiMapId)));
  for (const f of arr(map?.flightNodes)) {
    const r = rec(f); const name = str(r?.name).split(",")[0]!.trim();
    if (!name || heldBack.has(num(r?.uiMapId))) continue;
    const zone = zoneName.get(num(r?.uiMapId) ?? -1);
    facts.push({ kind: "flight", name, claim: `${name}: a flight master${zone ? ` in ${zone}` : ""}, in the game files.`, url: `${SITE}/map` });
  }

  const mounts = rec(files.mounts);
  stamp(mounts?.build);
  for (const [id, m] of Object.entries(rec(mounts?.mounts) ?? {})) {
    const r = rec(m); const name = str(r?.name);
    if (!name) continue;
    const riding = num(r?.ridingSkill); const spell = num(r?.spellId);
    const skill = riding === 0 ? ", riding skill 0 for this mount type (no type-level requirement)" : riding ? `, riding skill ${riding}` : "";
    facts.push({
      kind: "mount", name,
      claim: `${name}: a mount (id ${id})${skill}${spell ? `, taught by spell ${spell}` : ""}, in the game files.`,
      url: `${SITE}/tools/collections?view=mounts`,
    });
  }

  const achievements = rec(files.achievements);
  stamp(achievements?.build);
  for (const [id, a] of Object.entries(rec(achievements?.achievements) ?? {})) {
    const r = rec(a); const title = str(r?.title);
    if (!title) continue;
    const points = num(r?.points) ?? 0; const criteria = arr(r?.criteria).length;
    facts.push({
      kind: "achievement", name: title,
      claim: r?.statistic === true
        ? `${title}: a statistic the game keeps (a counter, not an achievement to earn); the criteria text is on its page.`
        : `${title}: an achievement, ${points} points${criteria ? `, ${criteria} criteria` : ""}; the criteria text is on its page.`,
      url: `${SITE}/database/achievements/${segment(Number(id), title)}`,
    });
  }

  for (const [slug, catalog] of Object.entries(files.talents ?? {})) {
    const c = rec(catalog);
    stamp(c?.build);
    const className = str(c?.className) || slug;
    const classUrl = (TALENT_CLASSES as readonly string[]).includes(slug) ? `${SITE}/tools/talents/${slug}` : undefined;
    for (const tree of arr(c?.trees)) {
      const treeName = str(rec(tree)?.name);
      for (const node of arr(rec(tree)?.nodes)) for (const entry of arr(rec(node)?.entries)) {
        const r = rec(entry); const name = str(r?.name);
        if (!name) continue;
        const ranks = num(r?.maxRanks);
        facts.push({ kind: "talent", name, claim: `${name}: a ${className} talent${treeName ? ` in the ${treeName} tree` : ""}${ranks ? `, up to ${ranks} ranks` : ""}, in the game files.`, ...(classUrl ? { url: classUrl } : {}) });
      }
    }
  }
  const flightMap = mapSource?.product === "wowf" && str(mapSource.version) ? FlightMap.safeParse(map) : undefined;
  const professions = buildProfessions(files);
  const bosses = [...new Set(Object.values(encounters ?? {}).flatMap((list) => arr(list).map((b) => str(rec(b)?.name)).filter(Boolean)))];
  return {
    build, extractedAt, facts, zones: Object.fromEntries(zoneName), instances,
    ...(bosses.length ? { bosses } : {}), ...(professions.length ? { professions } : {}), ...(flightMap?.success ? { flightMap: flightMap.data } : {}),
  };
}

const readJson = (path: string): unknown => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined);

/** The index from the files on disk (the kb commands); the site builds it from its imports instead. */
export function readFilesIndex(gameDataDir: string): FilesIndex {
  const talentsDir = join(gameDataDir, "talents");
  const talents: Record<string, unknown> = {};
  if (existsSync(talentsDir)) for (const f of readdirSync(talentsDir).filter((n) => n.endsWith(".json")).sort()) talents[f.replace(/\.json$/, "")] = readJson(join(talentsDir, f));
  return buildFilesIndex({
    map: readJson(join(gameDataDir, "map.json")),
    encounters: readJson(join(gameDataDir, "client-encounters.json")),
    mounts: readJson(join(gameDataDir, "client-mounts.json")),
    achievements: readJson(join(gameDataDir, "client-achievements.json")),
    recipes: readJson(join(gameDataDir, "client-recipes.json")),
    talents,
  });
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ASCII = /^[\x00-\x7f]*$/;
function mentions(question: string, name: string): boolean {
  // Most file names are absent from a question. Avoid compiling thousands of Unicode boundary
  // regexps on a cold Worker just to reject them. ASCII case folding agrees with /iu; non-ASCII
  // stays on the original path (e.g. Kelvin's sign and long s also match K and S under /iu).
  if (ASCII.test(question) && ASCII.test(name) && !question.toLowerCase().includes(name.toLowerCase())) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escape(name)}(?=$|[^\\p{L}\\p{N}])`, "iu").test(question);
}

const nameWordsCache = new WeakMap<FilesIndex, Set<string>>();
/** Every word of every name the files carry: a question's spelling of them is never read as another word. */
export function filesNameWords(index: FilesIndex | null): ReadonlySet<string> {
  if (!index) return new Set();
  let words = nameWordsCache.get(index);
  if (!words) {
    words = new Set(index.facts.flatMap((f) => allTerms(f.name).split(" ")).filter(Boolean));
    nameWordsCache.set(index, words);
  }
  return words;
}

/** The evidence shape answer_sources returns, built here so the two files agree on the label and the source. */
export interface FilesEvidence {
  claim: string;
  kind: "files";
  source: { title: string; url: string };
  licence: string;
  asOf: string | null;
  url?: string;
  /**
   * How answer_sources places the piece, never shown: "answer" when it answers the whole question (the dungeons for a
   * level), so archive pages that only share its words are left out; "place" for a zone the question only mentions
   * ("the warlock trainer in Undercity"), which goes after the pages that answer.
   */
  role?: "answer" | "place";
}

function filesSource(index: Pick<FilesIndex, "build">): FilesEvidence["source"] {
  return { title: `WoW: Forever game files, build ${index.build || "unrecorded"} (${CLIENT_LABEL})`, url: `${SITE}/database/download` };
}

export function professionEvidence(question: string, index: FilesIndex | null): Omit<FilesEvidence, "kind" | "role"> & { kind: "files" | "curated" } | undefined {
  const query = allTerms(question);
  const level = /^(?:how (?:do|can) i level|c[oó]mo (?:subo|subir)) (.+)$/.exec(query);
  const makes = /^what can (.+) make$|^qu[eé] puedo hacer con (.+)$/.exec(query);
  const name = level?.[1] ?? makes?.[1] ?? makes?.[2];
  if (!name) return;
  const profession = index?.professions?.find((p) => allTerms(p.name) === name);
  if (!profession) return;
  const { starter, items } = profession;
  const url = `${SITE}/tools/professions/${slugify(profession.name)}`;
  const gathering = Object.hasOwn(GATHERING, profession.name) ? GATHERING[profession.name] : undefined;
  if (level && gathering) {
    const guide = `${url}/gathering`;
    return { kind: "curated", claim: `${profession.name}: To gain skill, ${gathering}`, url: guide,
      source: { title: profession.name, url: guide }, licence: LICENCE, asOf: null };
  }
  const claim = level
    ? starter && `To gain skill, craft recipes that can still give skill-ups. The files list recipe spell ${starter.spellId} from skill ${starter.min}, yellow at ${starter.yellow} and grey at ${starter.grey}. Use the guide to pick a recipe for your current skill.`
    : items.length && `Its recipes produce items such as ${items.slice(0, 3).join(", ")} (item IDs). See the profession page for recipe names, ranks and materials.`;
  if (!claim) return;
  return { kind: "files", claim: `${profession.name}: ${claim}`, url, source: filesSource(profession), licence: GAME_DATA_CREDIT, asOf: profession.asOf };
}

export function flightPathEvidence(question: string, index: FilesIndex | null): FilesEvidence | undefined {
  if (!index?.flightMap) return;
  const answer = flightPathClaim(question, index.flightMap);
  if (answer) return {
    url: answer.url,
    claim: !index.build ? answer.claim : answer.language === "fr"
      ? `${answer.claim} Version de WoW: Forever : ${index.build}.`
      : answer.language === "es"
      ? `${answer.claim} Versión de WoW: Forever ${index.build}.`
      : `${answer.claim} From WoW: Forever build ${index.build}.`,
    kind: "files",
    source: filesSource(index),
    licence: GAME_DATA_CREDIT,
    asOf: index.extractedAt,
  };
}

/** Words that ask about flying ("how do I fly to", "cómo vuelo a"): then a flight master is part of the answer. */
const FLYING = /\b(?:fly|flying|flies|flight|flights|flightmaster|gryphon|gryphons|wind ?riders?|hippogryphs?|bats?|taxi|vuelo|vuelos|vuela|volar|grifos?)\b/i;

/**
 * Words that still ask about the place itself: "where is Thunder Bluff", "what level is Westfall", and the Spanish
 * the question bank asks ("de qué nivel es Durotar", "dónde queda Lakeshire").
 */
const ABOUT_PLACE = new Set([
  "located", "location", "zone", "city", "capital", "level", "levels", "map", "go", "reach", "continent", "area", "region",
  "de", "del", "el", "la", "los", "las", "en", "es", "a", "al", "qué", "que", "dónde", "donde", "queda", "está", "esta",
  "nivel", "cómo", "como", "llego", "llegar", "ir", "zona", "ciudad", "mapa",
]);

/** Whether the question is about the zone itself: no topic word is left once its name is taken out. */
function aboutPlace(question: string, name: string): boolean {
  const rest = question.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${escape(name)}(?=$|[^\\p{L}\\p{N}])`, "giu"), " ");
  return allTerms(rest).split(" ").filter(Boolean).every((t) => askingWord(t) || ABOUT_PLACE.has(t));
}

const LEVEL = /\b(?:level|lvl|lv)\s*(\d{1,2})\b|\b(\d{1,2})\s*(?:level|lvl)\b/i;
/** How far from the asked level a dungeon still counts as near it, and how many the answer names. */
const NEAR_LEVELS = 7;
const MAX_LISTED = 5;

/** "what dungeon at level 30": the dungeons (raids, when asked for) whose entrance level is nearest it, from the files. */
function instancesForLevel(question: string, index: FilesIndex): string | null {
  const wantsRaid = /\braids?\b/i.test(question);
  if (!wantsRaid && !/\b(?:dungeons?|instances?)\b/i.test(question)) return null;
  const m = LEVEL.exec(question);
  const level = m ? Number(m[1] ?? m[2]) : NaN;
  if (!(level >= 1 && level <= 99)) return null;
  const all = (index.instances ?? []).filter((i) => i.raid === wantsRaid);
  if (!all.length) return null;
  const kind = wantsRaid ? "raid" : "dungeon";
  const near = all
    .filter((i) => Math.abs(i.level - level) <= NEAR_LEVELS)
    .sort((a, b) => Math.abs(a.level - level) - Math.abs(b.level - level) || a.level - b.level)
    .slice(0, MAX_LISTED);
  if (near.length) return `${wantsRaid ? "Raids" : "Dungeons"} near level ${level}, by the level each entrance gives in the game files: ${near.map((i) => `${i.name} (${i.level})`).join(", ")}.`;
  // Nothing near is an answer too: say where the game's range starts and ends rather than leave it to unrelated pages.
  const byLevel = [...all].sort((a, b) => a.level - b.level);
  const low = byLevel[0]!; const high = byLevel.at(-1)!;
  return `No ${kind} in the game files is near level ${level}: their entrances give levels from ${low.level} (${low.name}) to ${high.level} (${high.name}).`;
}

/**
 * The facts whose names the question mentions as whole words, longest names first so "Blackrock Depths"
 * wins over "Blackrock" and a boss named like its instance is not counted twice; at most `limit`. A question
 * for a dungeon at a level gets the list first.
 */
export function filesEvidence(question: string, index: FilesIndex | null, limit: number): FilesEvidence[] {
  if (!index || !index.facts.length || limit <= 0) return [];
  // "where is BRD" names Blackrock Depths: the short forms expand before the facts are matched, as in search.
  const q = expandAliases(question.trim()).text;
  if (!q) return [];
  const source = filesSource(index);
  const out: FilesEvidence[] = [];
  const list = instancesForLevel(q, index);
  if (list) out.push({ claim: list, kind: "files", source, licence: GAME_DATA_CREDIT, asOf: index.extractedAt, url: `${SITE}/database/instances`, role: "answer" });
  const flying = FLYING.test(q);
  // "Stormwind" is how players say the zone named Stormwind City.
  const named = (f: FilesFact) => mentions(q, f.name) || (f.kind === "zone" && / City$/.test(f.name) && mentions(q, f.name.slice(0, -5)));
  // A flight master answers a question about flying, or about the place it is named after ("where is Lakeshire").
  const matched = index.facts.filter((f) => f.name.length >= 3 && named(f) && (f.kind !== "flight" || flying || aboutPlace(q, f.name)));
  matched.sort((a, b) => b.name.length - a.name.length);
  const seen = new Set<string>();
  for (const f of matched) {
    if (out.length >= limit) break;
    // One per thing, not per name: a talent two classes share is two facts, and both are the answer.
    if (seen.has(f.claim)) continue;
    seen.add(f.claim);
    out.push({
      claim: f.claim, kind: "files", source, licence: GAME_DATA_CREDIT, asOf: index.extractedAt,
      ...(f.url ? { url: f.url } : {}),
      ...(f.kind === "zone" && !aboutPlace(q, f.name) && !aboutPlace(q, f.name.replace(/ City$/, "")) ? { role: "place" as const } : {}),
    });
  }
  return out;
}
