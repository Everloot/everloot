import { AwsClient } from "aws4fetch";
import { defaultEdgeStore, edgeGeneration, logGameDataRead, readEdgeFile, writeEdgeFile, type GameDataCaller, type GameDataOutcome } from "@/lib/game-data-edge-cache";
import type { EdgeCacheStore } from "@/lib/cf-edge-cache";
import { keepRead, type KeptRead, readShared, type SharedReads } from "@/lib/shared-read";
import { z } from "zod";
import { CLASSES } from "@/design/tokens";
import type { BuffTable } from "@/data/game-data/raid";
import { withBagSlots } from "@/lib/bags";
import { itemTipText, qualityColor } from "@/lib/item-names";
import { iconTable, type IconsById } from "@/lib/icon-table";
import { ICON_CATEGORIES, type PoiIcons } from "@/lib/map-marks";
import { assetPath, assetsBaseUrl, MANIFEST_SCHEMA } from "@/lib/talents/assets";
import type { ItemRecord } from "@kb/assets/items";
import { worldToMap } from "@kb/world-coords";
import { mayShowName } from "@kb/item-name-rule";
import { mayShowQuestTitle, mayShowSetName, mayShowSpellName } from "@kb/game-name-rule";
import type { EdgeKind } from "@kb/edges";
import type { LegacyPerkCatalog } from "@kb/legacy-perks/catalog";
import { LEGACY_EFFECTS_FILE, LegacyEffectsFile, legacyEffectsFolder } from "@kb/legacy-perks/effects-file";

// Blizzard's icons, item tooltip facts and map pictures across the site (docs/DATA_POLICY.md,
// "Blizzard's icons, tooltip text and window frame"; docs/ASSETS.md). Server-side only: pages call it
// while rendering and pass ready URLs down. The API, MCP and data downloads never import it
// (talents/assets.test.ts checks that).
//
// Two sources:
// - The public asset folder at NEXT_PUBLIC_GAME_ASSETS_URL (the talent calculator's): manifest.json,
//   icons and map pictures.
// - A private bucket, read with a read-only key (GAME_DATA_*, server-only), for the item tooltip facts.
//   They hold every named item in the build, released or not, so they are never public; a page asks for
//   the items players have reported and nothing else.
// With either unset, or anything that cannot be read in time, the readers here return null or an empty
// map, and each page keeps its text-only look.

/** How long a page keeps a manifest or an item file before reading it again. Each build has its own folder. */
export const REVALIDATE_SECONDS = 3600;
/** A slow bucket must not hold a page up: past this, the page renders without the art. */
export const FETCH_TIMEOUT_MS = 2500;

const Rect = z.object({ left: z.number(), top: z.number(), right: z.number(), bottom: z.number() });
const Pic = z.object({ file: assetPath, width: z.number().int().positive(), height: z.number().int().positive() });
const Text = z.object({ text: z.string(), unresolved: z.array(z.string()) });

// Every section is optional, so a manifest from before this reader (talent art only) still parses.
const site = z.object({
  schema: z.literal(MANIFEST_SCHEMA),
  label: z.string(),
  build: z.object({ version: z.string().min(1) }),
  classes: z.record(z.string(), z.object({
    name: z.string(), icon: assetPath.nullable(),
    trees: z.array(z.object({ name: z.string().nullable(), icon: assetPath.nullable() })),
  })).default({}),
  professions: z.record(z.string(), z.object({ name: z.string(), icon: assetPath.nullable() })).default({}),
  // The icon tables (spellIcons, familyIcons, currencyIcons, petIcons, achievementIcons) are read by `iconTable`, not here.
  maps: z.record(z.string(), z.object({
    file: assetPath, small: z.object({ file: assetPath }).nullable().default(null),
    kind: z.enum(["continent", "zone"]), name: z.string(), continentId: z.number().int(), heldBack: z.boolean(), rect: Rect,
  })).default({}),
  // Reviewed interior floor art, keyed by the instance's game MapID. Images are in the same build folder as zone art.
  instanceMaps: z.record(z.string(), z.array(Pic.extend({
    floorId: z.number().int().positive(), name: z.string().min(1), heldBack: z.boolean(),
  }))).default({}),
  // Talent entries by trait definition id: their names, icons and tooltip text (the talent calculator's).
  spells: z.record(z.string(), z.object({ name: z.string().nullable(), icon: assetPath.nullable(), description: Text.nullable() })).default({}),
  spellTips: z.record(z.string(), z.object({ name: z.string().nullable(), description: Text.nullable() })).default({}),
  loadingScreens: z.record(z.string(), Pic.extend({
    small: Pic.nullable().default(null), kind: z.enum(["continent", "dungeon", "raid"]), name: z.string(), heldBack: z.boolean(),
  })).default({}),
  races: z.record(z.string(), z.object({ name: z.string(), female: Pic.nullable(), male: Pic.nullable() })).default({}),
  factions: z.record(z.string(), Pic).default({}),
  // The world map's legend icons by category id ("flight"): the game's own minimap pieces.
  poi: z.record(z.string(), Pic).default({}),
  logo: Pic.nullable().default(null),
});

export interface MapArt {
  uiMapId: number; kind: "continent" | "zone"; name: string; continentId: number; heldBack: boolean;
  url: string;
  /** A small copy for the zoomed-out view; null in an upload that has none. */
  smallUrl: string | null;
  rect: z.infer<typeof Rect>;
}

export interface SiteAssets {
  base: string;
  /** The game build the files came from, and the label every game file fact carries. */
  version: string;
  label: string;
  /** By class slug ("warrior"): icon URL and the talent trees in the client's order with their icon URLs. */
  classes: Map<string, { name: string; icon: string | null; trees: { name: string | null; icon: string | null }[] }>;
  /** By profession name in lower case; only professions that have an icon. */
  professions: Map<string, { name: string; icon: string }>;
  /** Spell id -> icon URL: every named spell with an icon. */
  spellIcons: IconsById;
  /** Pet family id -> icon URL. */
  familyIcons: IconsById;
  /** Currency id -> icon URL. */
  currencyIcons: IconsById;
  /** Companion pet species id -> icon URL. */
  petIcons: IconsById;
  /** Achievement id -> icon URL; empty until an asset upload carries them. */
  achievementIcons: IconsById;
  maps: MapArt[];
  instanceMaps?: Map<number, InstanceFloorArt[]>;
  /** Raid buff spell id -> name and tooltip text. */
  spellTips: Map<number, SpellText>;
  /** Talent trait definition id -> name, icon URL and tooltip text. */
  talents: Map<number, SpellText & { icon: string | null }>;
  /** By game map id: the loading screen of a continent, dungeon or raid. */
  loadingScreens: Map<number, LoadingArt>;
  /** By race name in lower case: the race icons. */
  races: Map<string, { name: string; female: string | null; male: string | null }>;
  /** "alliance", "horde" -> emblem URL. */
  factions: Map<string, string>;
  /** Map legend category id ("flight") -> the game's own minimap icon for it. */
  poi: Map<string, string>;
  /** The game's own WoW: Forever logo, from its interface files; null when the upload has none. */
  logo: { url: string; width: number; height: number } | null;
}

export interface SpellText { name: string | null; text: string | null; partial: boolean }

export interface InstanceFloorArt { floorId: number; name: string; heldBack: boolean; url: string; width: number; height: number }

export interface LoadingArt {
  mapId: number; name: string; kind: "continent" | "dungeon" | "raid"; heldBack: boolean;
  url: string; width: number;
  /** A small copy for phones and thumbnails; null in an upload that has none. */
  small: { url: string; width: number } | null;
}

