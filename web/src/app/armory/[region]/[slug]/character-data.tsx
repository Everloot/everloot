import Link from "@/components/Link";
import { cache } from "react";
import type { Fact } from "@/components/ui";
import {
  armoryBoardHref, isArmoryRegion, metricOfKey, PLAY_HISTORY_METRICS, rankText, regionLabel, slugFromSegment, validArmorySlug, ARMORY_BOARDS,
} from "@/lib/armory";
import { armoryStore, type ArmoryCharacter, type ArmoryRank, type ArmoryRankSnapshot } from "@/lib/armory-store";
import { loadCatalog } from "@/lib/completion-lists";
import { loadCharacterProgression } from "@/lib/progression";
import { loadWorldFacts } from "@/lib/rollup-compute";
import { publicZones, zoneContents } from "@/lib/zones";
import type { CharacterTabId, SheetParts } from "../../character-tabs";
import type { HistoryRank } from "../../profile";
import { link } from "../../parts";
import type { RankBadge } from "./sheet";

/**
 * The character page's reads, each once per request (React cache): the page, its metadata and a tab opened later each
 * ask for what they need and share the answer. A rendered page reads storage; the edge cache keeps a copy only under the
 * character's current checked_at (src/lib/armory-cache-key.ts), so a hide still applies to the next request.
 */

/**
 * Set, once per request, when a side read below gives up and the page shows less than it would. The page then carries
 * the degraded marker (components/EdgeDegraded.tsx), so the Worker's edge cache never keeps a copy missing a read.
 */
export const sideReads = cache(() => ({ failed: false }));
/** A catch handler that records the failure and answers `fallback`. */
export const sideReadFallback = <T,>(fallback: T) => (): T => {
  sideReads().failed = true;
  return fallback;
};

/** The character, null when there is none (or the address is not one), "unreachable" when storage did not answer. */
export const loadCharacter = cache(async (region: string, segment: string): Promise<ArmoryCharacter | null | "unreachable"> => {
  const slug = slugFromSegment(segment);
  if (!isArmoryRegion(region) || slug === null || !validArmorySlug(slug)) return null;
  try { return await armoryStore().character(region, slug); } catch { return "unreachable"; }
});

/** A rank the store cannot give leaves the ranks out; the rest of the page stands. */
export const loadRanks = cache((region: string, slug: string): Promise<ArmoryRank[]> =>
  armoryStore().rank(region, slug).catch(sideReadFallback([] as ArmoryRank[])));

export const loadRankHistory = cache(async (region: string, slug: string): Promise<ArmoryRankSnapshot[]> =>
  await armoryStore().rankHistory?.(region, slug).catch(sideReadFallback([] as ArmoryRankSnapshot[])) ?? []);

/** Kills that could not be read leave a page that says so: marked degraded, so the edge cache drops that copy soon. */
export const loadProgression = cache(async (region: string, slug: string) => {
  const progression = await loadCharacterProgression(region, slug);
  if (progression.dungeons.unavailable) sideReads().failed = true;
  return progression;
});

/** Achievement category names come from player reports only (the game files carry the id); none read leaves "Other". */
async function loadCategories(c: ArmoryCharacter): Promise<Map<number, string>> {
  if (!c.details?.achievements?.rows.length) return new Map();
  return loadCatalog()
    .then((cat) => new Map((cat?.achievements ?? []).flatMap((a) => (a.category ? [[a.achievementId, a.category] as const] : []))))
    .catch(sideReadFallback(new Map<number, string>()));
}

const historyKeys = new Set<string>(PLAY_HISTORY_METRICS.map((m) => ARMORY_BOARDS[m].key));
const boardHref = (c: ArmoryCharacter, metric: Parameters<typeof armoryBoardHref>[0]) =>
  armoryBoardHref(metric, { region: isArmoryRegion(c.region) ? c.region : null, ruleset: c.rulesetId });

/** The character's own count on a board, from the profile row or Blizzard's play history; undefined when not read. */
const PLAY_HISTORY_COUNT: Record<string, keyof NonNullable<NonNullable<ArmoryCharacter["details"]>["playHistory"]>["ranked"]> = {
  quests_completed: "quests", creatures_killed: "creatures", fish_caught: "fish", flight_paths: "flights", dungeons_entered: "dungeons", total_deaths: "deaths",
};
function countOn(c: ArmoryCharacter, metric: ArmoryRank["metric"]): number | null | undefined {
  if (metric === "item_level") return c.itemLevel;
  if (metric === "gear_score") return c.gearScore;
  if (metric === "honorable_kills") return c.honorableKills;
  const key = PLAY_HISTORY_COUNT[metric];
  return key ? c.details?.playHistory?.ranked[key] : undefined;
}

