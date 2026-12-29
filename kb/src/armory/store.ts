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
/** A request that has no answer after this long has failed. */
const REQUEST_MS = 15_000;
/** Waits between the tries of one call. With the tries themselves they stay inside CALL_MS. */
const WAITS_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 20_000];
/** The most one call keeps trying, from its first try on. */
const CALL_MS = 60_000;
/**
 * The rank copy writes a row for every stored character, so it alone may take longer: the database stops it after 45
 * seconds (supabase/migrations/20261229120000_armory_rank_copy_time_limit.sql). `request` is longer than that, so the
 * database answers before this side gives up. `call` has room for a first try whose answer is lost and a full second
 * one. `least` is longer than the database's limit too: a try that could end before the database answers is not sent.
 */
const RANK_COPY = { request: 50_000, least: 46_000, call: 102_000 };
/** `least`: a retry with less time than this left is not worth sending. */
const NORMAL = { request: REQUEST_MS, least: 5_000, call: CALL_MS };
const limits = (name: string) => (name === "armory_snapshot_ranks" ? RANK_COPY : NORMAL);
/** The most one run spends on retries in all, so many short outages cannot use up the job's time. */
const RUN_MS = 5 * 60_000;
/**
 * Calls whose second run would not leave what one run leaves, so each is sent once. An error does not say whether
 * the first try was saved: the answer can be lost after the commit. From the functions in supabase/migrations:
 * - armory_record_run and armory_retry add one to a counter; armory_missing adds one for a row that is not stored.
 * - armory_spider_guilds and armory_purge work through a limited batch: a second call takes the next batch.
 * Every other call either only reads or writes the same rows again (upserts, touches, the rank copy of a day, and the
 * cleanup of hidden characters).
 */
const SENT_ONCE: ReadonlySet<string> = new Set([
  "armory_record_run",
  "armory_retry",
  "armory_missing",
  "armory_spider_guilds",
  "armory_purge",
]);
/** A server error or no answer at all: what a short outage looks like. */
export const outage = (error: unknown): error is StoreError =>
  error instanceof StoreError &&
  (error.status === null || (error.status >= 500 && error.status <= 599));

export class ArmoryStore {
  /** The last answer was an outage error. */
  private failing = false;
  /** A call used up its time, and nothing has worked since: later calls get one try each. */
  private gaveUp = false;
  /** Set while one call is retrying. The others wait for it, so eight workers do not retry at once. */
  private retrying: Promise<void> | undefined;
  private retriedMs = 0;
  constructor(
    private readonly cfg: {
      url: string;
      serviceKey: string;
      fetchImpl?: typeof fetch;
      now?: () => number;
      sleep?: (ms: number) => Promise<void>;
    },
  ) {}
  /** One database call. Outage errors are retried, except for the calls in SENT_ONCE. */
  async rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    if (!SENT_ONCE.has(name)) return this.repeatable<T>(name, args);
    while (this.retrying) await this.retrying;
    if (this.failing) {
      // Wait out the outage on a read of nothing, so the one try is not spent on a database known to be down.
      try {
        await this.repeatable("armory_guild", { p_region: "us", p_slug: "" });
      } catch (error) {
        throw error instanceof StoreError ? new StoreError(error.status, name) : error;
      }
    }
    return this.send<T>(name, args, REQUEST_MS);
  }
  private async repeatable<T>(name: string, args: Record<string, unknown>): Promise<T> {
    while (this.retrying) await this.retrying;
    const now = this.cfg.now ?? (() => performance.now());
    const { request, least, call } = limits(name);
    const started = now();
    let failure: StoreError;
    try {
      return await this.send<T>(name, args, request);
    } catch (error) {
      if (!outage(error)) throw error;
      failure = error;
    }
    // Another call may be retrying already. When it gives up, this one does too, without one more request.
    while (this.retrying) await this.retrying;
    if (this.gaveUp) throw failure;
    let done!: () => void;
    this.retrying = new Promise((resolve) => (done = resolve));
    const from = now();
    // Time spent waiting for another call's retries is not this call's own.
    const deadline = Math.min(Math.max(started, from - request) + call, from + RUN_MS - this.retriedMs);
    try {
      for (const wait of WAITS_MS) {
        if (now() + wait + least > deadline) break;
        await (this.cfg.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms))))(wait);
        // The wait can end late, so the time left is checked again.
        const left = deadline - now();
        if (left < least) break;
        try {
          return await this.send<T>(name, args, Math.min(request, left));
        } catch (error) {
          if (!outage(error)) throw error;
          failure = error;
        }
      }
      this.gaveUp = true;
      throw failure;
    } finally {
      this.retriedMs += now() - from;
      this.retrying = undefined;
      done();
    }
  }
  private async send<T>(name: string, args: Record<string, unknown>, timeoutMs: number): Promise<T> {
    try {
      const value = await this.request<T>(name, args, timeoutMs);
      this.failing = this.gaveUp = false;
      return value;
    } catch (error) {
      // Any other error is still an answer, so the outage is over.
      if (outage(error)) this.failing = true;
      else this.failing = this.gaveUp = false;
      throw error;
    }
  }
  private async request<T>(name: string, args: Record<string, unknown>, timeoutMs: number): Promise<T> {
    let response: Response;
    try {
      response = await (this.cfg.fetchImpl ?? fetch)(
        `${this.cfg.url.replace(/\/$/, "")}/rest/v1/rpc/${name}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(Math.max(1, Math.round(timeoutMs))),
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
  /** Save the region's ranks as those of `day` (UTC, YYYY-MM-DD). A day that is already saved stays as it is. */
  snapshotRanks(region: Region, day: string) {
    return this.rpc<number>("armory_snapshot_ranks", { p_region: region, p_day: day });
  }
  /** Remove rows a hide had to leave because they were in use, as during the rank copy; returns how many. */
  purgeHidden() {
    return this.rpc<number>("armory_purge_hidden");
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