/** A file inside the asset folder. */
export const assetUrl = (base: string, file: string) => `${base}/${file}`;
/** An icon by its name in the manifest ("123.webp"). */
export const iconUrl = (base: string, name: string) => assetUrl(base, `icons/${name}`);
/** An item's icon by the file data id its record carries. */
export const itemIconUrl = (base: string, fileId: number) => iconUrl(base, `${fileId}.webp`);
/** The game's question mark (INV_Misc_QuestionMark) in the same folder: the icon of an item whose own is missing. */
export const unknownItemIcon = (base: string) => itemIconUrl(base, 134400);
/** The shard that holds an item. */
export const itemShard = (itemId: number, shardSize: number) => Math.floor(itemId / shardSize);
/** The build folder, the last part of the asset URL ("wow_classic_beta-70450-84bea423"); the private bucket uses the same name. */
export function buildFolder(base: string): string | null {
  try {
    const last = new URL(base).pathname.split("/").filter(Boolean).pop();
    return last && /^[A-Za-z0-9_.-]+$/.test(last) && last !== ".." ? last : null;
  } catch {
    return null;
  }
}

/** Reads a manifest. Null for anything that is not a valid one, so a bad upload leaves the text-only pages. */
export function parseSiteManifest(json: unknown, base: string): SiteAssets | null {
  const parsed = site.safeParse(json);
  if (!parsed.success) return null;
  const m = parsed.data;
  const raw = json as Record<string, unknown>;
  const isPath = (name: string) => assetPath.safeParse(name).success;
  const icons = (key: "spellIcons" | "familyIcons" | "currencyIcons" | "petIcons" | "achievementIcons") =>
    iconTable(raw[key], base, iconUrl, isPath);
  const spellIcons = icons("spellIcons"), familyIcons = icons("familyIcons"), currencyIcons = icons("currencyIcons");
  const petIcons = icons("petIcons"), achievementIcons = icons("achievementIcons");
  if (!spellIcons || !familyIcons || !currencyIcons || !petIcons || !achievementIcons) return null;
  const icon = (name: string | null) => (name ? iconUrl(base, name) : null);
  const professions = new Map<string, { name: string; icon: string }>();
  for (const [key, p] of Object.entries(m.professions)) if (p.icon) professions.set(key.toLowerCase(), { name: p.name, icon: iconUrl(base, p.icon) });
  const byId = <T, U>(record: Record<string, T>, f: (v: T, id: number) => U) =>
    new Map(Object.entries(record).filter(([id]) => /^\d+$/.test(id)).map(([id, v]) => [Number(id), f(v, Number(id))] as const));
  const tip = (s: { name: string | null; description: z.infer<typeof Text> | null }): SpellText =>
    ({ name: s.name, text: s.description?.text ?? null, partial: (s.description?.unresolved.length ?? 0) > 0 });
  const url = (p: z.infer<typeof Pic> | null) => (p ? assetUrl(base, p.file) : null);
  return {
    base, version: m.build.version, label: m.label,
    classes: new Map(Object.entries(m.classes).map(([key, c]) => [key.toLowerCase(), { name: c.name, icon: icon(c.icon), trees: c.trees.map((t) => ({ name: t.name, icon: icon(t.icon) })) }])),
    professions, spellIcons, familyIcons, currencyIcons, petIcons, achievementIcons,
    maps: Object.entries(m.maps).filter(([id]) => /^\d+$/.test(id)).map(([id, a]) => ({
      uiMapId: Number(id), kind: a.kind, name: a.name, continentId: a.continentId, heldBack: a.heldBack,
      url: assetUrl(base, a.file), smallUrl: a.small ? assetUrl(base, a.small.file) : null, rect: a.rect,
    })),
    instanceMaps: byId(m.instanceMaps, (floors) => floors.map(({ file, ...floor }) => ({ ...floor, url: assetUrl(base, file) }))),
    spellTips: byId(m.spellTips, tip),
    talents: byId(m.spells, (s) => ({ ...tip(s), icon: icon(s.icon) })),
    loadingScreens: byId(m.loadingScreens, (l, mapId) => ({
      mapId, name: l.name, kind: l.kind, heldBack: l.heldBack, url: assetUrl(base, l.file), width: l.width,
      small: l.small ? { url: assetUrl(base, l.small.file), width: l.small.width } : null,
    })),
    races: new Map(Object.entries(m.races).map(([key, r]) => [key.toLowerCase(), { name: r.name, female: url(r.female), male: url(r.male) }])),
    factions: new Map(Object.entries(m.factions).map(([key, f]) => [key.toLowerCase(), assetUrl(base, f.file)])),
    poi: new Map(Object.entries(m.poi).map(([key, p]) => [key, assetUrl(base, p.file)])),
    logo: m.logo ? { url: assetUrl(base, m.logo.file), width: m.logo.width, height: m.logo.height } : null,
  };
}

const siteAssets = new Map<string, KeptRead<SiteAssets>>();
/** Manifest reads in progress. Exported for tests, which put a dead one in. */
export const pendingSiteAssets: SharedReads<SiteAssets | null> = new Map();
/** For tests: forget manifest reads. */
export const forgetSiteAssets = () => { siteAssets.clear(); pendingSiteAssets.clear(); };

/**
 * Fetches and reads one manifest per build URL and hour. Failures stay retryable and never throw. Pages that ask while
 * another page reads it share that read, but never depend on it (shared-read.ts): each answers within FETCH_TIMEOUT_MS.
 */
