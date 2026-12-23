import { z } from "zod";
import type { EdgeCacheStore } from "./cf-edge-cache";

/**
 * Blizzard auction house prices and daily history, read through the dedicated SQL functions with the service key
 * (supabase/migrations/20261113120000_blizzard_auctions.sql and 20261115160000_blizzard_auction_browse.sql).
 * A house is read whole in one call (20261223170000_blizzard_auction_house_json.sql) where that function exists.
 *
 * Blizzard Developer API Terms: only the Blizzard auction pages (app/blizzard-auctions) may read this. Each is an
 * ad-free page (data/ad-free-paths.json): AdSense loads on every other public page, the item pages included, so no
 * page with ads may read this. Nothing here may feed an API route, an export or open data, the MCP tools, chat
 * answers, a sitemap or the addon price file (blizzard-auctions.test.ts checks which files use it). Never mixed
 * with player-reported prices.
 */

export interface BlizzardPrice {
  region: "us" | "eu";
  houseId: number;
  houseName: string;
  snapshotAt: string;
  minUnit: number;
  typicalUnit: number;
  quantity: number;
  auctions: number;
}

// PostgREST sends bigint as a JSON number; a numeric string is accepted too.
const num = z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]);
const Kind = z.enum(["items", "commodities"]);
const HouseRow = z.object({
  item_id: num, kind: Kind, snapshot_at: z.string().refine((s) => Number.isFinite(Date.parse(s))),
  min_unit: num, typical_unit: num, quantity: num, auctions: num,
}).transform((r) => ({
  itemId: r.item_id, kind: r.kind, snapshotAt: new Date(r.snapshot_at).toISOString(),
  minUnit: r.min_unit, typicalUnit: r.typical_unit, quantity: r.quantity, auctions: r.auctions,
}));
const HistoryRow = z.object({
  region: z.enum(["us", "eu"]), house_id: num, house_name: z.string(), kind: Kind,
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  snapshot_at: z.string().refine((s) => Number.isFinite(Date.parse(s))),
  min_unit: num, typical_unit: num, quantity: num, auctions: num,
}).transform((r) => ({
  region: r.region, houseId: r.house_id, houseName: r.house_name, kind: r.kind, day: r.day,
  snapshotAt: new Date(r.snapshot_at).toISOString(), minUnit: r.min_unit, typicalUnit: r.typical_unit,
  quantity: r.quantity, auctions: r.auctions,
}));

export type BlizzardHouseItem = z.output<typeof HouseRow>;
export type BlizzardHistoryPrice = z.output<typeof HistoryRow>;
export type BlizzardBrowseRead<T> = { ok: true; rows: T[] } | { ok: false; reason: "unavailable" | "failed" };

// One budget for a whole read, however many calls it takes: 2.5 s, the single-item budget, would turn a slow read of a
// busy house into a failure.
const READ_MS = 8_000;

/**
 * Page-only readers: paginate past PostgREST's row limit, never return a partial read as a complete result.
 * `sameSource`: each page starts at the last row of the one before, which must come back unchanged. A document replaced
 * between two calls changes that row or moves it, so the read fails instead of joining two snapshots. That only holds
 * when `order` puts each document's rows together.
 */
async function browseRead<T>(
  rpc: string, args: Record<string, string | number>, schema: z.ZodType<T>,
  env: Record<string, string | undefined>, fetchImpl: typeof fetch, signal: AbortSignal = AbortSignal.timeout(READ_MS), sameSource?: { order: string },
): Promise<BlizzardBrowseRead<T>> {
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return { ok: false, reason: "failed" };
  const rows: T[] = [];
  try {
    for (;;) {
      const last = sameSource && rows.at(-1);
      const offset = rows.length - (last ? 1 : 0);
      const response = await fetchImpl(`${url.replace(/\/$/, "")}/rest/v1/rpc/${rpc}?limit=1000&offset=${offset}${sameSource ? `&order=${sameSource.order}` : ""}`, {
        method: "POST", cache: "no-store", signal,
        headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify(args),
      });
      if (response.status === 404) {
        const body = await response.json().catch(() => null);
        return { ok: false, reason: body?.code === "PGRST202" ? "unavailable" : "failed" };
      }
      if (!response.ok) return { ok: false, reason: "failed" };
      const parsed = z.array(schema).safeParse(await response.json());
      if (!parsed.success) return { ok: false, reason: "failed" };
      if (last && JSON.stringify(parsed.data[0]) !== JSON.stringify(last)) return { ok: false, reason: "failed" };
      rows.push(...(last ? parsed.data.slice(1) : parsed.data));
      if (parsed.data.length < 1000) return { ok: true, rows };
    }
  } catch { return { ok: false, reason: "failed" }; }
}

