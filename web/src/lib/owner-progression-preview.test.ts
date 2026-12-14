import { expect, test } from "vitest";
import { MAX_QUESTS } from "@kb/armory/details";
import { trackedDungeons } from "@kb/progression";
import { ownerProgressPreview } from "./owner-progression-preview";

const capturedAt = "2026-12-07T10:00:00.000Z";
const lockout = { instance: "Molten Core", difficulty: "Normal", killed: 4, total: 10, resetAt: "2026-12-08T15:00:00.000Z" };

test("keeps missing evidence distinct from observed zero and an observed empty lockout list", () => {
  expect(ownerProgressPreview(null, null, [101], null)).toMatchObject({ dungeons: null, quests: null, lockouts: null, performance: null });
  expect(ownerProgressPreview({ capturedAt, kills: [] }, { asOf: capturedAt, completed: [] }, [101], { capturedAt, rows: [] }))
    .toMatchObject({ dungeons: { completed: 0, score: 0 }, quests: { completed: 0, score: 0 }, lockouts: { active: 0 }, performance: null });
});

test("counts distinct lifetime dungeon checklists and tracked quest IDs without giving lockouts performance points", () => {
  const [dungeon] = trackedDungeons();
  const kills = dungeon!.bosses.map(({ id }) => ({ instanceMapId: dungeon!.id, encounterId: id, lastKillAt: capturedAt }));
  const view = ownerProgressPreview({ capturedAt, kills: [...kills, ...kills, { instanceMapId: 99999, encounterId: 991, lastKillAt: capturedAt }] },
    { asOf: capturedAt, completed: [101, 101, 102, 20] }, [101, 101, 102, 103], { capturedAt, rows: [lockout] });
  expect(view.dungeons).toMatchObject({ completed: 1, total: trackedDungeons().length, bossesDefeated: kills.length, capturedAt });
  expect(view.dungeons?.instances.find(({ id }) => id === dungeon!.id)?.bosses.every(({ recordedDefeat }) => recordedDefeat)).toBe(true);
  expect(view.quests).toMatchObject({ completed: 2, total: 3, score: 67, reportedCompleted: 3, partial: false });
  expect(view.lockouts).toEqual({ capturedAt, active: 1, encountersRemaining: 6, nextResetAt: lockout.resetAt });
  expect(view.performance).toBeNull();
});

test("a capped quest capture is evidence of completed steps, never a zero or an exact score", () => {
  const view = ownerProgressPreview(null, { asOf: capturedAt, completed: Array.from({ length: MAX_QUESTS }, (_, i) => i + 1) }, [101, 5000], null);
  expect(view.quests).toMatchObject({ completed: 1, total: 2, score: null, reportedCompleted: MAX_QUESTS, partial: true });
});

test("a partially read uncapped quest capture only counts observed steps", () => {
  const view = ownerProgressPreview(null, { asOf: capturedAt, completed: [101], partial: true }, [101, 102], null);
  expect(view.quests).toMatchObject({ completed: 1, total: 2, score: null, reportedCompleted: 1, partial: true });
});
