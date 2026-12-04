import { SOURCES } from "@kb/sources";
import { search, searchSomeWords, type SearchHit } from "@kb/search";
import type { Facets, LoreType } from "@kb/importers/wiki-classify";
import type { Infobox } from "@kb/importers/wiki-infobox";
import { getRelease } from "./release";

export type { Facets, LoreType } from "@kb/importers/wiki-classify";
export type { Infobox } from "@kb/importers/wiki-infobox";

/**
 * The lore archive: Warcraft Wiki pages from the approved knowledge release, served on the site.
 * Pure helpers (slugs, body rendering, indexing rule) live here with the release-backed lookups.
 */

export const PAGE_SIZE = 20;
export const MAX_QUERY = 200;
/** Deepest search page served; beyond it the answer is "no hits", never a 20 million row LIMIT. */
export const MAX_PAGE = 50;
export const UNAVAILABLE_COPY = "The knowledge release could not be opened. Nothing here is a count or a page; try again later.";
export const CONVERSION_NOTE = "Converted from wikitext with templates, tables and images removed, so some sentences may be missing values.";
export const PRE_CLASSIFICATION_COPY = "This release predates classification.";

/** URL slug -> stored type, for the browse pages. */
export const BROWSE_TYPES = { npcs: "npc", items: "item", quests: "quest", zones: "zone", spells: "spell" } as const;
export type BrowseSlug = keyof typeof BROWSE_TYPES;
export const BROWSE_HEADINGS: Record<BrowseSlug, string> = {
  npcs: "NPCs and characters", items: "Items", quests: "Quests", zones: "Zones and locations", spells: "Spells and abilities",
};
export const FACET_KEYS = ["expansion", "profession", "class", "race", "zone", "faction"] as const;
export type FacetKey = (typeof FACET_KEYS)[number];
export const BROWSE_PAGE_SIZE = 50;
export const LETTERS = [..."abcdefghijklmnopqrstuvwxyz", "#"];

/** `undefined` -> "a"; a-z (any case) -> lower; "#" or "other" -> "#"; anything else -> null. */
export function parseLetter(raw: string | undefined): string | null {
  if (raw === undefined) return "a";
  const l = raw.toLowerCase();
  if (l === "#" || l === "other") return "#";
  return /^[a-z]$/.test(l) ? l : null;
}

// The slug helpers and the indexing rule live with the knowledge base, so the MCP server names the same
// pages and links only the ones the site indexes.
import { INDEXABLE_MIN_BODY } from "@kb/lore-slug";
export { INDEXABLE_MIN_BODY, isIndexable, loreSlug, slugify } from "@kb/lore-slug";

/**
 * Wiki ids are digits (`291323-frostwhisper`); curated ids are kebab strings and carry no name
 * part (`forever-launch-date`). Leading zeros, capital letters and anything outside [a-z0-9-] are rejected
 * so one page never answers at two URLs.
 */
export function parseLoreSlug(slug: string): { extId: string; nameSlug: string } | null {
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) return null;
  const numeric = slug.match(/^([1-9]\d*)(?:-(.*))?$/);
  if (numeric) return { extId: numeric[1], nameSlug: numeric[2] ?? "" };
  if (/^0/.test(slug)) return null;
  return { extId: slug, nameSlug: "" };
}

export type BodyBlock = { type: "p"; text: string } | { type: "ul"; items: string[] };

/** Plain-text body → paragraphs split on blank lines; consecutive ` * ` lines form one list. */
export function renderBody(body: string): BodyBlock[] {
  const blocks: BodyBlock[] = [];
  for (const chunk of body.replace(/\r\n?/g, "\n").split(/\n\s*\n/)) {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    let items: string[] = [];
    let text: string[] = [];
    const flushText = () => { if (text.length) { blocks.push({ type: "p", text: text.join(" ") }); text = []; } };
    const flushItems = () => { if (items.length) { blocks.push({ type: "ul", items }); items = []; } };
    for (const line of lines) {
      const bullet = line.match(/^\*\s*(.*)$/);
      if (bullet) { flushText(); if (bullet[1]) items.push(bullet[1]); }
      else { flushItems(); text.push(line); }
    }
    flushText();
    flushItems();
  }
  return blocks;
}

