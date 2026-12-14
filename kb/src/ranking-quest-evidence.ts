import { MAX_QUESTS, type ProfileDetails } from "./armory/details.js";

/** The caller selects the published checklist applicable to the board's cohort. */
export interface PublicQuestChecklist {
  id: string;
  version: string;
  questIds: readonly number[];
}

type CompletedQuests = NonNullable<ProfileDetails["quests"]>;
type QuestSnapshot = Readonly<Pick<CompletedQuests, "asOf" | "partial"> & { completed: readonly number[] }>;

export interface QuestRankingEvidence {
  eligibility: "eligible" | "missing_quest_history" | "quest_history_capped" | "quest_history_partial" | "invalid_checklist";
  checklistId: string;
  checklistVersion: string;
  /** Exact number of matched quests when eligible. */
  value: number | null;
  /** Observed matches. This is a lower bound for capped or partial history. */
  completed: number | null;
  total: number | null;
  observedAt: string | null;
}

export function questRankingEvidence(checklist: PublicQuestChecklist, quests: QuestSnapshot | null | undefined): QuestRankingEvidence {
  const tracked = new Set(checklist.questIds);
  const base = { checklistId: checklist.id, checklistVersion: checklist.version, observedAt: quests?.asOf ?? null };
  if (!checklist.id.trim() || !checklist.version.trim() || !tracked.size ||
      checklist.questIds.some((id) => !Number.isInteger(id) || id <= 0 || id > 2_147_483_647)) {
    return { ...base, eligibility: "invalid_checklist", value: null, completed: null, total: null };
  }
  const total = tracked.size;
  if (!quests) return { ...base, eligibility: "missing_quest_history", value: null, completed: null, total };

  const completed = new Set(quests.completed.filter((id) => tracked.has(id))).size;
  // A snapshot at the cap may have lost IDs, including snapshots written before the partial flag existed.
  if (quests.completed.length >= MAX_QUESTS) return { ...base, eligibility: "quest_history_capped", value: null, completed, total };
  if (quests.partial) return { ...base, eligibility: "quest_history_partial", value: null, completed, total };
  return { ...base, eligibility: "eligible", value: completed, completed, total };
}
