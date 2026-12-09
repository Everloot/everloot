import { expect, test } from "vitest";
import { normalizeDetails } from "../src/armory/details.js";
import { questRankingEvidence, type PublicQuestChecklist } from "../src/ranking-quest-evidence.js";

const at = "2026-12-07T16:00:00.000Z";
const checklist: PublicQuestChecklist = { id: "synthetic-forever-quest-checklist", version: "2026-12-07.1", questIds: [10, 20, 20, 30] };

test("compares distinct completed quest IDs against the applicable checklist version", () => {
  const details = normalizeDetails({ quests: { quests: [{ id: 10 }, { id: 10 }, { id: 30 }, { id: 99 }] } }, at);
  expect(questRankingEvidence(checklist, details.quests)).toEqual({
    eligibility: "eligible", value: 2, checklistId: checklist.id, checklistVersion: checklist.version,
    completed: 2, total: 3, observedAt: at,
  });
});

test.each([{ quests: [] }, { quests: [{ id: 99 }, { id: 99 }] }])("ranks a measured zero from a complete response (%j)", (response) => {
  const details = normalizeDetails({ quests: response }, at);
  expect(questRankingEvidence(checklist, details.quests)).toMatchObject({
    eligibility: "eligible", value: 0, completed: 0, total: 3, observedAt: at,
  });
});

test("a missing Blizzard section has neither a rank nor a completion count", () => {
  const details = normalizeDetails({}, at);
  expect(questRankingEvidence(checklist, details.quests)).toMatchObject({
    eligibility: "missing_quest_history", value: null, completed: null, total: 3, observedAt: null,
  });
});

test("unreadable Blizzard quest rows withhold the rank and retain any observed matches", () => {
  const details = normalizeDetails({ quests: { quests: [{ id: 10 }, { id: "20" }, {}] } }, at);
  expect(questRankingEvidence(checklist, details.quests)).toMatchObject({
    eligibility: "quest_history_partial", value: null, completed: 1, total: 3, observedAt: at,
  });
  const unreadable = normalizeDetails({ quests: { quests: [{ id: "10" }] } }, at);
  expect(questRankingEvidence(checklist, unreadable.quests)).toMatchObject({
    eligibility: "quest_history_partial", value: null, completed: 0, total: 3, observedAt: at,
  });
});

test("the 3,000-ID boundary withholds the rank while retaining the observed match count", () => {
  const completed = Array.from({ length: 3_000 }, (_, i) => i + 1);
  const comparison = (ids: readonly number[]) => questRankingEvidence(checklist, { asOf: at, completed: ids });
  expect(comparison(completed.slice(1))).toMatchObject({ eligibility: "eligible", value: 3 });
  expect(comparison(completed)).toMatchObject({
    eligibility: "quest_history_capped", value: null, completed: 3, total: 3, observedAt: at,
  });
});

test("supplied duplicate IDs count only once, even if they were already normalized elsewhere", () => {
  expect(questRankingEvidence(checklist, { asOf: at, completed: [10, 10, 99] })).toMatchObject({
    eligibility: "eligible", value: 1, completed: 1, total: 3,
  });
});

test("an empty, invalid, or unversioned checklist can never rank a character", () => {
  for (const patch of [{ questIds: [] }, { questIds: [10, -1] }, { version: " " }, { id: "" }]) {
    expect(questRankingEvidence({ ...checklist, ...patch }, { asOf: at, completed: [10] })).toMatchObject({
      eligibility: "invalid_checklist", value: null, completed: null, total: null,
    });
  }
});
