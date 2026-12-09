import { scoreCharacter, type ScoreCharacterRef, type ScoreContext } from "./everloot-score.js";

export type ProgressionEvidence = "own-kill-events" | "legacy-aggregate" | "unavailable";

export type RankableProgression =
  | { status: "rankable"; value: number }
  | { status: "unranked"; value: null; reason: "legacy-aggregate" | "unavailable" | "unconfirmed" };

const unranked = (reason: Extract<RankableProgression, { status: "unranked" }>["reason"]): RankableProgression =>
  ({ status: "unranked", value: null, reason });
/** Only event-level records can establish participation. The caller derives provenance before building the score context. */
export function rankableProgression(ref: ScoreCharacterRef, context: ScoreContext, evidence: ProgressionEvidence): RankableProgression {
  if (evidence === "legacy-aggregate") return unranked("legacy-aggregate");
  const facts = context.progress;
  if (evidence !== "own-kill-events" || !facts) return unranked("unavailable");
  const seasonStart = Math.max(Date.parse(facts.seasonStart), Date.parse(context.launch));
  if (!(seasonStart <= context.asOf.getTime())) return unranked("unavailable");

  const score = scoreCharacter(ref, context);
  if (score.progress.status !== "scored" || !Number.isFinite(score.progress.points)) return unranked("unavailable");
  const value = score.progress.points;
  if (value === 0 && (score.kills.dropped["not confirmed"] || score.kills.dropped["reported, not confirmed"])) {
    return unranked("unconfirmed");
  }
  return { status: "rankable", value };
}