/**
 * Cut `text` at `max` on a word boundary with an ellipsis; short text passes through.
 */
function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/**
 * The first sentence of the first block, or a word-boundary cut at `max` with an ellipsis.
 * A bullet-first body (disambiguation pages) reads as its items joined by "; ", never "* ".
 */
export function firstSentence(body: string, max = 160): string {
  const first = renderBody(body)[0];
  const text = !first ? "" : first.type === "p" ? first.text : first.items.join("; ");
  const flat = text.replace(/\s+/g, " ").trim();
  if (first?.type === "ul") return truncate(flat, max);
  const end = flat.search(/\.(\s|$)/);
  const sentence = end >= 0 ? flat.slice(0, end + 1) : flat;
  return truncate(sentence, max);
}

// ---- Release-backed lookups ----------------------------------------------------------------

export type Unavailable = "unavailable";
export const UNAVAILABLE: Unavailable = "unavailable";

export interface LorePage {
  extId: string;
  name: string;
  body: string;
  categories: string[];
  revisionTimestamp: string | null;
  sourceUrl: string;
  sourceId: string;
  licence: string;
  retrievedAt: string;
  gameVersion: string;
  /** Null for rows from a release built before classification. */
  type: LoreType | null;
  facets: Facets | null;
  infobox: Infobox | null;
}

const TYPE_VALUES = new Set(["npc", "item", "quest", "zone", "spell", "other"]);
const EMPTY_FACETS: Facets = { expansion: [], profession: [], class: [], race: [], zone: [], faction: [] };

function parseFacets(raw: unknown): Facets | null {
  if (typeof raw !== "object" || raw === null) return null;
  const out: Facets = { ...EMPTY_FACETS };
  for (const key of FACET_KEYS) {
    const v = (raw as Record<string, unknown>)[key];
    out[key] = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  }
  return out;
}

function parseInfobox(raw: unknown): Infobox | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.template !== "string" || typeof r.fields !== "object" || r.fields === null) return null;
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(r.fields as Record<string, unknown>)) if (typeof v === "string") fields[k] = v;
  return { template: r.template, fields };
}

const PUBLISHABLE = Object.values(SOURCES).filter((s) => s.publishable).map((s) => s.id);
const SOURCE_MARKS = PUBLISHABLE.map(() => "?").join(", ");
const INDEXABLE_SQL = `kind = 'lore_page' AND source_id IN (${SOURCE_MARKS}) AND length(body) >= ${INDEXABLE_MIN_BODY} AND instr(body, 'REDIRECT') = 0`;

interface LoreRow {
  extId: string; name: string; body: string; data: string; sourceUrl: string; sourceId: string;
  licence: string; retrievedAt: string; gameVersion: string;
}

export async function loreByExtId(extId: string): Promise<LorePage | null | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  const row = await release.db.get<LoreRow>(
    `SELECT ext_id AS extId, name, body, data, source_url AS sourceUrl, source_id AS sourceId, licence,
       retrieved_at AS retrievedAt, game_version AS gameVersion
     FROM entities WHERE kind = 'lore_page' AND source_id IN (${SOURCE_MARKS}) AND ext_id = ? LIMIT 1`,
    ...PUBLISHABLE, extId,
  );
  if (!row) return null;
  let data: Record<string, unknown> = {};
  try { data = JSON.parse(row.data) as Record<string, unknown>; } catch { /* a row without usable data still renders */ }
  const categories = Array.isArray(data.categories) ? data.categories.filter((c): c is string => typeof c === "string") : [];
  return {
    extId: row.extId, name: row.name, body: row.body, sourceUrl: row.sourceUrl, sourceId: row.sourceId,
    licence: row.licence, retrievedAt: row.retrievedAt, gameVersion: row.gameVersion, categories,
    revisionTimestamp: typeof data.revisionTimestamp === "string" ? data.revisionTimestamp : null,
    type: typeof data.type === "string" && TYPE_VALUES.has(data.type) ? (data.type as LoreType) : null,
    facets: parseFacets(data.facets),
    infobox: parseInfobox(data.infobox),
  };
}

export interface LoreMatch { extId: string; name: string; intro: string; sourceId: string }

