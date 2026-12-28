import { ApiError, type ForeverApi, type Region } from "./api.js";
import { ZodError } from "zod";
import { ArmoryDetails, DETAIL_KEYS, detailPath, normalizeDetails, type DetailKey } from "./details.js";
import {
  gearGiven,
  parseCharacter,
  parseGuild,
  SkippedRow,
  type CharacterRow,
  type KnownLevels,
} from "./parse.js";
import {
  outage,
  StoreError,
  type CrawlStore,
  type Kind,
  type QueueRow,
} from "./store.js";

export interface Summary {
  region: Region;
  calls: number;
  guilds: {
    fetched: number;
    unchanged: number;
    missing: number;
    retried: number;
  };
  characters: {
    fetched: number;
    unchanged: number;
    missing: number;
    retried: number;
  };
  skipped: {
    rows: { no_surname: number; invalid_slug: number; slug_mismatch: number };
    members: { no_surname: number; invalid_slug: number };
  };
  /** Characters Blizzard gave no gear list for: left as stored and asked again in a day. Not a row failure. */
  no_gear: number;
  invalid: number;
  rejected: number;
  /** Row failures by reason (which field of which response, never the character), so a changed API is diagnosable. */
  failures: Record<string, number>;
  touch_failed: Record<Kind, number>;
  enqueued: number;
  purged: number;
  /** Set when the retention purge failed; the run itself still counts, so runs and rank snapshots keep going. */
  purge_failed?: string;
  /** Runs in a row, this one included, that made no Blizzard call; null when the run was not recorded. */
  zero_runs: number | null;
}
/** The job fails when this many runs in a row made no call: the queue has starved. */
export const ZERO_RUN_LIMIT = 6;
/**
 * Blizzard rows a run may fail to read before the job fails: this many, or 1% of the rows it read, whichever is more.
 * One odd character among a thousand is deferred and reported as a warning; a changed API breaks many rows at once
 * (and ten stop the run). A row storage refuses still fails the job at once: that points at our own schema.
 */
export const ROW_FAILURE_FLOOR = 3;
export const rowFailureLimit = (rowsRead: number) => Math.max(ROW_FAILURE_FLOOR, Math.ceil(rowsRead * 0.01));
/**
 * A few characters without a gear list are normal. More than half of the characters read, once there are this many to
 * judge by, means Blizzard's answer has changed, and the job fails.
 */
export const NO_GEAR_MIN_READ = 20;
class NoGearList extends Error {}
/** "equipment.equipped_items.3.level" becomes "equipped_items.#.level": one reason per field, not per item. */
const issuePath = (path: readonly PropertyKey[]) =>
  path.map((p) => (typeof p === "number" ? "#" : String(p))).join(".") || "(root)";
/** The type zod says arrived, as ", received string"; only a known type name, so never a value. */
const receivedType = (message: string) => {
  const type = /, received (undefined|null|string|number|boolean|array|object)$/.exec(message)?.[1];
  return type ? `, received ${type}` : "";
};
const MIGRATION = "supabase/migrations/20261117160000_armory_discovery.sql";
/** PostgREST answers 404 for a function that does not exist yet. */
const missingFunction = (error: unknown) => error instanceof StoreError && error.status === 404;
/** Each stored details section and the endpoint that fills it. */
const SECTIONS = [
  ["statistics", "statistics"], ["talents", "specializations"], ["professions", "professions"], ["avatar", "media"],
  ["achievements", "achievements"], ["reputations", "reputations"], ["quests", "quests"], ["playHistory", "achievement-statistics"],
  ["activeQuests", "active-quests"], ["mounts", "mounts"],
] as const;
/** The Armory storage limit is on jsonb's text. Its separators add no more than one space each. */
function fitsDetails(details: unknown): boolean {
  const json = JSON.stringify(details);
  return Buffer.byteLength(json) + (json.match(/[:,]/g)?.length ?? 0) <= 65_536;
}
const transient = (error: unknown) =>
  (error instanceof ApiError || error instanceof StoreError) && error.transient;
