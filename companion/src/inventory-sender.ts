import { createHash } from "node:crypto";
import { validPlayerName } from "@everloot/protocol";
import type { SentState } from "./sent-state";

const LOCATIONS = ["bags", "bank"] as const;
const MAX_ITEMS = 1000;
const MAX_ID = 2_000_000_000;
const MAX_COUNT = 2_147_483_647;
const CLOCK_SKEW = 5 * 60_000;
const DENIED_CAPTURE_PAUSE_MS = 6 * 60 * 60_000;
const retryByAccount = new WeakMap<SentState, Map<string, InventoryRetry>>();

interface InventoryRetry {
  retryAt: number;
  blockedCharacter?: string;
  heldCaptures: Map<string, { stamp: string; until: number }>;
}

export interface InventoryLocation {
  location: typeof LOCATIONS[number];
  capturedAt: string;
  items: { itemId: number; count: number }[];
}

interface InventoryLink {
  name: string;
  realm: string;
  installId: string;
  characterKey: string;
  locations: InventoryLocation[];
}

const inventoryIdentity = ({ installId, characterKey }: Pick<InventoryLink, "installId" | "characterKey">) => `${installId}|${characterKey}`;

const map = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const positive = (value: unknown, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0 && value <= max;

/** Inventory stores each location independently. An empty Lua table is a valid empty capture. */
export function savedInventory(value: unknown, requireServerClock = false): InventoryLocation[] {
  const stock = map(value);
  return LOCATIONS.flatMap((location) => {
    const row = map(stock?.[location]);
    if (row?.complete !== true || (requireServerClock && row.serverClock !== true) ||
        !positive(row.observedAt, MAX_COUNT) || !row.items || typeof row.items !== "object") return [];
    const array = Array.isArray(row.items);
    const entries = Object.entries(row.items);
    if (entries.length > MAX_ITEMS) return [];
    const items: InventoryLocation["items"] = [];
    for (const [key, count] of entries) {
      const itemId = Number(key) + (array ? 1 : 0);
      if (!/^\d+$/.test(key) || String(Number(key)) !== key || !positive(itemId, MAX_ID) || !positive(count, MAX_COUNT)) return [];
      items.push({ itemId, count });
    }
    return [{ location, capturedAt: new Date(row.observedAt * 1000).toISOString(), items: items.sort((a, b) => a.itemId - b.itemId) }];
  });
}

/** Project only opted-in stock attached to this exact save's own opaque link keys. */
export function linkedInventory(db: Record<string, unknown>): InventoryLink[] {
  const installId = db.installId;
  const inventory = map(db.inventory);
  const links = map(db.records)?.character_link;
  if (db.inventoryCapture !== true || !inventory || !Array.isArray(links) ||
      typeof installId !== "string" || installId.length < 8 || installId.length > 64) return [];
  const latest = new Map<string, { row: InventoryLink; at: string }>();
  for (const value of links) {
    const link = map(value);
    if (!link || (link.installId !== undefined && link.installId !== installId)) continue;
    const { name, completionKey: characterKey } = link;
    const realm = typeof link.realm === "string" ? link.realm.trim() : "";
    if (!validPlayerName(name) || realm.length < 2 || realm.length > 40 || typeof characterKey !== "string" ||
        !/^[0-9a-f]{8}$/.test(characterKey)) continue;
    const locations = savedInventory(inventory[characterKey], true);
    if (!locations.length) continue;
    const at = typeof link.capturedAt === "string" ? link.capturedAt : "";
    const prior = latest.get(characterKey);
    if (!prior || at >= prior.at) latest.set(characterKey, { row: { name, realm, installId, characterKey, locations }, at });
  }
  return [...latest.values()].map(({ row }) => row);
}

interface InventorySendOptions {
  endpoint: string;
  key: string | null;
  state?: SentState;
  current?: () => boolean;
  fetch?: typeof fetch;
  now?: () => number;
}

/** Ask for consent using only the link identity. Never send stock before the server confirms the current grant. */
export async function sendInventory(linked: readonly InventoryLink[], options: InventorySendOptions): Promise<number> {
  const { key, state } = options;
  if (!key || !linked.length) return 0;
  const site = new URL(options.endpoint);
  const loopback = site.protocol === "http:" && ["localhost", "127.0.0.1"].includes(site.hostname);
  if (site.protocol !== "https:" && !loopback) return 0;
  const url = new URL("/api/me/characters/inventory", site.origin).href;
  const account = createHash("sha256").update(key).digest("hex").slice(0, 16);
  const send = options.fetch ?? fetch;
  const current = options.current ?? (() => true);
  const now = (options.now ?? Date.now)();
  const scope = `${site.origin}|${account}`;
  let retry: InventoryRetry | undefined;
  if (state) {
    const accounts = retryByAccount.get(state) ?? new Map<string, InventoryRetry>();
    retry = accounts.get(scope) ?? { retryAt: 0, heldCaptures: new Map() };
    accounts.set(scope, retry);
    retryByAccount.set(state, accounts);
  }
  if (retry && retry.retryAt > now) return 0;
  const stop = (response: Response, character: string): boolean => {
    if (response.status === 429 && retry) {
      const delay = response.headers.get("Retry-After")?.trim() ?? "";
      const expires = /^\d+$/.test(delay) ? now + Number(delay) * 1000 : Date.parse(delay);
      retry.retryAt = Number.isFinite(expires) && expires > now ? expires : now + 60_000;
      retry.blockedCharacter = character;
    }
    if (response.status >= 500) throw new Error("Inventory sync is unavailable.");
    return [401, 403, 429].includes(response.status);
  };
  const post = (body: object) => send(url, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "user-agent": "everloot-desktop" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  // Resume on the character that ran out of quota, including when its write was blocked after a successful check.
  const resumeAt = retry?.blockedCharacter ? linked.findIndex((link) => inventoryIdentity(link) === retry?.blockedCharacter) : -1;
  if (retry && resumeAt >= 0) delete retry.blockedCharacter;
  const ordered = resumeAt > 0 ? [...linked.slice(resumeAt), ...linked.slice(0, resumeAt)] : linked;
  let settled = 0;
  for (const { locations, ...identity } of ordered) {
    if (!current()) break;
    const character = inventoryIdentity(identity);
    const pending = locations.flatMap((stock) => {
      if (Date.parse(stock.capturedAt) > now + CLOCK_SKEW) return [];
      const receipt = `inventory|${scope}|${character}|${stock.location}`;
      const stamp = createHash("sha256").update(JSON.stringify(stock)).digest("hex");
      const held = retry?.heldCaptures.get(receipt);
      if (state?.has(receipt, stamp) || (held?.stamp === stamp && held.until > now)) return [];
      retry?.heldCaptures.delete(receipt);
      return [{ stock, receipt, stamp }];
    });
    if (!pending.length) continue;

    const preflight = await post(identity);
    if (preflight.status === 404 || stop(preflight, character)) break;
    if (!preflight.ok) continue;
    const preflightBody = map(await preflight.json().catch(() => null));
    const grantedAt = preflightBody?.grantedAt;
    const grant = typeof grantedAt === "string" ? Date.parse(grantedAt) : NaN;
    if (grantedAt !== null && !Number.isFinite(grant)) continue;
    const fresh = pending.filter(({ stock, receipt, stamp }) => {
      if (Date.parse(stock.capturedAt) >= grant) return true;
      // An unchanged ungranted or stale snapshot must not exhaust the next window checking for consent again.
      retry?.heldCaptures.set(receipt, { stamp, until: now + DENIED_CAPTURE_PAUSE_MS });
      return false;
    });
    if (!fresh.length || !current()) continue;

    const response = await post({ ...identity, grantedAt, locations: fresh.map(({ stock }) => stock) });
    if (stop(response, character)) break;
    if (!response.ok) continue;
    const answer = map(await response.json().catch(() => null));
    const outcomes = map(answer?.outcomes);
    if (typeof answer?.grantedAt !== "string" || Date.parse(answer.grantedAt) !== grant) continue;
    for (const { stock, receipt, stamp } of fresh) {
      const outcome = outcomes?.[stock.location];
      if (outcome !== "stored" && outcome !== "duplicate" && outcome !== "older") continue;
      state?.keepOnly(receipt, new Set([stamp]));
      state?.add(receipt, [stamp]);
      settled++;
    }
  }
  return settled;
}