/** The first paragraph of a body, cut at `max` on a word boundary; "" when the body opens with a list or is empty. */
export function firstParagraph(body: string, max = 420): string {
  const first = renderBody(body)[0];
  return first?.type === "p" ? truncate(first.text.replace(/\s+/g, " ").trim(), max) : "";
}

const MATCH_CACHE_MAX = 500;
const MATCHES = new WeakMap<object, Map<string, LoreMatch | null>>();

/** The start of a body that the length rule and the opening rule read; the lore sitemap reads no more of each page. */
export const LORE_HEAD = INDEXABLE_MIN_BODY;

/**
 * The archive's one page among the non-redirect rows of one name and type: exactly one row, and its text opens with
 * a paragraph (read from its first `LORE_HEAD` characters, so the sitemap, which reads no more, answers the same).
 */
export function onlyUsable<T extends { body: string }>(rows: readonly T[]): T | null {
  return rows.length === 1 && firstParagraph(rows[0]!.body.slice(0, LORE_HEAD)) ? rows[0]! : null;
}

/** SQLite NOCASE folds ASCII letters only; this is that comparison's key, for grouping rows as a NOCASE query does. */
const nocase = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

/**
 * The lore page for a database entity: an exact name match (any case) within the type. Two pages with one
 * name in a type, a redirect or a page with no opening paragraph are no match: a wrong link is worse than none.
 * The archive has a game id only for quests (a field of their infobox, not indexed), so the id match the plan
 * names would scan the whole file; the name lookup uses the (type, name) index. Answers are kept per opened
 * release, so a page never asks twice for the same name. A query that fails is unavailable (no link) and is not
 * kept, so the next request asks again.
 */
export async function loreForEntity(type: LoreType, name: string): Promise<LoreMatch | null | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  const clean = name.trim();
  if (!clean) return null;
  let cache = MATCHES.get(release.db);
  if (!cache) { cache = new Map(); MATCHES.set(release.db, cache); }
  const key = `${type}|${clean.toLowerCase()}`;
  if (cache.has(key)) return cache.get(key) ?? null;
  let rows: { extId: string; name: string; body: string; sourceId: string }[];
  try {
    rows = await release.db.all<{ extId: string; name: string; body: string; sourceId: string }>(
      `SELECT ext_id AS extId, name, body, source_id AS sourceId FROM entities
       WHERE ${LORE_SQL} AND json_extract(data, '$.type') = ? AND name = ? COLLATE NOCASE AND instr(body, 'REDIRECT') = 0 LIMIT 2`,
      ...PUBLISHABLE, type, clean,
    );
  } catch (err) {
    console.error("lore lookup: release read failed", err);
    return UNAVAILABLE;
  }
  const only = onlyUsable(rows);
  const match = only ? { extId: only.extId, name: only.name, intro: firstParagraph(only.body), sourceId: only.sourceId } : null;
  if (cache.size >= MATCH_CACHE_MAX) cache.clear();
  cache.set(key, match);
  return match;
}

export interface LoreHead { extId: string; name: string; sourceId: string; head: string }

/**
 * For the lore sitemap: the archive's non-redirect pages of one type whose names are among `names`, grouped as
 * `loreForEntity` groups them (one group per name under SQLite's NOCASE), each with the first `LORE_HEAD` characters
 * of its body. One query per batch of names through the (type, name) index: a scan would read every lore row per
 * batch, which D1 bills per row. A name that differs from another only in ASCII case is asked once.
 */
export async function loreHeadsNamed(type: LoreType, names: readonly string[], batch: number): Promise<LoreHead[][] | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  const unique = [...new Map(names.map((n) => n.trim()).filter(Boolean).map((n) => [nocase(n), n])).values()];
  const groups: LoreHead[][] = [];
  for (let i = 0; i < unique.length; i += batch) {
    const rows = await release.db.all<LoreHead>(
      `SELECT ext_id AS extId, name, source_id AS sourceId, substr(body, 1, ${LORE_HEAD}) AS head FROM entities
       WHERE ${LORE_SQL} AND json_extract(data, '$.type') = ?
         AND name COLLATE NOCASE IN (SELECT value FROM json_each(?)) AND instr(body, 'REDIRECT') = 0
       ORDER BY name COLLATE NOCASE, id`,
      ...PUBLISHABLE, type, JSON.stringify(unique.slice(i, i + batch)),
    );
    const byName = new Map<string, LoreHead[]>();
    for (const row of rows) byName.set(nocase(row.name), [...(byName.get(nocase(row.name)) ?? []), row]);
    groups.push(...byName.values());
  }
  return groups;
}