const Time = z.string().refine((s) => Number.isFinite(Date.parse(s)));
/** A house as blizzard_auction_house answers it: the kind and time once per document, each row a plain list. */
const House = z.object({
  documents: z.array(z.object({ kind: Kind, at: Time, rows: z.array(z.tuple([num, num, num, num, num])) })).max(2),
});
type House = z.output<typeof House>;

const houseRows = (house: House): BlizzardHouseItem[] => house.documents.flatMap(({ kind, at, rows }) => {
  const snapshotAt = new Date(at).toISOString();
  return rows.map(([itemId, minUnit, typicalUnit, quantity, auctions]) => ({ itemId, kind, snapshotAt, minUnit, typicalUnit, quantity, auctions }));
});

function houseText(rows: readonly BlizzardHouseItem[]): string {
  const documents = new Map<string, House["documents"][number]>();
  for (const r of rows) {
    const key = `${r.kind} ${r.snapshotAt}`;
    let document = documents.get(key);
    if (!document) documents.set(key, document = { kind: r.kind, at: r.snapshotAt, rows: [] });
    document.rows.push([r.itemId, r.minUnit, r.typicalUnit, r.quantity, r.auctions]);
  }
  return JSON.stringify({ documents: [...documents.values()] });
}

/**
 * A house's rows. `savedAt` is set only when the newest read failed and these are the last complete one, read then: the
 * page must say so.
 */
export type BlizzardHouseRead = { ok: true; rows: BlizzardHouseItem[]; savedAt?: string } | { ok: false; reason: "unavailable" | "failed" };

const DAY_MS = 86_400_000;
/** Blizzard Developer API Terms: nothing older than 30 days is kept or shown, the saved copy included. */
const KEEP_MS = 30 * DAY_MS;
const SAVED_AT = "x-saved-at";

/**
 * The last complete read of each house, kept in the Worker's Cache API under a name no visitor can ask for (the
 * `.invalid` host does not exist). Only loadBlizzardHouseItems touches it, so it reaches the ad-free Blizzard pages only.
 * It leaves the cache when its oldest document turns 30 days, and is checked again when read.
 */
const copyKey = (region: "us" | "eu", houseId: number) => new Request(`https://blizzard-auction-copy.invalid/${region}/${houseId}`);
const copyStore = () => (globalThis as unknown as { caches?: { default?: EdgeCacheStore } }).caches?.default;
const lifeLeft = (rows: readonly BlizzardHouseItem[]) =>
  rows.reduce((oldest, r) => Math.min(oldest, Date.parse(r.snapshotAt)), Infinity) + KEEP_MS - Date.now();

async function saveCopy(store: EdgeCacheStore, key: Request, rows: readonly BlizzardHouseItem[], text: string): Promise<void> {
  const seconds = Math.floor(lifeLeft(rows) / 1000);
  if (rows.length === 0 || seconds <= 0) return;
  try {
    await store.put(key, new Response(text, { headers: {
      "content-type": "application/json", "cache-control": `public, max-age=${seconds}`, [SAVED_AT]: new Date().toISOString(),
    } }));
  } catch { /* A cache outage never changes the live answer. */ }
}

async function savedCopy(store: EdgeCacheStore, key: Request): Promise<BlizzardHouseRead | null> {
  try {
    const hit = await store.match(key);
    const savedAt = Time.safeParse(hit?.headers.get(SAVED_AT));
    if (!hit || !savedAt.success) return null;
    const house = House.safeParse(await hit.json());
    if (!house.success) return null;
    const rows = houseRows(house.data);
    return rows.length > 0 && lifeLeft(rows) > 0 ? { ok: true, rows, savedAt: savedAt.data } : null;
  } catch { return null; }
}

