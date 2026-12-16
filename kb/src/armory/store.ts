import type { Region } from "./api.js";
import type { CharacterRow, GuildRow, MemberRow } from "./parse.js";
export type Kind = "character" | "guild";
export interface QueueRow {
  slug: string;
  tries: number;
  stored: boolean;
}
export class StoreError extends Error {
  /** `rpc` names the failing function in the message, so a run log shows which call broke. */
  constructor(
    readonly status: number | null,
    readonly rpc?: string,
  ) {
    super(
      `Armory RPC ${rpc ? `${rpc} ` : ""}${status === null ? "network failure" : `HTTP ${status}`}`,
    );
  }
  get transient(): boolean {
    return (
      this.status === null ||
      this.status === 429 ||
      (this.status >= 500 && this.status <= 599)
    );
  }
}
export class ArmoryStore {
  constructor(
    private readonly cfg: {
      url: string;
      serviceKey: string;
      fetchImpl?: typeof fetch;
    },
  ) {}
  async rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    let response: Response;
    try {
      response = await (this.cfg.fetchImpl ?? fetch)(
        `${this.cfg.url.replace(/\/$/, "")}/rest/v1/rpc/${name}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(15_000),
          headers: {
            apikey: this.cfg.serviceKey,
            Authorization: `Bearer ${this.cfg.serviceKey}`,
            "Content-Type": "application/json",
            Prefer: "return=representation",
          },
          body: JSON.stringify(args),
        },
      );
    } catch {
      throw new StoreError(null, name);
    }
    if (!response.ok) throw new StoreError(response.status, name);
    let text: string;
    try {
      text = await response.text();
    } catch {
      throw new StoreError(null, name);
    }
    return (text ? JSON.parse(text) : null) as T;
  }
  seedFromPlayers() {
    return this.rpc<number>("armory_seed_from_players");
  }
  snapshotRanks(region: Region) {
    return this.rpc<number>("armory_snapshot_ranks", { p_region: region });
  }
  /** Queue up to `limit` never-read guilds that stored characters name; returns how many were queued. */
  spiderGuilds(region: Region, limit: number) {
    return this.rpc<number>("armory_spider_guilds", {
      p_region: region,
      p_limit: limit,
    });
  }
  /** Record a finished run; returns how many runs in a row, this one included, made no Blizzard call. */
  recordRun(region: Region, calls: number) {
    return this.rpc<number>("armory_record_run", {
      p_region: region,
      p_calls: calls,
    });
  }
  take(region: Region, kind: Kind, limit: number) {
    return this.rpc<QueueRow[]>("armory_take", {
      p_region: region,
      p_kind: kind,
      p_limit: limit,
    });
  }
  character(region: Region, slug: string) {
    return this.rpc<{ last_modified: string | null; character_id?: number; details?: unknown }[]>("armory_character", {
      p_region: region,
      p_slug: slug,
    });
  }
  guild(region: Region, slug: string) {
    return this.rpc<{ last_modified: string | null }[]>("armory_guild", {
      p_region: region,
      p_slug: slug,
    });
  }
  upsertCharacters(region: Region, rows: CharacterRow[]) {
    return this.rpc<number>("armory_upsert_characters", {
      p_region: region,
      p_rows: rows,
    });
  }
  upsertGuild(region: Region, guild: GuildRow, members: MemberRow[]) {
    return this.rpc<number>("armory_upsert_guild", {
      p_region: region,
      p_guild: guild,
      p_members: members,
    });
  }
  touch(region: Region, kind: Kind, slugs: string[]) {
    return this.rpc<number>("armory_touch", {
      p_region: region,
      p_kind: kind,
      p_slugs: slugs,
    });
  }
  missing(region: Region, kind: Kind, slug: string) {
    return this.rpc<void>("armory_missing", {
      p_region: region,
      p_kind: kind,
      p_slug: slug,
    });
  }
  retry(region: Region, kind: Kind, slug: string, delay: string) {
    return this.rpc<void>("armory_retry", {
      p_region: region,
      p_kind: kind,
      p_slug: slug,
      p_delay: delay,
    });
  }
  purge() {
    return this.rpc<number>("armory_purge");
  }
}
export type CrawlStore = Pick<
  ArmoryStore,
  | "seedFromPlayers"
  | "spiderGuilds"
  | "recordRun"
  | "take"
  | "character"
  | "guild"
  | "upsertCharacters"
  | "upsertGuild"
  | "touch"
  | "missing"
  | "retry"
  | "purge"
>;