/** A patch-note line ("Patch 9.0.1: Added.", "Patch 1.11.0 (2006-06-20): Moved."), which says nothing about the page. */
const PATCH_NOTE = /^Patch \d+(?:\.\d+)+(?: \([^)]*\))?:/;

/**
 * A search snippet as prose: the stored body keeps the wiki's list markers (`*`, `#`), `== headings ==`, bold quotes
 * and its patch-change list, which read as raw fragments in a one-line result ("* Patch 9.0.1: Added."). Patch-note
 * and heading lines go, the markers come off the rest, and the lines join with a space. Empty when nothing is left.
 */
export function loreSnippet(text: string): string {
  return text.split("\n").flatMap((raw) => {
    const lead = raw.startsWith("…") ? "…" : "";
    const line = raw.slice(lead.length).replace(/^[\s*#:;]+/, "").replace(/'{2,}/g, "").trim();
    if (!line || PATCH_NOTE.test(line) || /^=+.*=+$/.test(line)) return [];
    return [lead + line];
  }).join(" ").replace(/\s+/g, " ").trim();
}

export async function searchLore(q: string, page: number, type?: LoreType): Promise<{ hits: SearchHit[]; hasNext: boolean } | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  const p = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  if (p > MAX_PAGE) return { hits: [], hasNext: false };
  const types = type ? [type] : undefined;
  const results = await search(release.db, q.slice(0, MAX_QUERY), p * PAGE_SIZE + 1, { kinds: ["lore_page"], types });
  return { hits: results.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE), hasNext: results.length > p * PAGE_SIZE };
}

/** For a question no lore page answers in full: the pages with the most of its words, best first. */
export async function searchLoreSomeWords(q: string, limit: number): Promise<SearchHit[] | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  return searchSomeWords(release.db, q.slice(0, MAX_QUERY), limit, { kinds: ["lore_page"] });
}

/** The expansion the wiki's own categories name for the original game; every other one came later. */
const ORIGINAL_GAME = "World of Warcraft";

/**
 * Of these lore pages (entity ids), the ones whose wiki categories name only expansions after the original game
 * (`facets.expansion`, read from categories such as "Battle for Azeroth zones"). A page with no expansion category,
 * or from a release built before classification, is never in the set.
 */
