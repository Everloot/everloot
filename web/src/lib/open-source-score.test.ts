import { expect, test } from "vitest";
import { scoreSeason, type ContributionEvent } from "./open-source-score";

function event(kind: ContributionEvent["kind"], key: string, at: string, bot = false): ContributionEvent {
  return { kind, key, at, actor: { id: bot ? "2" : "1", login: bot ? "update[bot]" : "player", bot } };
}

test("UTC seasons deduplicate events and reward work across consecutive merge weeks", () => {
  const merged = event("merge", "a", "2026-12-01T10:00:00Z");
  const totals = scoreSeason("2026-12", new Date("2026-12-09T00:00:00Z"), [
    merged, merged, event("merge", "b", "2026-12-08T10:00:00Z"),
    event("review", "c", "2026-12-08T10:00:00Z"), event("issue-close", "d", "2026-12-07T01:01:01Z"),
    event("pr-close", "e", "2026-12-07T00:00:00Z"), event("merge", "outside", "2026-11-30T23:59:59Z"),
    event("merge", "robot", "2026-12-07T00:00:00Z", true),
  ]);
  expect(totals).toMatchObject([
    { githubId: "1", xp: 156, streak: 2, merges: 2, reviews: 1, botLogin: null },
    { githubId: "2", xp: 50, streak: 1, merges: 1, botLogin: "update[bot]" },
  ]);
});

test("comments taper past 200, commits cap at 500, and stale streaks do not multiply XP", () => {
  const at = "2026-12-01T00:00:00Z";
  const totals = scoreSeason("2026-12", new Date("2026-12-30T00:00:00Z"), [
    event("merge", "a", at),
    ...Array.from({ length: 202 }, (_, i) => event("comment", String(i), at)),
    ...Array.from({ length: 502 }, (_, i) => event("commit", String(i), at)),
  ]);
  expect(totals[0]).toMatchObject({ githubId: "1", xp: 952, streak: 0, bestStreak: 1 });
});
