import { readGuildProgressionRanking, type GuildProgressionRank } from "./progression";
import { unstable_cache } from "next/cache";
import { ARMORY_BOARDS, ARMORY_METRICS, armoryOn, isArmoryRegion, type ArmoryMetric, type ArmoryRegion } from "./armory";
import { loadGuildDirectory } from "./armory-guilds";
import { armoryStore, type ArmoryBoardRow, type ArmoryGuildRow } from "./armory-store";
import { GUILD_SEARCH_TAG } from "./guilds";
import { PLAYER_SEARCH_TAG } from "@/app/players/player-view";
import { playerStore } from "./player-store";

// The leaderboards the /rankings hub leads with: every armory character board as a card with its top three, guild
// gear, and guild progression by the linked-character rule (lib/progression.ts), the only guild ladder
// (docs/design/specs/2026-12-03-guilds-one-home.md). Each is a preview of a page that lists everything; the hub never
// computes a rank itself.

/** Rows each guild board previews; its full list is one link away. */
export const BOARD_PREVIEW = 10;
/** Rows each character board's card shows: the head of the board, its full list one link away. */
export const BOARD_TOP = 3;

/** One character board's top three, US and EU ranked together (or the region chosen): null rows when the armory could not be read. */
type BoardPreviewRow = ArmoryBoardRow & { portrait: string | null };
export interface BoardTop { metric: ArmoryMetric; rows: BoardPreviewRow[] | null }
/**
 * The guild gear board keeps guilds with at least this many members read (owner decision D6, the benchmark's
 * recommended default, awaiting the owner): one member's gear is not a guild's. The guild search still finds them all.
 */
export const GUILD_GEAR_MIN_READ = 5;

/**
 * Guilds by the average item level of the members read, newest read first among equals (the directory's order).
 * `minRead` is the minimum the database applied; absent until 20261126110000_armory_honest_ranks.sql is applied.
 */
export type GuildGear = { state: "ready"; rows: ArmoryGuildRow[]; minRead?: number } | { state: "not-ready" } | { state: "unreachable" };

export interface Leaderboards {
  progression?: GuildProgressionRank[];
  /** A board, or the hide counter, could not be read: the page is shown but never kept as a shared copy. */
  incomplete?: true;
  region: ArmoryRegion | null;
  /** Every board's top, in board order; null while the armory is off. */
  characters: BoardTop[] | null;
  /** Null while the armory is off. */
  guildGear: GuildGear | null;
  bestOfClass: ArmoryBoardRow[] | null;
}

/** `?region=us|eu` in any casing, anything else every region. */
export function leaderboardRegion(raw: string | undefined): ArmoryRegion | null {
  const r = raw?.toLowerCase();
  return isArmoryRegion(r) ? r : null;
}

/** The guild hide list, or null when it could not be read (then no guild is listed). */
async function hiddenGuilds(): Promise<Set<string> | null> {
  try { return await playerStore().hiddenGuilds(); } catch { return null; }
}

/**
 * The boards' reads are kept five minutes (the metric pages keep theirs thirty); a hide clears them through its tags.
 * Each also takes the site's hide counter as an argument, which makes it part of the kept list's key: a request that
 * began before a hide can save its list, but only under the old counter, where no later request looks.
 */
const BOARDS_KEPT_SECONDS = 300;

/** Every board's top three and their saved Armory portraits. Each character's portrait is read once across the cards. */
async function readBoardTops(region: ArmoryRegion | null): Promise<BoardTop[]> {
  const store = armoryStore();
  const portraits = new Map<string, Promise<string | null>>();
  const withPortrait = async (row: ArmoryBoardRow): Promise<BoardPreviewRow> => {
    const key = `${row.region}/${row.slug}`;
    let portrait = portraits.get(key);
    if (!portrait) {
      portrait = store.character(row.region, row.slug).then((character) => character?.details?.avatar?.url ?? null).catch(() => null);
      portraits.set(key, portrait);
    }
    return { ...row, portrait: await portrait };
  };
  return Promise.all(ARMORY_METRICS.map(async (metric) => {
    const rows = await store.boardFiltered(ARMORY_BOARDS[metric].key, region, null, null, null, BOARD_TOP).catch(() => null);
    return { metric, rows: rows && await Promise.all(rows.map(withPortrait)) };
  }));
}
const boardTops = unstable_cache((region: ArmoryRegion | null, ..._revision: string[]) => readBoardTops(region),
  ["rankings-board-tops"], { revalidate: BOARDS_KEPT_SECONDS, tags: [PLAYER_SEARCH_TAG] });

const readBestOfClass = (region: ArmoryRegion | null) => armoryStore().topPerClass("gear_score", region, null);
const bestOfClass = unstable_cache((region: ArmoryRegion | null, ..._revision: string[]) => readBestOfClass(region),
  ["rankings-best-of-class"], { revalidate: BOARDS_KEPT_SECONDS, tags: [PLAYER_SEARCH_TAG] });

/** The directory's top of the average-item-level sort; an unreachable read throws, so it is never kept. */
async function readGuildGear(region: ArmoryRegion | null): Promise<GuildGear> {
  const dir = await loadGuildDirectory({ prefix: null, region, ruleset: null, sort: "item-level", page: 1 }, await hiddenGuilds(), GUILD_GEAR_MIN_READ);
  if (dir.state === "unreachable") throw new Error("guild directory unreachable");
  if (dir.state !== "ready") return { state: "not-ready" };
  // A guild with no member read has no gear to rank by.
  const rows = dir.rows.filter((g) => g.averageItemLevel !== null).slice(0, BOARD_PREVIEW);
  return dir.minRead === undefined ? { state: "ready", rows } : { state: "ready", rows, minRead: dir.minRead };
}
const guildGear = unstable_cache((region: ArmoryRegion | null, ..._revision: string[]) => readGuildGear(region),
  ["rankings-guild-gear"], { revalidate: BOARDS_KEPT_SECONDS, tags: [GUILD_SEARCH_TAG, PLAYER_SEARCH_TAG] });

/**
 * Every board at once; a board that cannot be read says so on its own, never the whole hub. `revision` is the site's
 * hide counter, read before this call; null means it could not be read, so no kept list is used.
 */
export async function loadLeaderboards(region: ArmoryRegion | null, revision: string | null): Promise<Leaderboards> {
  const armory = armoryOn();
  const [characters, gear, best, progression] = armory ? await Promise.all([
    revision === null ? readBoardTops(region) : boardTops(region, revision),
    (revision === null ? readGuildGear(region) : guildGear(region, revision)).catch((): GuildGear => ({ state: "unreachable" })),
    (revision === null ? readBestOfClass(region) : bestOfClass(region, revision)).catch(() => null),
    readGuildProgressionRanking(region, revision),
  ]) : [null, null, null, []];
  const incomplete = armory && (revision === null || best === null || progression === null || gear?.state === "unreachable"
    || characters!.some((board) => board.rows === null));
  return {
    region, characters, guildGear: gear, bestOfClass: best,
    ...(progression?.length ? { progression } : {}), ...(incomplete ? { incomplete: true } : {}),
  };
}