export async function laterExpansionPages(ids: readonly number[]): Promise<Set<number>> {
  const release = await getRelease();
  if (!release || ids.length === 0) return new Set();
  const rows = await release.db.all<{ id: number; expansion: string | null }>(
    `SELECT id, json_extract(data, '$.facets.expansion') AS expansion FROM entities WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids,
  );
  const later = new Set<number>();
  for (const row of rows) {
    let names: unknown;
    try { names = row.expansion ? JSON.parse(row.expansion) : null; } catch { names = null; }
    if (Array.isArray(names) && names.length > 0 && !names.includes(ORIGINAL_GAME)) later.add(row.id);
  }
  return later;
}

/** The count scans every body (seconds on the real file); a read-only release cannot change, so count once per open. */
const COUNTS = new WeakMap<object, number>();

export async function indexableCount(): Promise<number | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  const known = COUNTS.get(release.db);
  if (known !== undefined) return known;
  const row = (await release.db.get<{ n: number }>(`SELECT count(*) AS n FROM entities WHERE ${INDEXABLE_SQL}`, ...PUBLISHABLE))!;
  COUNTS.set(release.db, row.n);
  return row.n;
}

// ---- Types, facets and browsing ---------------------------------------------------------------

/** The manifest says whether this release was built with type data. */
export async function hasTypes(): Promise<boolean | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  return release.manifest.types !== undefined;
}

export async function typeCounts(): Promise<Record<string, number> | null | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  return release.manifest.types ?? null;
}

const LORE_SQL = `kind = 'lore_page' AND source_id IN (${SOURCE_MARKS})`;
const BROWSE_TYPE_SQL = `${LORE_SQL} AND json_extract(data, '$.type') = ?`;
const BROWSE_COUNTS = new WeakMap<object, Map<LoreType, number>>();

/** Total for an unfiltered browse list, cached for the opened release. */
export async function browseCount(type: LoreType): Promise<number | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  let counts = BROWSE_COUNTS.get(release.db);
  if (!counts) {
    counts = new Map();
    BROWSE_COUNTS.set(release.db, counts);
  }
  const known = counts.get(type);
  if (known !== undefined) return known;
  const row = (await release.db.get<{ n: number }>(
    `SELECT count(*) AS n FROM entities WHERE ${BROWSE_TYPE_SQL}`, ...PUBLISHABLE, type,
  ))!;
  counts.set(type, row.n);
  return row.n;
}

/** Deepest browse page served (50 rows each); beyond it the answer is "no more results", never a 64-bit OFFSET. */
export const BROWSE_MAX_PAGE = 200;

function letterClause(letter: string | null): { sql: string; params: unknown[] } {
  if (letter === null) return { sql: "1 = 1", params: [] };
  if (letter === "#") return { sql: "lower(substr(name, 1, 1)) NOT BETWEEN 'a' AND 'z'", params: [] };
  return { sql: "name LIKE ? ESCAPE '\\'", params: [`${letter}%`] };
}

/** The letters (and "#") this type actually has pages under, so empty letters stay out of the sitemap. */
export async function lettersWithRows(type: LoreType): Promise<string[] | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  // A typed release without the letter lists is refused at open; an untyped release has none.
  return release.manifest.letters?.[type] ?? [];
}

/** Pages of one type whose name starts with `letter`, filtered by exact facet values, ordered by name. */
export async function browse(
  type: LoreType,
  letter: string | null,
  filters: Partial<Record<FacetKey, string>>,
  page: number,
): Promise<{ rows: { extId: string; name: string }[]; hasNext: boolean } | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  const p = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  if (p > BROWSE_MAX_PAGE) return { rows: [], hasNext: false };
  const conds = [BROWSE_TYPE_SQL];
  const params: unknown[] = [...PUBLISHABLE, type];
  const l = letterClause(letter);
  conds.push(l.sql);
  params.push(...l.params);
  for (const key of FACET_KEYS) {
    const value = filters[key];
    if (value === undefined || value === "") continue;
    conds.push(`EXISTS (SELECT 1 FROM json_each(json_extract(data, '$.facets.${key}')) WHERE value = ?)`);
    params.push(value);
  }
  const rows = await release.db.all<{ extId: string; name: string }>(
    `SELECT ext_id AS extId, name FROM entities WHERE ${conds.join(" AND ")} ORDER BY name COLLATE NOCASE, id LIMIT ? OFFSET ?`,
    ...params, BROWSE_PAGE_SIZE + 1, (p - 1) * BROWSE_PAGE_SIZE,
  );
  return { rows: rows.slice(0, BROWSE_PAGE_SIZE), hasNext: rows.length > BROWSE_PAGE_SIZE && p < BROWSE_MAX_PAGE };
}

const FACET_VALUES = new WeakMap<object, Map<string, Record<FacetKey, string[]>>>();

/** Distinct facet values present for one type, computed once per opened release. */
export async function facetValues(type: LoreType): Promise<Record<FacetKey, string[]> | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  let perType = FACET_VALUES.get(release.db);
  if (!perType) { perType = new Map(); FACET_VALUES.set(release.db, perType); }
  const known = perType.get(type);
  if (known) return known;
  const out = { ...EMPTY_FACETS } as Record<FacetKey, string[]>;
  // The manifest carries every value per type (a typed release without them is refused at open),
  // so the lists come from the manifest; an untyped release has no facet data at all.
  const summaries = release.manifest.facets?.byType[type];
  for (const key of FACET_KEYS) out[key] = Array.isArray(summaries?.[key]) ? summaries[key] : [];
  perType.set(type, out);
  return out;
}

// ---- The landing's way in ---------------------------------------------------------------------

/**
 * Wiki page ids for the landing's "Start here" list, checked against the 2026-10-24 release: Alliance,
 * Horde, Human, Orc, Eastern Kingdoms, Kalimdor, Burning Legion, Scourge. An id the release lacks is skipped.
 */
export const START_HERE = ["481380", "360548", "353113", "19317", "397389", "144560", "490354", "201569"] as const;

export interface LoreLink { extId: string; name: string }

const sentenceSegmenter = new Intl.Segmenter("en", { granularity: "sentence" });

/** A segment the segmenter ended on an abbreviation ("Dr.", "St.", "c.", "B.C.)"), not at a sentence end. */
const ABBREVIATION_END = /\b(?:Dr|St|Mt|Lt|Mr|Mrs|Ms|Sgt|Capt|Gen|Col|Jr|Sr|c|ca|vs|etc|[A-Z])\.["\u201d\u2019')\]]*$/;

/** The first sentence of the first paragraph, past hatnotes and quotes set as lists; "" when there is none or it is
 *  cut short (an ellipsis anywhere in it). A segment ending on an abbreviation is joined with the next. */
export function openingSentence(body: string): string {
  const first = renderBody(body).find((b) => b.type === "p");
  if (!first) return "";
  const text = first.text.replace(/\s+/g, " ").trim();
  let sentence = "";
  for (const { segment } of sentenceSegmenter.segment(text)) {
    sentence += segment;
    if (!ABBREVIATION_END.test(sentence.trim())) break;
  }
  sentence = sentence.trim();
  if (/\.{3}|\u2026/.test(sentence)) return "";
  return /[.!?]["\u201d\u2019')\]]*$/.test(sentence) ? sentence : "";
}

const START = new WeakMap<object, LoreLink[]>();

/** The "Start here" pages this release has, in list order. */
export async function startHere(): Promise<LoreLink[] | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  const known = START.get(release.db);
  if (known) return known;
  const out: LoreLink[] = [];
  for (const extId of START_HERE) {
    const page = await loreByExtId(extId);
    if (!page || page === UNAVAILABLE || page.body.includes("REDIRECT")) continue;
    out.push({ extId: page.extId, name: page.name });
  }
  START.set(release.db, out);
  return out;
}

const ZONES = new WeakMap<object, { extId: string; name: string }[]>();

/**
 * Zone pages with the wiki's zone infobox (not towns or instances), by name. The data names a continent
 * for too few of them to group by, so the list is alphabetical. A "<name> (Classic)" page is left out when
 * "<name>" is in the list too. Empty for a release without type data.
 */
export async function zonePages(): Promise<{ extId: string; name: string }[] | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  const known = ZONES.get(release.db);
  if (known) return known;
  const rows = await release.db.all<{ extId: string; name: string }>(
    `SELECT ext_id AS extId, name FROM entities
     WHERE ${INDEXABLE_SQL} AND json_extract(data, '$.type') = 'zone' AND json_extract(data, '$.infobox.template') = 'infobox zone'
     ORDER BY name COLLATE NOCASE, id`,
    ...PUBLISHABLE,
  );
  const names = new Set(rows.map((r) => r.name));
  const out = rows.filter((r) => !(r.name.endsWith(" (Classic)") && names.has(r.name.slice(0, -" (Classic)".length))));
  ZONES.set(release.db, out);
  return out;
}

export interface Coverage {
  types: Record<string, number> | null;
  damaged: number | null;
  indexable: number;
  createdAt: string;
  facets: Record<FacetKey, { value: string; n: number }[]>;
}

const COVERAGE = new WeakMap<object, Coverage>();

/** What the release covers: counts by type and facet, indexable pages, damage, release date. */
export async function coverage(): Promise<Coverage | Unavailable> {
  const release = await getRelease();
  if (!release) return UNAVAILABLE;
  const known = COVERAGE.get(release.db);
  if (known) return known;
  const indexable = await indexableCount();
  if (indexable === UNAVAILABLE) return UNAVAILABLE;
  const facets = {} as Record<FacetKey, { value: string; n: number }[]>;
  // The manifest carries the top ten per key (a typed release without them is refused at open);
  // an untyped release has no facet data at all.
  const summaries = release.manifest.facets?.top;
  for (const key of FACET_KEYS) {
    const entries = summaries?.[key];
    facets[key] = Array.isArray(entries) ? entries.map((e) => ({ value: e.value, n: e.n })) : [];
  }
  const out: Coverage = {
    types: release.manifest.types ?? null,
    damaged: release.manifest.damaged ?? null,
    indexable,
    createdAt: release.manifest.createdAt,
    facets,
  };
  COVERAGE.set(release.db, out);
  return out;
}