export async function loadSiteAssets(base: string | null = assetsBaseUrl(), fetcher: typeof fetch = fetch): Promise<SiteAssets | null> {
  if (!base) return null;
  const kept = () => {
    const hit = siteAssets.get(base);
    return hit && Date.now() - hit.at < REVALIDATE_SECONDS * 1000 ? hit : undefined;
  };
  return readShared<SiteAssets | null>(pendingSiteAssets, base, FETCH_TIMEOUT_MS, null, () => kept()?.value, async (timeoutMs, order) => {
    let value: SiteAssets | null = null;
    try {
      const res = await fetcher(`${base}/manifest.json`, {
        headers: { accept: "application/json" }, next: { revalidate: REVALIDATE_SECONDS }, signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) value = parseSiteManifest(await res.json(), base);
    } catch {
      value = null;
    }
    if (value) keepRead(siteAssets, base, { at: Date.now(), value, order }, kept(), () => false);
    // Another page's read may have found it while this one failed.
    return value ?? kept()?.value ?? null;
  });
}

/** Whether `loadSiteAssets` answered null because its read failed, not because no asset URL is set. */
export const siteAssetsFailed = (assets: SiteAssets | null, base: string | null = assetsBaseUrl()): boolean => assets === null && base !== null;

/* ---------- Items, from the private bucket ---------- */

/**
 * Reads one JSON file from the private bucket by its path: null when there is no such file, PRIVATE_UNREACHABLE
 * when the bucket could not be read (an error, a timeout, an answer other than 200 or 404).
 */
export interface PrivateStore {
  /** `caller` names the reader of an item file, for the sampled read count only. */
  read(path: string, caller?: GameDataCaller): Promise<unknown | null>;
  /**
   * `read` through `parse`, for a file every reader parses the same way (a names file): the store keeps what `parse`
   * returned instead of the file, so an instance does not hold a names file beside the Map built from it. `parse` runs
   * once per read of the file, on the file as read. Optional: a store without it is read with `read` (`readParsed`).
   */
  readParsed?<T>(path: string, parse: (raw: unknown) => T, caller?: GameDataCaller): Promise<T | null | typeof PRIVATE_UNREACHABLE>;
  /**
   * For a reader that found a broken record in a file it got from this store: the file is asked for again a minute after
   * it was read, here and on every instance that shares the copy, instead of within the hour. Until then the shared copy
   * still answers, so a record that stays broken costs one download a minute, not one per instance.
   */
  distrust?(path: string): Promise<void>;
}
/** A private read that failed, as opposed to a file that is not there. Readers that only want the file see a non-object. */
export const PRIVATE_UNREACHABLE: unique symbol = Symbol("private bucket unreachable");
/** A present file that does not match its schema. */
export const PRIVATE_MALFORMED: unique symbol = Symbol("private file malformed");

// Signed requests differ every time, so the fetch cache cannot keep them; this does, per server instance.
// `distrusted`: a reader found a broken record in it (`PrivateStore.distrust`), so it is kept RETRY_MS, not the hour.
interface PrivateKept extends KeptRead<unknown | null> { distrusted?: boolean }
const kept = new Map<string, PrivateKept>();
// The read of each file in progress. Pages that ask for a file while it is being read wait on that read, so a burst of
// item pages on a new instance downloads and parses the 1.3 MB names file once instead of once per page (20 copies at
// once ran the isolate out of memory). The value is then the same object, and a names file is parsed once.
// A file read through `readParsed` is kept, and read, under its URL with PARSED after it.
// Exported for tests, which put a dead read in.
export const privateReads: SharedReads<unknown | null> = new Map();
const PARSED = "#parsed";
const RETRY_MS = 60_000;
// The shared copy of a file with a broken record is under its path with BROKEN after it, with the time it was read. The
// file's own shared copy is then `null`, which no reader accepts as a file.
const BROKEN = "#broken";
/** For tests: forget what the private bucket returned. */
export const forgetPrivateReads = () => { kept.clear(); privateReads.clear(); forgetItemLevels(); };

/** A shared copy under BROKEN: the file's text and when it was read. Null when there is none. */
function brokenCopy(copy: string | null): { at: number; text: string } | null {
  try {
    const { at, text } = JSON.parse(copy ?? "null") as { at: unknown; text: unknown };
    return typeof at === "number" && typeof text === "string" ? { at, text } : null;
  } catch {
    return null;
  }
}
/** Whether a file's text holds `value`. */
function sameJson(text: string, value: unknown): boolean {
  try { return JSON.stringify(JSON.parse(text)) === JSON.stringify(value); } catch { return false; }
}
/** Whether a read brought no usable file, though there may be one. A 404 (null) is an answer. */
const unusable = (value: unknown) => value === PRIVATE_UNREACHABLE || value === PRIVATE_MALFORMED;

/**
 * The private bucket from GAME_DATA_S3_ENDPOINT, GAME_DATA_BUCKET, GAME_DATA_ACCESS_KEY_ID and
 * GAME_DATA_SECRET_ACCESS_KEY (GAME_DATA_REGION optional). Null when any is unset: item tooltips then do not show.
 */
export function privateStoreFromEnv(env: Record<string, string | undefined> = process.env, fetcher?: typeof fetch, edge: EdgeCacheStore | null = defaultEdgeStore()): PrivateStore | null {
  const endpoint = env.GAME_DATA_S3_ENDPOINT?.trim();
  // "" only when unset, which the check below refuses.
  const bucket: string = env.GAME_DATA_BUCKET?.trim() ?? "";
  const accessKeyId = env.GAME_DATA_ACCESS_KEY_ID?.trim(), secretAccessKey = env.GAME_DATA_SECRET_ACCESS_KEY?.trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey || !/^https?:\/\//.test(endpoint)) return null;
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: env.GAME_DATA_REGION?.trim() || "auto" });
  const root = `${endpoint.replace(/\/+$/, "")}/${encodeURIComponent(bucket)}`;
  /**
   * Withdraws the shared copy of `entry`'s file. A file with a broken record is shared as BROKEN instead; one that a later
   * read replaced under `key`, also while this writes, is not shared at all, so the next instance asks the bucket.
   */
  async function withdraw(path: string, key: string, entry: PrivateKept, text: string, generation: number): Promise<void> {
    const replaced = () => { const now = kept.get(key); return now !== undefined && now !== entry; };
    const share = (copy: string) => writeEdgeFile(edge, bucket, `${path}${BROKEN}`, copy, generation);
    await share(replaced() ? "null" : JSON.stringify({ at: entry.at, text }));
    await writeEdgeFile(edge, bucket, path, "null", generation);
    if (replaced()) await share("null");
  }
  async function get(path: string, parse?: (raw: unknown) => unknown, caller?: GameDataCaller): Promise<unknown | null> {
    const url = `${root}/${path}`;
    const key = parse ? `${url}${PARSED}` : url;
    const reusable = () => {
      const hit = kept.get(key);
      // A miss, a failed read or a file of the wrong shape is kept a minute, so it is not asked for on every page view.
      const short = hit?.value === null || hit?.value === PRIVATE_UNREACHABLE || hit?.value === PRIVATE_MALFORMED || hit?.distrusted;
      return hit && Date.now() - hit.at < (short ? RETRY_MS : REVALIDATE_SECONDS * 1000) ? hit : undefined;
    };
    const keep = (entry: PrivateKept) => keepRead(kept, key, entry, reusable(), unusable);
    // A file that holds only `null` is there, so it goes through `parse` too: null is kept for a file that is not.
    const parsed = (value: unknown) => (parse ? parse(value) : value);
    // The fetch keeps its whole timeout, also when the caller has less time left: a large file that arrives after this
    // caller's answer still serves the next one. Reads of one file can therefore overlap: another starts when half the
    // timeout has passed on the last one, and an earlier one may still be in progress.
    return readShared<unknown | null>(privateReads, key, FETCH_TIMEOUT_MS, PRIVATE_UNREACHABLE, () => reusable()?.value, async (_left, order) => {
      let value: unknown | null = null;
      // The location's shared copy first (game-data-edge-cache.ts): another isolate here may already have read the file.
      const generation = edgeGeneration();
      let shared = await readEdgeFile(edge, bucket, path, generation);
      let brokenAt: number | undefined;
      let outcome: GameDataOutcome = "SHARED";
      let done = false;
      if (shared === "null") {
        const copy = brokenCopy(await readEdgeFile(edge, bucket, `${path}${BROKEN}`, generation));
        if (copy && Date.now() - copy.at < RETRY_MS) { shared = copy.text; brokenAt = copy.at; }
      }
      if (shared !== null) {
        // Through Response.json, as a bucket answer is read, so both paths give the same kind of object.
        try { value = parsed(await new Response(shared).json()); } catch { value = null; }
      }
      // A shared copy of the wrong shape is not used: the bucket may hold the corrected file by now.
      if (shared === null || value === null || value === PRIVATE_MALFORMED) {
        value = null;
        brokenAt = undefined;
        try {
          const signed = await client.sign(url, { method: "GET", headers: { accept: "application/json" } });
          // No `cache: "no-store"`: in Next that option turns a prerendered route dynamic the moment it reads the bucket
          // (the Legacy planner lost its hourly revalidate once the build could read it). The default fetches once at
          // build and on every request at runtime. The `kept` map above and the location-shared Cache API copy
          // (game-data-edge-cache.ts) are the caches these reads need.
          const res = await (fetcher ?? fetch)(signed, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
          if (res.ok) {
            // The body as stored, so the shared copy is the same bytes; then read as before, with res.json().
            const text = await res.clone().text();
            value = parsed(await res.json());
            outcome = value === PRIVATE_MALFORMED ? "MALFORMED" : "BUCKET";
            // Kept before the shared copy is written, so a slow write does not cost this caller the file. A read that a
            // later one overtook does not replace the shared copy either.
            const entry: PrivateKept = { at: Date.now(), value, order };
            const newest = keep(entry);
            done = true;
            if (newest && text && value !== PRIVATE_MALFORMED) {
              await writeEdgeFile(edge, bucket, path, text, generation);
              // During the write, a reader may have found a broken record in this copy (`distrust` then saw no shared
              // copy to replace), or a later read may have kept a newer file. Neither may leave this copy shared.
              const now = kept.get(key);
              if (entry.distrusted || (now && now !== entry)) await withdraw(path, key, entry, text, generation);
            }
          } else {
            value = res.status === 404 ? null : PRIVATE_UNREACHABLE;
            outcome = res.status === 404 ? "MISSING" : "FAILED";
          }
        } catch {
          value = PRIVATE_UNREACHABLE;
          outcome = "FAILED";
        }
      }
      // Only where a shared cache exists, so a build or a local run stays quiet.
      if (edge) logGameDataRead(path, outcome, caller);
      if (!done) keep(brokenAt === undefined ? { at: Date.now(), value, order } : { at: brokenAt, value, order, distrusted: true });
      // Another page's read may have found the file while this one failed.
      const found = unusable(value) ? reusable() : undefined;
      return found ? found.value : value;
    });
  }
  return {
    read: (path, caller) => get(path, undefined, caller),
    readParsed: <T>(path: string, parse: (raw: unknown) => T, caller?: GameDataCaller) => get(path, parse, caller) as Promise<T | null | typeof PRIVATE_UNREACHABLE>,
    distrust: async (path) => {
      const key = [`${root}/${path}`, `${root}/${path}${PARSED}`].filter((k) => {
        const hit = kept.get(k);
        return hit && !hit.distrusted && (hit.distrusted = true);
      })[0];
      const hit = key ? kept.get(key) : undefined, generation = edgeGeneration();
      const text = hit ? await readEdgeFile(edge, bucket, path, generation) : null;
      // Only the copy this reader saw: another instance may have shared a corrected file since.
      if (!key || !hit || !text || text === "null" || !sameJson(text, hit.value)) return;
      await withdraw(path, key, hit, text, generation);
    },
  };
}