/** The newest read, and the text to keep as the copy when it came in one call. Null: the function is not there yet. */
async function readHouse(region: "us" | "eu", houseId: number, env: Record<string, string | undefined>,
  fetchImpl: typeof fetch, signal: AbortSignal,
): Promise<{ read: BlizzardHouseRead; text?: string } | null> {
  const failed = { read: { ok: false, reason: "failed" } } as const;
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return failed;
  try {
    const response = await fetchImpl(`${url.replace(/\/$/, "")}/rest/v1/rpc/blizzard_auction_house`, {
      method: "POST", cache: "no-store", signal,
      headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ p_region: region, p_house_id: houseId }),
    });
    if (response.status === 404) {
      const body = await response.json().catch(() => null);
      return body?.code === "PGRST202" ? null : failed;
    }
    if (!response.ok) return failed;
    const text = await response.text();
    const house = House.safeParse(JSON.parse(text));
    return house.success ? { read: { ok: true, rows: houseRows(house.data) }, text } : failed;
  } catch { return failed; }
}

/**
 * Every current row of one house. One call where blizzard_auction_house exists; until that migration is applied, the
 * paged read, under the same time limit, which fails when a refresh lands between its pages. When the newest read fails, the last complete one with the time it was read;
 * with none saved, the failure. A partial read is never shown or saved.
 */
export async function loadBlizzardHouseItems(region: "us" | "eu", houseId: number,
  env: Record<string, string | undefined> = process.env, fetchImpl: typeof fetch = fetch,
  store: EdgeCacheStore | undefined = copyStore(),
): Promise<BlizzardHouseRead> {
  const signal = AbortSignal.timeout(READ_MS);
  const { read, text } = await readHouse(region, houseId, env, fetchImpl, signal)
    ?? { read: await browseRead("blizzard_auction_house_items", { p_region: region, p_house_id: houseId }, HouseRow, env, fetchImpl, signal,
      { order: "kind,item_id" }) };
  if (!store) return read;
  const key = copyKey(region, houseId);
  if (!read.ok) return read.reason === "failed" ? await savedCopy(store, key) ?? read : read;
  await saveCopy(store, key, read.rows, text ?? houseText(read.rows));
  return read;
}

export function loadBlizzardHistory(itemId: number,
  env: Record<string, string | undefined> = process.env, fetchImpl: typeof fetch = fetch,
): Promise<BlizzardBrowseRead<BlizzardHistoryPrice>> {
  return browseRead("blizzard_auction_item_history", { p_item_id: itemId }, HistoryRow, env, fetchImpl);
}

const Row = z
  .object({
    region: z.enum(["us", "eu"]),
    house_id: num,
    house_name: z.string(),
    snapshot_at: z.string().refine((s) => Number.isFinite(Date.parse(s))),
    min_unit: num,
    typical_unit: num,
    quantity: num,
    auctions: num,
  })
  .transform((r): BlizzardPrice => ({
    region: r.region, houseId: r.house_id, houseName: r.house_name, snapshotAt: new Date(r.snapshot_at).toISOString(),
    minUnit: r.min_unit, typicalUnit: r.typical_unit, quantity: r.quantity, auctions: r.auctions,
  }));

/**
 * What the page shows: the rows (none when nothing is stored for the item, or the migration is not applied yet,
 * so the job has never run), or that the read failed. A failure is never shown as "no data".
 */
export type BlizzardRead = { ok: true; rows: BlizzardPrice[] } | { ok: false };

/**
 * The item's current Blizzard prices, one row per house that lists it, each with the time Blizzard published it.
 * Never throws: storage not configured, an error answer, a malformed answer or a read slower than 2.5 s are
 * `{ ok: false }`. Only PostgREST's "function not found" (PGRST202: the migration is not applied) counts as no rows.
 */
export async function loadBlizzardPrices(
  itemId: number,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<BlizzardRead> {
  const url = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!Number.isSafeInteger(itemId) || itemId <= 0) return { ok: true, rows: [] };
  if (!url || !key) return { ok: false };
  try {
    const response = await fetchImpl(`${url.replace(/\/$/, "")}/rest/v1/rpc/blizzard_auction_item`, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(2_500),
      headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ p_item_id: itemId }),
    });
    if (response.status === 404) {
      const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
      return body?.code === "PGRST202" ? { ok: true, rows: [] } : { ok: false };
    }
    if (!response.ok) return { ok: false };
    const parsed = z.array(Row).safeParse(await response.json());
    return parsed.success ? { ok: true, rows: parsed.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}
