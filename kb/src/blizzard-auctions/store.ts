import type { Region } from "../armory/api.js";
import { StoreError } from "../armory/store.js";
import type { PriceRow } from "./summary.js";

/** A house is served as two documents, each published at its own time. */
export type DocumentKind = "items" | "commodities";

export interface HouseSnapshot {
  house_id: number;
  name: string;
  kind: DocumentKind;
  snapshot_at: string;
}

/**
 * A failed call to one of the functions below. It names the function and, when the database answered with one, its
 * error code (SQLSTATE, such as 57014 for a statement timeout or 55P03 for a lock timeout): the code only, never the
 * message, because the run log is public.
 */
export class AuctionStoreError extends StoreError {
  constructor(status: number | null, rpc: string, readonly code?: string) {
    super(status, rpc);
    this.message = `Auction store ${rpc} ${status === null ? "network failure" : `HTTP ${status}`}${code ? ` (${code})` : ""}`;
  }
}

async function errorCode(response: Response): Promise<string | undefined> {
  const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
  const code = body?.code;
  return typeof code === "string" && /^([0-9A-Z]{5}|PGRST\d{3})$/.test(code) ? code : undefined;
}

/**
 * The functions of 20261113120000_blizzard_auctions.sql, called with the service key. Blizzard auction data has its
 * own tables: it never joins the player-reported market (kb/src/market.ts).
 */
export class AuctionStore {
  constructor(private readonly cfg: { url: string; serviceKey: string; fetchImpl?: typeof fetch }) {}

  private async rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
    let response: Response;
    try {
      response = await (this.cfg.fetchImpl ?? fetch)(`${this.cfg.url.replace(/\/$/, "")}/rest/v1/rpc/${name}`, {
        method: "POST",
        signal: AbortSignal.timeout(60_000),
        headers: {
          apikey: this.cfg.serviceKey,
          Authorization: `Bearer ${this.cfg.serviceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(args),
      });
    } catch {
      throw new AuctionStoreError(null, name);
    }
    if (!response.ok) throw new AuctionStoreError(response.status, name, await errorCode(response));
    const text = await response.text().catch(() => {
      throw new AuctionStoreError(null, name);
    });
    return (text ? JSON.parse(text) : null) as T;
  }

  /** Replace one of a house's documents with a newer snapshot. Null when the stored one is as new or newer. */
  put(region: Region, house: HouseSnapshot, rows: PriceRow[]) {
    return this.rpc<number | null>("blizzard_auctions_put", { p_region: region, p_house: house, p_rows: rows });
  }

  /** Delete every summary and house older than 30 days; returns the rows deleted. */
  purge() {
    return this.rpc<number>("blizzard_auctions_purge", {});
  }

  /** The stored time of each house document in the region, by house id; none past 30 days. */
  async stamps(region: Region): Promise<Map<number, Stamps>> {
    const rows = await this.rpc<{ house_id: number; items_at: string | null; commodities_at: string | null }[]>(
      "blizzard_auctions_stamps", { p_region: region });
    return new Map(rows.map((r) => [r.house_id, { items: r.items_at, commodities: r.commodities_at }]));
  }
}

export type Stamps = Record<DocumentKind, string | null>;
export type JobStore = Pick<AuctionStore, "put" | "purge" | "stamps">;