/** A file through `parse`: kept parsed by a store that can (privateStoreFromEnv), else parsed here on every read. */
export function readParsed<T>(store: PrivateStore, path: string, parse: (raw: unknown) => T, caller?: GameDataCaller): Promise<T | null | typeof PRIVATE_UNREACHABLE> {
  if (store.readParsed) return store.readParsed(path, parse, caller);
  return (caller ? store.read(path, caller) : store.read(path)).then((raw) => (raw === null || raw === PRIVATE_UNREACHABLE ? raw : parse(raw)));
}

const ItemIndexSchema = z.object({
  schema: z.literal("everloot.game-items/1"),
  build: z.object({ version: z.string() }),
  shardSize: z.number().int().positive(),
  shards: z.record(z.string(), z.object({ file: assetPath })),
});

const ItemRecordSchema = z.object({
  n: z.string(), q: z.number().int(), l: z.number(), r: z.number(), b: z.number(), s: z.number(),
  c: z.number().nullable(), sc: z.number().nullable(), d: z.number(), st: z.array(z.number()), sp: z.number(), u: z.number(),
  t: z.string().optional(), i: z.number().int().positive().optional(),
  w: z.object({ t: z.string(), dps: z.number(), dv: z.number(), ds: z.number() }).optional(),
  is: z.object({ id: z.number().int().positive(), n: z.string().nullable() }).optional(), lc: z.string().optional(),
  cr: z.array(z.string()).optional(), rq: z.array(z.string()).optional(), fx: z.array(z.string()).optional(),
  fs: z.array(z.number().int().positive()).optional(), qs: z.number().int().positive().optional(),
  // Written since 2026-11-27 (kb/src/assets/items.ts); an older shard has none. Keys this reader does not know are dropped, not refused.
  ss: z.number().int().positive().optional(),
});

/**
 * An item the Item table lists with no named ItemSparse row (Forever's server sends those while the game runs): the
 * files give its icon only (kb/src/assets/items.ts, `iconOnly`).
 */
const IconOnlySchema = z.object({ i: z.number().int().positive() }).strict();

/** What an item link shows: plain, serialisable data for the tooltip. */
export interface ItemTip {
  name: string;
  /** Name colour by quality. */
  color: string;
  quality: string;
  icon: string | null;
  lines: string[];
  partial: boolean;
  /** Why the lines hold `[?]`, one line per kind (item-names.ts, WHY). */
  why: string[];
  /** The spell behind each Use, Equip and Chance on hit line, by the line's text (item-names.ts); absent without them. */
  spells?: Record<string, number>;
  /** "found in game files, unconfirmed · build x". */
  label: string;
  /** Item level, required level (0 for both: none) and the bonding enum, for the item lists' columns and filters. */
  level: number;
  required: number;
  binding: number;
  /** Positive vendor sell value from ItemSparse, in copper. */
  vendorSellCopper?: number;
}

/** With `itemId`, a container's tooltip also gets its "14 Slot Bag" line from the game files' bag table (lib/bags.ts). */
export function itemTip(r: ItemRecord, assets: Pick<SiteAssets, "base" | "version" | "label">, itemId?: number): ItemTip {
  const tip = itemTipText(r);
  const text = itemId === undefined ? tip : { ...tip, lines: withBagSlots(tip.lines, itemId) };
  return {
    ...text, color: qualityColor(r.q), icon: r.i ? itemIconUrl(assets.base, r.i) : null, label: `${assets.label} · build ${assets.version}`,
    level: r.l, required: r.r, binding: r.b, ...(r.sp > 0 ? { vendorSellCopper: r.sp } : {}),
  };
}

/**
 * Tooltips for the given items: the caller passes only items players have reported (the 3-install rule) or,
 * on pages, items named under the item name rule (`showsTip` in shown-item-names.ts), and only the shards
 * they are in are read. Nothing is read without the public manifest (its build and
 * icons) and the private bucket, and the private files must be for the same build. Never throws.
 */
export async function loadItemTips(assets: SiteAssets | null, ids: readonly number[], store: PrivateStore | null = privateStoreFromEnv()): Promise<Map<number, ItemTip>> {
  return (await readItemTips(assets, ids, store)).tips;
}

/**
 * `loadItemTips`, and whether a read of the private bucket failed (its index or a shard), so a reader that must not
 * keep a partial answer, such as the edge-cached hover card, can tell a failure from an item with no tooltip.
 * `degraded` is a broken folder rather than a failed read: a shard the index lists that is not there or is not a
 * shard, or a record for an asked-for item that is not a record. An item its shard does not hold is neither.
 * `icons` is every asked-for item's icon the files give: a tooltip's, and the icon of an item the files give nothing
 * else for (no name, so no tooltip). Which items a page may draw it for is the caller's rule, as with the tips.
 * `malformed` is an item index that is there but is not one; an index that is not there is not.
 * `indexed` is whether this build's item index was read: only then does an item with no tooltip, and no failed or
 * broken read, mean the files carry nothing for it.
 */
