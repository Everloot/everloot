import { expect, test, vi } from "vitest";
import { answerSources, formatAnswerSources } from "../src/answer-sources.js";

test.each([
  ["Am I ready for Onyxia?", "#attunement"],
  ["/ask Am I ready for Onyxia?", "#attunement"],
  ["Can I enter Onyxia as Horde?", "#attunement-horde"],
])("the public evidence tool answers %s with the raid entry checklist", async (question, anchor) => {
  const db = { all: vi.fn(async () => []), get: vi.fn(async () => undefined) };
  const dataAsOf = "2026-12-09T05:51:06.114Z";
  const result = await answerSources(db, { question, limit: 3 }, null, dataAsOf);
  expect(result.dataAsOf).toBe(dataAsOf);
  expect(result.evidence).toHaveLength(1);
  expect(result.evidence[0]).toMatchObject({
    kind: "curated",
    claim: expect.stringContaining("Drakefire Amulet in your bags"),
    url: `https://everloot.app/database/instances/249-onyxia-s-lair${anchor}`,
    source: { url: expect.stringContaining("news.blizzard.com") },
  });
  const oldDesktopText = formatAnswerSources(result, false);
  expect(oldDesktopText).toMatch(/^- \[curated\].*level 60/m);
  expect(oldDesktopText).toContain("current character check");
  expect(oldDesktopText).not.toContain("Archive lore");
  expect(db.all).not.toHaveBeenCalled();
  expect(db.get).not.toHaveBeenCalled();
});

test.each(["What does Onyxia drop?", "Onyxia attunement in Classic Era"])("%s uses the regular evidence path", async (question) => {
  const db = { all: vi.fn(async () => []), get: vi.fn(async () => undefined) };
  const result = await answerSources(db, { question, limit: 3 }, null, null);
  expect(result.evidence).toEqual([]);
  expect(db.all).toHaveBeenCalled();
});