/** Stored rows need an extra armory_character/armory_guild read; a future armory_take last_modified column could remove it. */
export interface FileLevels {
  /** Each item's level in the game files; an item they do not know is left out. */
  levels: ReadonlyMap<number, number>;
  /** False when a file those items need could not be read, so a missing item may still be a known one. */
  complete: boolean;
}
export async function runCrawl(cfg: {
  region: Region;
  budget: number;
  api: Pick<ForeverApi, "get">;
  store: CrawlStore;
  now?: () => number;
  /** Lines for the job's log, which anyone can read: what went wrong and why, never limits or names, and no
   * count but that of characters without a gear list. */
  log?: (line: string) => void;
  /** The run's counts, also when the run then fails. Not for a public log. */
  report?: (summary: Summary) => void;
  dryRun?: boolean;
  details?: boolean;
  /**
   * The game files' levels for these items, asked only for a worn item with no level from Blizzard or the stored row.
   * Without it, or when it fails, such an item stays without a level: the refresh never depends on the game files.
   */
  fileLevels?: (itemIds: readonly number[]) => Promise<FileLevels>;
}): Promise<Summary> {
  if (!Number.isSafeInteger(cfg.budget) || cfg.budget < 0)
    throw Error("budget must be a nonnegative integer");
  const { region, api, store, dryRun } = cfg,
    now = cfg.now ?? Date.now;
  const summary: Summary = {
    region,
    calls: 0,
    guilds: { fetched: 0, unchanged: 0, missing: 0, retried: 0 },
    characters: { fetched: 0, unchanged: 0, missing: 0, retried: 0 },
    skipped: {
      rows: { no_surname: 0, invalid_slug: 0, slug_mismatch: 0 },
      members: { no_surname: 0, invalid_slug: 0 },
    },
    no_gear: 0,
    invalid: 0,
    rejected: 0,
    failures: {},
    touch_failed: { character: 0, guild: 0 },
    enqueued: 0,
    purged: 0,
    zero_runs: null,
  };
  let fatal: Error | undefined;
  let unmigrated = false;
  let nonTransientFailures = 0;
  /** Characters whose equipment Blizzard answered for, with or without a gear list. */
  let gearAnswers = 0;
  const logged = new Set<string>();
  function reason(error: unknown): string {
    if (error instanceof ZodError) {
      // The first issue's field and code only: no value, so no name or other character data reaches the log.
      const issue = error.issues[0];
      return issue
        ? `Armory response schema validation failure at ${issuePath(issue.path)} (${issue.code}${receivedType(issue.message)})`
        : "Armory response schema validation failure";
    }
    return error instanceof ApiError || error instanceof StoreError
      ? error.message
      : error instanceof SyntaxError
        ? "Armory response is not valid JSON"
        : error instanceof URIError
          ? "Armory malformed guild href"
          : "Armory unexpected failure";
  }
  function logError(prefix: string, error: unknown) {
    const message = reason(error);
    if (!logged.has(`${prefix}:${message}`)) {
      logged.add(`${prefix}:${message}`);
      cfg.log?.(`armory ${prefix}: ${message}`);
    }
  }
  function fail(error: unknown) {
    if (error === fatal) return;
    logError("fatal", error);
    fatal ??= new Error(reason(error));
  }
  let filesReported = false;
  /** The game files' levels for `ids`; a file that cannot be read is said once per run and stops nothing. */
  async function levelsFromFiles(ids: readonly number[]): Promise<ReadonlyMap<number, number>> {
    const read = await cfg.fileLevels!(ids).catch((): FileLevels => ({ levels: new Map(), complete: false }));
    if (!read.complete && !filesReported) {
      filesReported = true;
      cfg.log?.(
        `::warning::armory ${region}: the game files could not be read in full; stored item levels are kept, and an item with no known level stays without one`,
      );
    }
    return read.levels;
  }
  const authenticationFailure = (error: unknown) =>
    (error instanceof ApiError && error.phase === "oauth") ||
    ((error instanceof ApiError || error instanceof StoreError) &&
      (error.status === 401 || error.status === 403));
  async function defer(
    kind: Kind,
    slug: string,
    error: unknown,
    rejected = false,
  ) {
    // Reserve the failure before awaiting storage, so concurrent workers stop at ten exactly.
    if (fatal || nonTransientFailures >= 10) return;
    nonTransientFailures++;
    if (rejected) summary.rejected++;
    else summary.invalid++;
    const why = `${rejected ? "storage row rejected" : "row failure"}: ${reason(error)}`;
    summary.failures[why] = (summary.failures[why] ?? 0) + 1;
    logError(rejected ? "storage row rejected" : "row failure", error);
    if (nonTransientFailures === 10) {
      fatal = new Error("Stopped after repeated non-transient row failures");
      cfg.log?.("armory stopped: repeated non-transient row failures");
    }
    if (!dryRun) await store.retry(region, kind, slug, "7 days");
  }
  let reserved = 0;
  const starts: number[] = [];
  let gate = Promise.resolve();
  async function get(path: string, opts?: { ifModifiedSince?: string }) {
    const turn = gate.then(async () => {
      while (!fatal) {
        const time = now();
        while (starts.length && starts[0] <= time - 1000) starts.shift();
        if (starts.length < 50) {
          starts.push(time);
          reserved--;
          summary.calls++;
          return;
        }
        await new Promise((r) =>
          setTimeout(r, Math.max(1, starts[0] + 1000 - time)),
        );
      }
    });
    gate = turn;
    await turn;
    if (fatal) throw fatal;
    return api.get(path, "profile", opts);
  }
  async function retry(kind: Kind, slug: string) {
    if (!dryRun) await store.retry(region, kind, slug, "1 hour");
    summary[kind === "guild" ? "guilds" : "characters"].retried++;
  }
  /** Nothing is written over the stored character, and it is neither a failure nor a missing row. */
  async function noGear(slug: string) {
    summary.no_gear++;
    if (!dryRun) await store.retry(region, "character", slug, "1 day");
  }
  /**
   * Count one try against a row. When the answer is lost the count may be saved already, so nothing else is written
   * for the row: if it was not saved, the row is still due and a later run takes it. The read waits for the database
   * to answer again; when it does not, the run ends.
   */
  async function countMissing(kind: Kind, slug: string) {
    if (dryRun) return;
    try {
      await store.missing(region, kind, slug);
    } catch (error) {
      if (!outage(error)) throw error;
      logError("row left as it is", error);
      try {
        await store.guild(region, "");
      } catch (stillDown) {
        fail(stillDown);
      }
    }
  }
  async function missing(kind: Kind, slug: string) {
    await countMissing(kind, slug);
    summary[kind === "guild" ? "guilds" : "characters"].missing++;
  }
  async function skip(
    kind: Kind,
    slug: string,
    reason: keyof Summary["skipped"]["rows"],
  ) {
    summary.skipped.rows[reason]++;
    // Age out the original queue row without scheduling a transient retry.
    await countMissing(kind, slug);
  }
  const pending: CharacterRow[] = [];
  const touches: Record<Kind, string[]> = { character: [], guild: [] };
  async function retryRows(rows: CharacterRow[]) {
    for (const row of rows) await retry("character", row.slug);
  }
  async function flush() {
    if (!pending.length) return;
    const rows = pending.splice(0, 100);
    try {
      try {
        if (!dryRun) await store.upsertCharacters(region, rows);
        summary.characters.fetched += rows.length;
        return;
      } catch (error) {
        if (authenticationFailure(error) || !(error instanceof StoreError))
          throw error;
        if (transient(error)) {
          await retryRows(rows);
          return;
        }
      }
      // Split only a row-rejected batch. Stop sending single writes if storage fails.
      for (let index = 0; index < rows.length; index++) {
        if (fatal) break;
        const row = rows[index];
        try {
          if (!dryRun) await store.upsertCharacters(region, [row]);
          summary.characters.fetched++;
        } catch (error) {
          if (authenticationFailure(error)) throw error;
          if (transient(error)) {
            await retryRows(rows.slice(index));
            return;
          }
          await defer("character", row.slug, error, true);
        }
      }
    } catch (error) {
      fail(error);
    }
  }
  async function flushTouches(kind: Kind) {
    if (!touches[kind].length) return;
    const slugs = touches[kind].splice(0, 100);
    try {
      if (!dryRun) await store.touch(region, kind, slugs);
      summary[kind === "guild" ? "guilds" : "characters"].unchanged +=
        slugs.length;
    } catch (error) {
      if (authenticationFailure(error)) throw error;
      summary.touch_failed[kind] += slugs.length;
      logError("touch batch skipped", error);
      // Keep the rows stale for the next run; a batch-level error says nothing about individual rows.
    }
  }
  async function row(kind: Kind, q: QueueRow, cost: number) {
    let used = 0;
    const read = async (path: string, opts?: { ifModifiedSince?: string }) => {
      used++;
      return get(path, opts);
    };
    try {
      const base =
        kind === "guild"
          ? `/data/wow/guild/${encodeURIComponent(q.slug)}`
          : `/profile/wow/character/${encodeURIComponent(q.slug)}`;
      const stored = q.stored
        ? kind === "character"
          ? await store.character(region, q.slug)
          : await store.guild(region, q.slug)
        : [];
      const oldDetails = kind === "character" ? ArmoryDetails.safeParse(stored[0] && "details" in stored[0] ? stored[0].details : null) : null;
      const agedDetails = oldDetails?.success && SECTIONS.map(([section]) => oldDetails.data[section])
        .some((section) => section && now() - Date.parse(section.asOf) >= 20 * 86_400_000);
      // Rows read before progress was crawled get it on their next turn instead of after a 304.
      const noProgress = oldDetails?.success && !oldDetails.data.achievements && !oldDetails.data.reputations && !oldDetails.data.quests;
      // Backfill older play history and collections. An empty object records that the public endpoints were checked.
      const legacyCollections = oldDetails?.success && oldDetails.data.playHistory?.collections === undefined;
      const legacyPortrait = oldDetails?.success && oldDetails.data.avatar && oldDetails.data.avatar.render === undefined;
      const backfill = cfg.details && kind === "character" && (!oldDetails?.success || oldDetails.data.retry || agedDetails || noProgress ||
        legacyCollections || legacyPortrait || !oldDetails.data.ownerProgressChecked);
      const modified = backfill ? null : stored[0]?.last_modified;
      const result = await read(
        kind === "guild" ? `${base}/roster` : base,
        modified ? { ifModifiedSince: modified } : undefined,
      );
      if (result.status === 404) {
        await missing(kind, q.slug);
        return;
      }
      if (result.status === 304) {
        if (!q.stored) throw Error("unexpected 304");
        touches[kind].push(q.slug);
        if (touches[kind].length >= 100) await flushTouches(kind);
        return;
      }
      if (kind === "guild") {
        const guild = await read(base);
        if (guild.status === 404) {
          await missing(kind, q.slug);
          return;
        }
        if (guild.status !== 200) throw Error("unexpected guild status");
        const parsed = parseGuild(guild.body, result.body, result.lastModified);
        if (parsed.guild.slug !== q.slug) {
          await skip(kind, q.slug, "slug_mismatch");
          return;
        }
        if (!dryRun)
          summary.enqueued += await store.upsertGuild(
            region,
            parsed.guild,
            parsed.members,
          );
        summary.guilds.fetched++;
        summary.skipped.members.no_surname += parsed.skipped.no_surname;
        summary.skipped.members.invalid_slug += parsed.skipped.invalid_slug;
      } else {
        const equipment = await read(`${base}/equipment`);
        if (equipment.status === 404) {
          await missing(kind, q.slug);
          return;
        }
        if (equipment.status !== 200)
          throw Error("unexpected equipment status");
        gearAnswers++;
        // Before the PvP read, whose 404 would remove the stored character.
        if (!gearGiven(equipment.body)) throw new NoGearList();
        const pvp = await read(`${base}/pvp-summary`);
        if (pvp.status === 404) {
          await missing(kind, q.slug);
          return;
        }
        if (pvp.status !== 200) throw Error("unexpected pvp status");
        const parse = (fileLevel?: KnownLevels["fileLevel"]) =>
          parseCharacter(
            result.body,
            equipment.body,
            pvp.body,
            result.lastModified,
            q.slug,
            // Blizzard's equipment answer has no item levels since 2026-11-27: the stored row keeps them (parse.ts).
            { stored: stored[0], fileLevel },
          );
        let parsed = parse();
        // Worn items neither Blizzard nor the stored row has a level for: the game files' level for that item, if any.
        const unknown = parsed.equipment.filter((i) => i.level === null).map((i) => i.item_id);
        if (cfg.fileLevels && unknown.length) {
          const levels = await levelsFromFiles([...new Set(unknown)]);
          if (levels.size) parsed = parse((id) => levels.get(id) ?? null);
        }
        if (parsed.slug !== q.slug) {
          await skip(kind, q.slug, "slug_mismatch");
          return;
        }
        if (cfg.details) {
          const responses: Partial<Record<DetailKey, unknown>> = {};
          const failed = new Set<DetailKey>();
          let retry = false;
          for (const key of DETAIL_KEYS) {
            const path = detailPath(result.body, key, region, q.slug);
            if (!path) continue;
            try {
              const response = await read(path);
              if (response.status === 200) responses[key] = response.body;
            } catch (error) {
              // A permission denied by an optional endpoint does not invalidate the public profile token.
              if (error instanceof ApiError && (error.phase === "oauth" || error.status === 401)) throw error;
              if (error instanceof ApiError && error.status === 403) { logError(`optional ${key} unavailable`, error); continue; }
              retry = true;
              failed.add(key);
              logError(`optional ${key} unavailable`, error);
            }
          }
          const asOf = new Date(now()).toISOString();
          const details = normalizeDetails(responses, asOf);
          details.ownerProgressChecked = true;
          // No play history to read (a 404, a 403 or no achievements link) is still an answer: storing an empty one
          // keeps the row on the conditional-read path instead of a full read on every turn.
          if (!details.playHistory && !failed.has("achievement-statistics")) details.playHistory = { asOf, groups: [], ranked: {} };
          const storedId = stored[0] && "character_id" in stored[0] ? stored[0].character_id : undefined;
          if (oldDetails?.success && storedId === parsed.character_id) {
            for (const [key, endpoint] of SECTIONS) {
              const previous = oldDetails.data[key];
              if (failed.has(endpoint) && previous && now() - Date.parse(previous.asOf) < 30 * 86_400_000) Object.assign(details, { [key]: previous });
            }
          }
          if (details.playHistory && !failed.has("mounts") && !failed.has("pets")) details.playHistory.collections ??= {};
          if (retry) details.retry = true;
          // Owner-only additions must never make the existing Armory character too large to store.
          if ((details.mounts || details.activeQuests) && !fitsDetails(details)) {
            delete details.mounts;
            if (!fitsDetails(details)) delete details.activeQuests;
          }
          Object.assign(parsed, { details });
        }
        // armory_take returns distinct queued identities; the equality check above preserves that.
        pending.push(parsed);
        if (pending.length >= 100) await flush();
      }
    } catch (error) {
      if (error === fatal) return; // A worker cancelled by authentication failure is not a bad row.
      try {
        if (error instanceof NoGearList) await noGear(q.slug);
        else if (error instanceof SkippedRow) await skip(kind, q.slug, error.reason);
        else if (authenticationFailure(error)) fail(error);
        else if (transient(error)) await retry(kind, q.slug);
        else await defer(kind, q.slug, error, error instanceof StoreError);
      } catch (storeError) {
        fail(storeError);
      }
    } finally {
      reserved -= cost - used;
    }
  }
  async function process(kind: Kind, rows: QueueRow[]) {
    let index = 0;
    const cost = kind === "guild" ? 2 : cfg.details ? 3 + DETAIL_KEYS.length : 3;
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        while (!fatal && index < rows.length) {
          if (summary.calls + reserved + cost > cfg.budget) return;
          const q = rows[index++];
          reserved += cost;
          await row(kind, q, cost);
        }
      }),
    );
  }
  // Guild rosters (2 calls each) get at most a quarter of the budget, so a long guild queue cannot starve
  // character reads and refreshes. The spider queues no more guilds per run than a run can read.
  const guildRows = Math.floor(cfg.budget / 8);
  try {
    if (!dryRun) {
      summary.enqueued = await store.seedFromPlayers();
      try {
        summary.enqueued += await store.spiderGuilds(region, guildRows);
      } catch (error) {
        if (!missingFunction(error)) throw error;
        unmigrated = true;
      }
    }
    await process("guild", await store.take(region, "guild", guildRows));
    if (!fatal)
      await process(
        "character",
        await store.take(region, "character", cfg.budget - summary.calls),
      );
  } catch (error) {
    fail(error);
  } finally {
    try {
      await flush();
    } catch (error) {
      fail(error);
    }
    try {
      await flushTouches("character");
      await flushTouches("guild");
    } catch (error) {
      fail(error);
    }
    try {
      if (!dryRun) summary.purged = await store.purge();
    } catch (error) {
      // Retention clean-up only: a failed purge must not stop the run record or the rank snapshot after it.
      summary.purge_failed = reason(error);
      cfg.log?.(`::warning::armory ${region}: purge failed (${summary.purge_failed})`);
    }
  }
  if (!fatal && !dryRun && !unmigrated) {
    try {
      summary.zero_runs = await store.recordRun(region, summary.calls);
    } catch (error) {
      if (missingFunction(error)) unmigrated = true;
      else fail(error);
    }
  }
  const rowsRead =
    summary.characters.fetched + summary.guilds.fetched + summary.invalid;
  const rowFailuresFail =
    summary.rejected > 0 || summary.invalid >= rowFailureLimit(rowsRead);
  if (summary.invalid && !rowFailuresFail)
    // A GitHub Actions warning: shown on the run, not a failed job.
    cfg.log?.(
      `::warning::armory ${region}: some rows could not be read and wait for a later run (${Object.keys(summary.failures).join("; ")})`,
    );
  if (summary.no_gear)
    cfg.log?.(
      `::warning::armory ${region}: Blizzard gave no gear list for ${summary.no_gear} character(s); they stay as stored and are asked again in a day`,
    );
  cfg.report?.(summary);
  if (fatal) throw fatal;
  if (unmigrated)
    throw Error(`Armory discovery functions are missing: apply ${MIGRATION}`);
  if (gearAnswers >= NO_GEAR_MIN_READ && summary.no_gear * 2 > gearAnswers)
    throw Error(
      `Armory ${region}: more than half of the characters read had no gear list; Blizzard's equipment answer may have changed`,
    );
  if (rowFailuresFail)
    throw Error("Too many armory row failures; those rows wait for a later run");
  const failedTouches =
    summary.touch_failed.character + summary.touch_failed.guild;
  if (failedTouches)
    throw Error("Some armory touch updates failed");
  if (summary.zero_runs !== null && summary.zero_runs >= ZERO_RUN_LIMIT)
    throw Error(
      `Armory ${region} made no Blizzard calls for several runs in a row: the queue is empty and nothing is due. Check the discovery seeds.`,
    );
  return summary;
}