export async function readItemTips(assets: SiteAssets | null, ids: readonly number[], store: PrivateStore | null = privateStoreFromEnv()): Promise<{ tips: Map<number, ItemTip>; icons: Map<number, string>; unreachable: boolean; degraded: boolean; indexed: boolean; malformed: boolean }> {
  const out = new Map<number, ItemTip>();
  const result = { tips: out, icons: new Map<number, string>(), unreachable: false, degraded: false, indexed: false, malformed: false };
  const read = await readItemShards(assets, ids, store, "tooltip");
  if (!assets || !read) return result;
  Object.assign(result, read.flags);
  for (const { path, body, ids } of read.shards) {
    let broken = false;
    for (const id of ids) {
      const raw = body[String(id)];
      if (raw === undefined) continue;
      const r = ItemRecordSchema.safeParse(raw);
      if (r.success) {
        const tip = itemTip(r.data, assets, id);
        out.set(id, tip);
        if (tip.icon) result.icons.set(id, tip.icon);
        continue;
      }
      const iconOnly = IconOnlySchema.safeParse(raw);
      if (iconOnly.success) result.icons.set(id, itemIconUrl(assets.base, iconOnly.data.i));
      else broken = true;
    }
    if (!broken) continue;
    result.degraded = true;
    await store?.distrust?.(path);
  }
  return result;
}

/**
 * What a file read from the private store checks to, worked out once per file as read: the store keeps the object it
 * read (privateStoreFromEnv), so the next page reading the same version of the file looks nothing up again. A store that
 * hands out a new object each time is checked each time.
 */
function checkedOnce<T>(memo: WeakMap<object, T>, raw: unknown, check: (raw: unknown) => T): T {
  if (raw === null || typeof raw !== "object") return check(raw);
  if (memo.has(raw)) return memo.get(raw)!;
  const value = check(raw);
  memo.set(raw, value);
  return value;
}
const checkedIndexes = new WeakMap<object, z.infer<typeof ItemIndexSchema> | null>();
const checkedShards = new WeakMap<object, Record<string, unknown> | null>();
const ShardSchema = z.record(z.string(), z.unknown());
const itemIndexOf = (raw: unknown) => checkedOnce(checkedIndexes, raw, (r) => { const index = ItemIndexSchema.safeParse(r); return index.success ? index.data : null; });
const itemShardOf = (raw: unknown) => checkedOnce(checkedShards, raw, (r) => { const body = ShardSchema.safeParse(r); return body.success ? body.data : null; });

/**
 * The shards holding the given items, read as readItemTips reads them: nothing without the manifest, the private store
 * and this build's index; a failed read marks `unreachable`, a listed shard that is not a shard `degraded`, an index that
 * is there but is not an index `malformed`. `unread` is the items whose shard, or the index itself, could not be read or
 * used. Null when there is nothing to read.
 */
async function readItemShards(assets: SiteAssets | null, ids: readonly number[], store: PrivateStore | null, caller: GameDataCaller): Promise<{
  flags: { unreachable: boolean; degraded: boolean; indexed: boolean; malformed: boolean }; shards: { path: string; body: Record<string, unknown>; ids: number[] }[]; unread: number[];
} | null> {
  const wanted = [...new Set(ids)].filter((id) => Number.isInteger(id) && id > 0);
  const folder = assets ? buildFolder(assets.base) : null;
  if (!assets || !store || !folder || !wanted.length) return null;
  const flags = { unreachable: false, degraded: false, indexed: false, malformed: false };
  const index = await readParsed(store, `${folder}/items.json`, (raw) => itemIndexOf(raw) ?? PRIVATE_MALFORMED, caller);
  if (index === PRIVATE_UNREACHABLE) return { flags: { ...flags, unreachable: true }, shards: [], unread: wanted };
  if (index === PRIVATE_MALFORMED) return { flags: { ...flags, malformed: true }, shards: [], unread: wanted };
  if (!index || index.build.version !== assets.version) return { flags, shards: [], unread: wanted };
  const unread: number[] = [];
  flags.indexed = true;
  const byShard = new Map<number, number[]>();
  for (const id of wanted) {
    const s = itemShard(id, index.shardSize);
    const list = byShard.get(s);
    if (list) list.push(id);
    else byShard.set(s, [id]);
  }
  const shards = await Promise.all([...byShard].map(async ([shard, ids]) => {
    const file = index.shards[String(shard)]?.file;
    if (!file) return null;
    const path = `${folder}/${file}`;
    const body = await readParsed(store, path, (raw) => itemShardOf(raw) ?? PRIVATE_MALFORMED, caller);
    if (body === PRIVATE_UNREACHABLE) { flags.unreachable = true; unread.push(...ids); return null; }
    if (!body || body === PRIVATE_MALFORMED) { flags.degraded = true; unread.push(...ids); return null; }
    return { path, body, ids };
  }));
  return { flags, shards: shards.filter((s) => s !== null), unread };
}

/** An item's level, required level (0 for both: none), bonding enum and name, as its tooltip gives them. */
export interface ItemTipLevels { level: number; required: number; binding: number; name?: string }
// Each checked record's numbers (null: no tooltip; "broken": a record neither the tooltip nor the icon rules accept), kept
// beside its checked shard, so a record is checked once per read.
const shardLevels = new WeakMap<object, Map<number, ItemTipLevels | "broken" | null>>();

/**
 * For the item lists' level and binding filters and sorts, and a search by the name a tooltip gives: the facts
 * `loadItemTips` gives for each of `ids` that has a tooltip, read the same way (the same shards, the same record check),
 * without building the tooltips, and with each record checked once per read of its shard. Same caller rule as
 * loadItemTips. Never throws.
 */
export async function loadItemLevels(assets: SiteAssets | null, ids: readonly number[], store: PrivateStore | null = privateStoreFromEnv()): Promise<Map<number, ItemTipLevels>> {
  return (await readItemLevels(assets, ids, store)).levels;
}

/**
 * `loadItemLevels`, and three answers about the read behind it.
 *
 * `failed`: a file or a record it needed could not be read, so a search can tell "no such item" from "not every name was
 * read". False where there is nothing to read: no asset URL, no private store, no item files for this build, or an item
 * the files give no tooltip for.
 *
 * `complete`: every file those items need was read. With it false, an item left out may still be one the files know, so
 * it is false where there is nothing to read too.
 *
 * `unread`: the items that could not be read (no store, a failed or broken index or shard, a record that is not one), so
 * a page can tell those from an item the files give no numbers for. Never throws.
 */
export async function readItemLevels(assets: SiteAssets | null, ids: readonly number[], store: PrivateStore | null = privateStoreFromEnv()): Promise<{ levels: Map<number, ItemTipLevels>; failed: boolean; complete: boolean; unread: Set<number> }> {
  const out = new Map<number, ItemTipLevels>();
  let failed = false;
  const folder = assets ? buildFolder(assets.base) : null;
  const wanted = [...new Set(ids)].filter((id) => Number.isInteger(id) && id > 0);
  if (!assets || !store || !folder) return { levels: out, failed: wanted.length > 0 && siteAssetsFailed(assets), complete: false, unread: new Set(ids) };
  let complete = true;
  const unread = new Set<number>();
  // Each item's numbers, kept per build for this instance (#1923): a level filter on an item list asks for every item a
  // class may list, so without this each uncached list render read the index and every shard again.
  const key = `${folder}@${assets.version}`;
  let memo = itemLevelMemo.get(key);
  if (memo && Date.now() - memo.at >= REVALIDATE_SECONDS * 1000) { itemLevelMemo.delete(key); memo = undefined; }
  const missing = memo ? wanted.filter((id) => !memo!.levels.has(id)) : wanted;
  if (missing.length) {
    const read = await readItemShards(assets, missing, store, "level");
    const found = new Map<number, ItemTipLevels | null>();
    const broken = new Set<number>();
    for (const id of read?.unread ?? []) unread.add(id);
    for (const { path, body, ids } of read?.shards ?? []) {
      let brokenHere = false;
      let known = shardLevels.get(body);
      if (!known) shardLevels.set(body, known = new Map());
      for (const id of ids) {
        let levels = known.get(id);
        if (levels === undefined) {
          const raw = body[String(id)];
          const r = raw === undefined ? null : ItemRecordSchema.safeParse(raw);
          // A record of neither shape is one the files hold and this read could not use, not an item they do not know.
          levels = r?.success ? { level: r.data.l, required: r.data.r, binding: r.data.b, name: r.data.n }
            : r === null || IconOnlySchema.safeParse(raw).success ? null : "broken";
          known.set(id, levels);
        }
        if (levels === "broken") { broken.add(id); unread.add(id); brokenHere = true; }
        else found.set(id, levels);
      }
      if (brokenHere) await store.distrust?.(path);
    }
    failed = Boolean(read && (read.flags.unreachable || read.flags.degraded || read.flags.malformed || broken.size > 0));
    if (broken.size > 0) complete = false;
    // Only a whole read of this build's index is kept: a failed or broken read is asked again next time, as before,
    // and so is a broken record, on its own.
    const whole = read !== null && read.flags.indexed && !read.flags.unreachable && !read.flags.degraded;
    if (whole) {
      if (!memo) itemLevelMemo.set(key, memo = { at: Date.now(), levels: new Map() });
      for (const id of missing) if (!broken.has(id)) memo.levels.set(id, found.get(id) ?? null);
    } else {
      complete = false;
      for (const [id, levels] of found) if (levels) out.set(id, levels);
    }
  }
  if (memo) for (const id of wanted) { const levels = memo.levels.get(id); if (levels) out.set(id, levels); }
  return { levels: out, failed, complete, unread };
}

