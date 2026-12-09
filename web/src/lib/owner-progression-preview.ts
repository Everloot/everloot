import { MAX_QUESTS, type ProfileDetails } from "@kb/armory/details";
import { characterProgression, DUNGEON_PROGRESS_CATALOG, trackedDungeons, type ProgressionKill } from "@kb/progression";
import type { ActiveLockout } from "./character-facts";

type BossEvidence = { capturedAt: string; kills: readonly ProgressionKill[] };
type LockoutEvidence = { capturedAt: string; rows: readonly ActiveLockout[] };
const percent = (completed: number, total: number) => Math.round(100 * completed / total);
const dungeonCatalogue = trackedDungeons();

/** Private coverage preview. These percentages describe a pinned checklist, not a public ranking. */
export function ownerProgressPreview(
  bosses: BossEvidence | null,
  quests: ProfileDetails["quests"] | null,
  trackedQuestIds: readonly number[],
  lockouts: LockoutEvidence | null,
) {
  const dungeons = bosses ? characterProgression(dungeonCatalogue, bosses.kills) : [];
  const bossesDefeated = dungeons.reduce((sum, dungeon) => sum + (dungeon.killed ?? 0), 0);
  const bossesTracked = dungeons.reduce((sum, dungeon) => sum + dungeon.total, 0);
  const tracked = new Set(trackedQuestIds);
  const questIds = new Set(quests?.completed);
  const completed = [...tracked].filter((id) => questIds.has(id)).length;
  const partial = quests?.partial === true || (quests?.completed.length ?? 0) >= MAX_QUESTS;
  return {
    dungeons: bosses && bossesTracked > 0 ? {
      completed: dungeons.filter((dungeon) => dungeon.state === "cleared").length, total: dungeons.length,
      bossesDefeated, bossesTracked, score: percent(bossesDefeated, bossesTracked),
      capturedAt: bosses.capturedAt, catalogue: DUNGEON_PROGRESS_CATALOG, source: "addon" as const,
      instances: dungeons.map(({ id, name, killed, total, newestKillDay, bosses, defeated }) => ({
        id, name, killed, total, newestKillDay,
        bosses: bosses.map((boss) => ({ ...boss, recordedDefeat: defeated.includes(boss.id) })),
      })),
    } : null,
    quests: quests ? {
      completed, total: tracked.size, score: tracked.size > 0 && !partial ? percent(completed, tracked.size) : null,
      reportedCompleted: questIds.size, partial, capturedAt: quests.asOf, source: "blizzard" as const,
    } : null,
    lockouts: lockouts ? {
      capturedAt: lockouts.capturedAt, active: lockouts.rows.length,
      encountersRemaining: lockouts.rows.reduce((count, row) => count + row.total - row.killed, 0),
      nextResetAt: lockouts.rows.map(({ resetAt }) => resetAt).sort()[0] ?? null,
    } : null,
    performance: null,
  };
}

export type OwnerProgressPreview = ReturnType<typeof ownerProgressPreview>;