/** The ranks worth showing: a count of 0 (or none read) ranks the character only among others with nothing, so it gets none. */
export function shownRanks(c: ArmoryCharacter, ranks: ArmoryRank[]): ArmoryRank[] {
  return ranks.filter((r) => (countOn(c, r.metric) ?? 0) > 0);
}

/** The honorable-kills rank sits with the kills in the PvP tab; the gear ranks stay with the numbers above the tabs. */
function pvpFacts(c: ArmoryCharacter, ranks: ArmoryRank[]): Fact[] {
  return shownRanks(c, ranks).filter((r) => r.metric === "honorable_kills").flatMap((r) => {
    const metric = metricOfKey(r.metric);
    if (!metric) return [];
    return [{ label: `${ARMORY_BOARDS[metric].title} rank`, value: <Link href={boardHref(c, metric)} className={link}>{rankText(r)}</Link>, numeric: true }];
  });
}

/** The play-history ranks sit beside their counts in the Play history tab. */
function historyRanks(c: ArmoryCharacter, ranks: ArmoryRank[]): HistoryRank[] {
  return shownRanks(c, ranks).flatMap((r) => {
    const metric = metricOfKey(r.metric);
    return metric && historyKeys.has(r.metric)
      ? [{ metric, rank: r.rank, of: r.of, ...(r.tied === undefined ? {} : { tied: r.tied }), href: boardHref(c, metric) }]
      : [];
  });
}

/**
 * Every rank but the play-history ones shows under its number in the page's head, scoped by region and ruleset, in the
 * same words as every other rank (rankText: the tie count and top share once the database returns them). `c` is the
 * character with trusted numbers only (withFileLevels): a gear rank by a wrong total is as wrong as the total (#2184).
 */
export function rankBadges(c: ArmoryCharacter, ranks: ArmoryRank[], history: readonly ArmoryRankSnapshot[] = []): RankBadge[] {
  return shownRanks(c, ranks).flatMap((r) => {
    const metric = metricOfKey(r.metric);
    if (!metric || historyKeys.has(r.metric)) return [];
    const previous = history.find((snapshot) => snapshot.metric === r.metric);
    const scope = `${regionLabel(c.region)} ${c.ruleset}`, rank = rankText(r);
    return [{
      label: `${scope} · ${ARMORY_BOARDS[metric].title} ${rank}`, metric, scope, rank,
      href: boardHref(c, metric), position: r.rank, population: r.of,
      change: previous ? { places: previous.position - r.rank, since: previous.captured_on } : undefined,
    }];
  });
}

/** What one tab needs beyond the character, read only for that tab. */
export async function tabParts(c: ArmoryCharacter, id: CharacterTabId): Promise<SheetParts> {
  switch (id) {
    case "achievements": return { categories: await loadCategories(c) };
    case "quests": {
      if (!c.details?.quests?.completed.length) return {};
      const completed = new Set(c.details.quests.completed);
      const [catalog, world] = await Promise.all([
        loadCatalog().catch(sideReadFallback(null)),
        loadWorldFacts().catch(sideReadFallback(null)),
      ]);
      if (world?.unreachable) sideReads().failed = true;
      const chains = (catalog?.chains ?? []).flatMap((chain) => {
        if (!chain.confirmed || chain.truncated || !chain.questIds.length) return [];
        const ids = [...new Set(chain.questIds)];
        const done = ids.filter((id) => completed.has(id)).length;
        return done ? [{ id: chain.questLineId, name: chain.name, completed: done, total: ids.length }] : [];
      });
      const side = c.faction.toLowerCase();
      const contents = world && !world.unreachable ? zoneContents(world) : null;
      const zones = contents ? publicZones().flatMap(({ mapId, name }) => {
        const quests = contents.get(mapId)?.quests ?? [];
        const ids = new Set(quests.filter((quest) => quest.side === side || quest.side === "both").map((quest) => quest.questId));
        const done = [...ids].filter((questId) => completed.has(questId)).length;
        return done ? [{ id: mapId, name, completed: done, total: ids.size }] : [];
      }) : [];
      const byProgress = (a: { completed: number; total: number; name: string }, b: typeof a) =>
        b.completed / b.total - a.completed / a.total || a.name.localeCompare(b.name);
      return { questChains: chains.sort(byProgress), questZones: zones.sort(byProgress) };
    }
    case "pvp": return { pvpFacts: pvpFacts(c, await loadRanks(c.region, c.slug)) };
    case "history": return { historyRanks: historyRanks(c, await loadRanks(c.region, c.slug)) };
    case "progress": return { progression: await loadProgression(c.region, c.slug) };
    default: return {};
  }
}