// loadItemLevels' numbers per build ("folder@version"), each item's (null: no tooltip), kept REVALIDATE_SECONDS.
const itemLevelMemo = new Map<string, { at: number; levels: Map<number, ItemTipLevels | null> }>();
/** For tests: forget the item levels kept per build. */
export const forgetItemLevels = () => { itemLevelMemo.clear(); };

/* ---------- Item names from the game files and the Warcraft Wiki ---------- */

/** The file keeps each wiki page as its title in the URL; the link adds this. */
const WIKI_PAGE_PREFIX = "https://warcraft.wiki.gg/wiki/";
/** One entry of the item names file: its name, quality id and wiki page title (both optional). */
interface ItemNameEntry { n: string; q?: number; w?: string }
/** The item names file as written (kb/src/assets/item-names.ts); `isItemNamesFile` checks a file has this shape. */
interface ItemNamesFile {
  schema: "everloot.item-names/1";
  build: { version: string };
  wiki: { name: string; url: string; licence: "CC-BY-SA-4.0" };
  names: Record<string, ItemNameEntry>;
}
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const WIKI_TITLE = /^[^\s"<>]+$/;
const isNameEntry = (v: unknown): v is ItemNameEntry => isRecord(v) && typeof v.n === "string" && v.n.length > 0
  && (v.q === undefined || Number.isSafeInteger(v.q)) && (v.w === undefined || (typeof v.w === "string" && WIKI_TITLE.test(v.w)));

/**
 * Whether a parsed item names file has the shape the pages read: the same rules a zod schema gave, checked by hand.
 * The file is the build's own output, read on most new server instances, and zod took about 60 ms over its 30k entries.
 */
export function isItemNamesFile(raw: unknown): raw is ItemNamesFile {
  if (!isRecord(raw) || raw.schema !== "everloot.item-names/1") return false;
  const { build, wiki, names } = raw;
  if (!isRecord(build) || typeof build.version !== "string") return false;
  if (!isRecord(wiki) || typeof wiki.name !== "string" || typeof wiki.url !== "string" || !wiki.url.startsWith("https://") || wiki.licence !== "CC-BY-SA-4.0") return false;
  if (!isRecord(names)) return false;
  for (const id in names) if (!/^\d+$/.test(id) || !isNameEntry(names[id])) return false;
  return true;
}

/**
 * An item name the site shows before players confirm it: from the Warcraft Wiki where the wiki gives it (alone, or
 * the same as the game files), else from the game files alone, unconfirmed.
 */
export interface MatchedName {
  name: string;
  /** Name colour by quality; common when only the wiki names the item. */
  color: string;
  /** The quality id `color` is for; absent where the names file gives none (a name only the wiki gives), so none is claimed. */
  quality?: number;
  /** The wiki article that gives this name; null for a name from the game files alone. */
  wikiPage: string | null;
  source: "wiki" | "files";
}

export interface ItemNames {
  version: string;
  /** The wiki source, for the credit line: its name and home page. */
  wiki: { name: string; url: string };
  names: Map<number, MatchedName>;
}

/**
 * The names the site may show for items players have not named yet (docs/DATA_POLICY.md, "Item names from the
 * game files and the Warcraft Wiki"): one file, `<build folder>/item-names.json` in the private bucket, read
 * by the server only. Null when it is missing, unreadable or for another build than the client layer the
 * pages list; the pages then show "Item N", as before. PRIVATE_UNREACHABLE when the bucket could not be read, so
 * a page can mark that render degraded. Never throws.
 */
export async function loadItemNames(version: string, base: string | null = assetsBaseUrl(), store: PrivateStore | null = privateStoreFromEnv()): Promise<ItemNames | null | typeof PRIVATE_UNREACHABLE> {
  const names = await readItemNames(version, base, store);
  return names === PRIVATE_MALFORMED ? null : names;
}

/** `loadItemNames`, with PRIVATE_MALFORMED for a file that is there but is not a names file. */
export async function readItemNames(version: string, base: string | null = assetsBaseUrl(), store: PrivateStore | null = privateStoreFromEnv()): Promise<ItemNames | null | typeof PRIVATE_UNREACHABLE | typeof PRIVATE_MALFORMED> {
  const folder = base ? buildFolder(base) : null;
  if (!folder || !store) return null;
  const names = await readParsed(store, `${folder}/item-names.json`, parseItemNames);
  if (names === null || names === PRIVATE_UNREACHABLE || names === PRIVATE_MALFORMED) return names;
  return names.version === version ? names : null;
}

/** The item names file as the pages use it; PRIVATE_MALFORMED for a file of another shape (the pages then show none). */
function parseItemNames(raw: unknown): ItemNames | typeof PRIVATE_MALFORMED {
  if (!isItemNamesFile(raw)) return PRIVATE_MALFORMED;
  const names = new Map<number, MatchedName>();
  for (const id in raw.names) {
    const x = raw.names[id];
    // The rule is applied again here, so a file written before a change to it cannot show what it now holds back.
    if (!mayShowName(Number(id), x.n)) continue;
    names.set(Number(id), {
      name: x.n, color: qualityColor(x.q ?? 1), ...(x.q === undefined ? {} : { quality: x.q }), wikiPage: x.w ? `${WIKI_PAGE_PREFIX}${x.w}` : null, source: x.w ? "wiki" : "files",
    });
  }
  return { version: raw.build.version, wiki: { name: raw.wiki.name, url: raw.wiki.url }, names };
}

/* ---------- Quest titles, item set names and spell names ---------- */

const NameId = z.string().regex(/^\d+$/);
const QuestNamesSchema = z.object({
  schema: z.literal("everloot.quest-names/1"),
  build: z.object({ version: z.string() }),
  wiki: z.object({ name: z.string(), url: z.string().regex(/^https:\/\//), licence: z.literal("CC-BY-SA-4.0") }),
  names: z.record(NameId, z.object({ n: z.string().min(1), w: z.string().regex(/^[^\s"<>]+$/) })),
});
const fileNamesSchema = <S extends string>(schema: S) =>
  z.object({ schema: z.literal(schema), build: z.object({ version: z.string() }), names: z.record(NameId, z.string().min(1)) });
const SetNamesSchema = fileNamesSchema("everloot.item-set-names/1");
const SpellNamesSchema = fileNamesSchema("everloot.spell-names/1");

export interface QuestNames {
  version: string;
  wiki: { name: string; url: string };
  /** By quest id: the title and the wiki article that gives it. */
  names: Map<number, { name: string; wikiPage: string }>;
}

/** Item set or spell names from the game files alone, by id. */
export interface FileNames { version: string; names: Map<number, string> }

async function loadNamesFile<T extends { version: string }>(file: string, version: string, base: string | null, store: PrivateStore | null, parse: (raw: unknown) => T | null): Promise<T | null> {
  const names = await readNamesFile(file, version, base, store, parse);
  return names === PRIVATE_UNREACHABLE || names === PRIVATE_MALFORMED ? null : names;
}

/** `loadNamesFile`, distinguishing a failed read and a present file that failed parsing from absence. */
export async function readNamesFile<T extends { version: string }>(file: string, version: string, base: string | null, store: PrivateStore | null, parse: (raw: unknown) => T | null): Promise<T | null | typeof PRIVATE_UNREACHABLE | typeof PRIVATE_MALFORMED> {
  const folder = base ? buildFolder(base) : null;
  if (!folder || !store) return null;
  // Kept parsed (`readParsed`): `parse` must be the same for every reader of `file`, as each file has one reader.
  const names = await readParsed(store, `${folder}/${file}`, (raw) => (typeof raw === "object" ? parse(raw) : null) ?? PRIVATE_MALFORMED);
  if (names === null || names === PRIVATE_UNREACHABLE || names === PRIVATE_MALFORMED) return names;
  return names.version === version ? names : null;
}

/**
 * Quest titles for quests players have not titled yet (docs/DATA_POLICY.md, "Quest titles from the game files and
 * the Warcraft Wiki"): `<build folder>/quest-names.json` in the private bucket, read like loadItemNames. Null when
 * it is missing, unreadable or for another build; the pages then show "Quest N". Never throws.
 */
export async function loadQuestNames(version: string, base: string | null = assetsBaseUrl(), store: PrivateStore | null = privateStoreFromEnv()): Promise<QuestNames | null> {
  const names = await readQuestNames(version, base, store);
  return names === PRIVATE_UNREACHABLE ? null : names;
}

/** `loadQuestNames`, with PRIVATE_UNREACHABLE when the bucket could not be read, like loadItemNames. */
export async function readQuestNames(version: string, base: string | null = assetsBaseUrl(), store: PrivateStore | null = privateStoreFromEnv()): Promise<QuestNames | null | typeof PRIVATE_UNREACHABLE> {
  const names = await readNamesFile("quest-names.json", version, base, store, (raw) => {
    const f = QuestNamesSchema.safeParse(raw);
    return f.success ? {
      version: f.data.build.version,
      wiki: { name: f.data.wiki.name, url: f.data.wiki.url },
      // The rule is applied again here, as for item names.
      names: new Map(Object.entries(f.data.names).filter(([id, x]) => mayShowQuestTitle(Number(id), x.n)).map(([id, x]) => [Number(id), { name: x.n, wikiPage: `${WIKI_PAGE_PREFIX}${x.w}` }])),
    } : null;
  });
  return names === PRIVATE_MALFORMED ? null : names;
}

function fileNames(schema: typeof SetNamesSchema | typeof SpellNamesSchema, may: (id: number, name: string) => boolean) {
  return (raw: unknown): FileNames | null => {
    const f = schema.safeParse(raw);
    return f.success ? { version: f.data.build.version, names: new Map(Object.entries(f.data.names).filter(([id, n]) => may(Number(id), n)).map(([id, n]) => [Number(id), n])) } : null;
  };
}

/**
 * Item set and spell names from the game files (docs/DATA_POLICY.md, "Item set and spell names from the game
 * files"): `<build folder>/item-set-names.json` and `spell-names.json` in the private bucket. Null like loadQuestNames.
 */
export const loadItemSetNames = (version: string, base: string | null = assetsBaseUrl(), store: PrivateStore | null = privateStoreFromEnv()) =>
  loadNamesFile("item-set-names.json", version, base, store, fileNames(SetNamesSchema, mayShowSetName));
export const loadSpellNames = (version: string, base: string | null = assetsBaseUrl(), store: PrivateStore | null = privateStoreFromEnv()) =>
  loadNamesFile("spell-names.json", version, base, store, fileNames(SpellNamesSchema, mayShowSpellName));

/** Legacy's committed catalog can be older than the configured icon manifest. Read its exact private build. */
export async function loadLegacyEffects(build: LegacyPerkCatalog["build"], store: PrivateStore | null = privateStoreFromEnv()): Promise<LegacyEffectsFile["spells"]> {
  if (!store) return {};
  const file = await readParsed(store, `${legacyEffectsFolder(build)}/${LEGACY_EFFECTS_FILE}`, (raw) => {
    const parsed = LegacyEffectsFile.safeParse(raw);
    return parsed.success ? parsed.data : PRIVATE_MALFORMED;
  });
  return file && file !== PRIVATE_UNREACHABLE && file !== PRIVATE_MALFORMED && file.build.version === build.version && file.build.buildConfig === build.buildConfig
    ? file.spells : {};
}

/** Item set names, distinguishing failed reads and malformed files from an absent or wrong-build catalog. */
export const readItemSetNames = (version: string, base: string | null = assetsBaseUrl(), store: PrivateStore | null = privateStoreFromEnv()) =>
  readNamesFile("item-set-names.json", version, base, store, fileNames(SetNamesSchema, mayShowSetName));

/** Spell names, distinguishing failed reads and malformed files from an absent or wrong-build catalog. */
export const readSpellNames = (version: string, base: string | null = assetsBaseUrl(), store: PrivateStore | null = privateStoreFromEnv()) =>
  readNamesFile("spell-names.json", version, base, store, fileNames(SpellNamesSchema, mayShowSpellName));

/** A relation target's name from these files, and where it comes from: the wiki (quest titles) or the game files alone. */
export interface GameName { name: string; source: "wiki" | "files" }

/** Looks up a relation target (quest, item set, spell) in whichever of the files the page loaded. */
export function gameNameFor(n: { quests?: QuestNames | null; sets?: FileNames | null; spells?: FileNames | null }): (kind: EdgeKind, id: number) => GameName | undefined {
  return (kind, id) => {
    const name = kind === "quest" ? n.quests?.names.get(id)?.name : kind === "item_set" ? n.sets?.names.get(id) : kind === "spell" ? n.spells?.names.get(id) : undefined;
    return name ? { name, source: kind === "quest" ? "wiki" : "files" } : undefined;
  };
}

/* ---------- Classes, professions, raid builder ---------- */

/** The professions the site names, in the order the game lists them. */
export const PROFESSIONS = ["Alchemy", "Blacksmithing", "Enchanting", "Engineering", "Herbalism", "Leatherworking", "Mining", "Skinning", "Tailoring", "Cooking", "First Aid", "Fishing"] as const;

export interface IconLink { key: string; name: string; icon: string }

/** Class and profession icons with their names, only those the upload has. */
export function classAndProfessionIcons(assets: SiteAssets | null): { classes: IconLink[]; professions: IconLink[] } {
  if (!assets) return { classes: [], professions: [] };
  const classes = CLASSES.flatMap((slug) => {
    const c = assets.classes.get(slug);
    return c?.icon ? [{ key: slug, name: c.name, icon: c.icon }] : [];
  });
  const professions = PROFESSIONS.flatMap((name) => {
    const p = assets.professions.get(name.toLowerCase());
    return p ? [{ key: name, name: p.name, icon: p.icon }] : [];
  });
  return { classes, professions };
}

export interface RaidArt {
  /** Class slug -> icon URL. */
  classes: Partial<Record<string, string>>;
  /** Class slug -> icon URL per talent tree, in the buff table's tree order (null where there is none). */
  trees: Partial<Record<string, (string | null)[]>>;
  /** Buff family id -> the icon of the first of its spells that has one. */
  families: Partial<Record<string, string>>;
  /** Buff family id -> the tooltip of the first of its spells that has text. */
  familyTips: Partial<Record<string, SpellTip>>;
  version: string;
  label: string;
}

/** What a spell name shows on hover and focus: plain, serialisable data for the tooltip. */
export interface SpellTip {
  name: string;
  icon: string | null;
  text: string | null;
  /** The text holds a placeholder for a value the tables do not give. */
  partial: boolean;
  /** "found in game files, unconfirmed · build x". */
  label: string;
}

export const tipLabel = (assets: Pick<SiteAssets, "label" | "version">) => `${assets.label} · build ${assets.version}`;

/** The raid builder's icons, matched to the buff table: trees by name, families by their spells. Null when there are none. */
export function raidArt(assets: SiteAssets | null, table: BuffTable): RaidArt | null {
  if (!assets) return null;
  const art: RaidArt = { classes: {}, trees: {}, families: {}, familyTips: {}, version: assets.version, label: assets.label };
  let any = false;
  for (const slug of CLASSES) {
    const c = assets.classes.get(slug);
    if (!c) continue;
    if (c.icon) { art.classes[slug] = c.icon; any = true; }
    const icons = (table.trees[slug] ?? []).map((name) => c.trees.find((t) => t.name?.toLowerCase() === name.toLowerCase())?.icon ?? null);
    if (icons.some(Boolean)) { art.trees[slug] = icons; any = true; }
  }
  for (const f of table.families) {
    const spellIds = table.entries.filter((e) => e.family === f.id).flatMap((e) => e.spellIds);
    const icon = spellIds.map((id) => assets.spellIcons.get(id)).find(Boolean);
    if (icon) { art.families[f.id] = icon; any = true; }
    const withText = spellIds.find((id) => assets.spellTips.get(id)?.text);
    if (withText !== undefined) {
      const s = assets.spellTips.get(withText)!;
      art.familyTips[f.id] = { name: s.name ?? f.label, icon: assets.spellIcons.get(withText) ?? icon ?? null, text: s.text, partial: s.partial, label: tipLabel(assets) };
      any = true;
    }
  }
  return any ? art : null;
}

/* ---------- Map pictures ---------- */

/** A map picture placed on the stitched map (yards, x east, y south), the frame the map page draws in. */
export interface ArtBox { uiMapId: number; name: string; url: string; smallUrl: string | null; x: number; y: number; width: number; height: number }

/**
 * The pictures for one continent: the continent's own, and one per zone. A held-back zone's picture is
 * left out unless spoilers are on, like its outline. The continent's picture always shows: it is the
 * original world's parchment map, with no names and no new land painted in. Null when there is none.
 */
export function continentArt(assets: SiteAssets | null, continentId: number, spoilers: boolean): { continent: ArtBox | null; zones: ArtBox[] } | null {
  if (!assets) return null;
  const box = (m: MapArt): ArtBox => {
    const a = worldToMap({ continentId, worldX: m.rect.top, worldY: m.rect.left });
    const c = worldToMap({ continentId, worldX: m.rect.bottom, worldY: m.rect.right });
    return { uiMapId: m.uiMapId, name: m.name, url: m.url, smallUrl: m.smallUrl, x: a.x, y: a.y, width: c.x - a.x, height: c.y - a.y };
  };
  const here = assets.maps.filter((m) => m.continentId === continentId && (spoilers || !m.heldBack));
  const continent = here.find((m) => m.kind === "continent");
  const zones = here.filter((m) => m.kind === "zone").map(box);
  if (!continent && !zones.length) return null;
  return { continent: continent ? box(continent) : null, zones };
}

/**
 * The game's icons for the world map's legend and pins, by category, for the categories the upload has one for.
 * Empty without an upload: the map then draws its own glyphs.
 */
export function poiIcons(assets: SiteAssets | null): PoiIcons {
  const out: PoiIcons = {};
  if (!assets) return out;
  for (const id of ICON_CATEGORIES) {
    const url = assets.poi.get(id);
    if (url) out[id] = url;
  }
  return out;
}

/* ---------- Loading screens, emblems and the launch banner ---------- */

/**
 * Which game map's loading screen a page shows as its banner: Onyxia's Lair on the home page, Kalimdor
 * on the patch notes, Scarlet Monastery on the lore archive, Molten Core on the raid builder. All are maps of the original world, so no banner
 * can spoil anything. The world map shows the continent on view.
 */
export const BANNER_MAP = { home: 249, changes: 1, lore: 189, raid: 409 } as const;

/** A map's loading screen, or null: none in the upload, or held back with spoilers off. */
export function loadingArt(assets: Pick<SiteAssets, "loadingScreens"> | null, mapId: number, spoilers = false): LoadingArt | null {
  const art = assets?.loadingScreens.get(mapId);
  return art && (spoilers || !art.heldBack) ? art : null;
}

/**
 * Small loading screens by dungeon or raid name, for the world map's entrance list. A held-back map's
 * picture is left out unless spoilers are on; when two maps share a name, the released one is used.
 */
export function instanceThumbs(assets: SiteAssets | null, spoilers: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  for (const art of [...(assets?.loadingScreens.values() ?? [])].sort((a, b) => Number(a.heldBack) - Number(b.heldBack) || a.mapId - b.mapId)) {
    if (art.kind === "continent" || (art.heldBack && !spoilers) || out[art.name]) continue;
    out[art.name] = art.small?.url ?? art.url;
  }
  return out;
}

export interface LaunchArt {
  logo: { url: string; width: number; height: number };
  background: LoadingArt | null;
  version: string;
  label: string;
}

/** The home page's launch banner: only with the game's own logo. No logo in the upload, no banner, and nothing stands in for it. */
export function launchArt(assets: SiteAssets | null): LaunchArt | null {
  if (!assets?.logo) return null;
  return { logo: assets.logo, background: loadingArt(assets, BANNER_MAP.home), version: assets.version, label: assets.label };
}

/** Which of the client's two race icons the site shows. */
export const RACE_ICON_SEX: "female" | "male" = "female";

/**
 * Race emblems by race name as the site writes it ("Night Elf"), and faction emblems by faction name
 * ("Alliance", "Horde"), for the race and class table. Only those the upload has.
 */
export function emblems(assets: SiteAssets | null): { races: Map<string, string>; factions: Map<string, string> } {
  const races = new Map<string, string>();
  const factions = new Map<string, string>();
  if (!assets) return { races, factions };
  for (const r of assets.races.values()) {
    const icon = r[RACE_ICON_SEX] ?? r.female ?? r.male;
    if (icon) races.set(r.name, icon);
  }
  for (const [key, icon] of assets.factions) factions.set(key.charAt(0).toUpperCase() + key.slice(1), icon);
  return { races, factions };
}

/** What a credit line names, from the kinds of art a page shows: ("icons", false, "loading screen art") -> "Icons and loading screen art". */
export function creditWhat(...parts: (string | false | null | undefined)[]): string {
  const shown = parts.filter((p): p is string => Boolean(p));
  const text = shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}` : shown[0] ?? "";
  return text.charAt(0).toUpperCase() + text.slice(1);
}
