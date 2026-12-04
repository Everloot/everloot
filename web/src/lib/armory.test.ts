import { expect, test } from "vitest";
import {
  HUB_PREVIEW_METRICS, isArmoryMetric, metricOfKey, PLAY_HISTORY_METRICS,
  armoryBoardHref, armoryBoardQuery, armoryCharacterPath, armoryGuildPath, armoryHidePath, armoryOn, characterSlugOf, classTokenOfId, classTokenOfName,
  boardRanks, boardRankText, metricValue, namesFromSlug, raceOfId, rankText, readLine, slotLabel, slugFromSegment, validArmorySlug,
} from "./armory";

test("the switch is on only for EVERLOOT_ARMORY=1", () => {
  expect(armoryOn({ EVERLOOT_ARMORY: "1" })).toBe(true);
  for (const v of [undefined, "", "0", "true"]) expect(armoryOn({ EVERLOOT_ARMORY: v })).toBe(false);
});

test("a character slug is name-surname in lower case, letters of any script", () => {
  expect(characterSlugOf(" Velkara ", "Duskmantle")).toBe("velkara-duskmantle");
  expect(characterSlugOf("Vélkara", "Dúskmantle")).toBe("vélkara-dúskmantle");
  // A decomposed é (e + combining accent) is composed first, as the API spells it.
  expect(characterSlugOf("Ve\u0301lkara", "Dusk")).toBe("vélkara-dusk");
  expect(characterSlugOf("Ølvir", "Stål")).toBe("ølvir-stål");
  expect(characterSlugOf("E\u0301lodie", "Bru\u0301n")).toBe("élodie-brún");
  for (const [n, s] of [["V", "Duskmantle"], ["Velkara", ""], ["Vel1", "Dusk"], ["Vel kara", "Dusk"], ["Velkara", "Dusk-mantle"], ["Velkara", "Dusk'mantle"]]) {
    expect(characterSlugOf(n!, s!)).toBeNull();
  }
  // The browser lets a combining mark through; one with no composed letter (q + acute) is refused here, never stored.
  expect(characterSlugOf("Saq\u0301ra", "Dusk")).toBeNull();
  expect(characterSlugOf("\u0301\u0301", "Dusk")).toBeNull();
});

test("a member stored without names reads them off its slug", () => {
  expect(namesFromSlug("velkara-duskmantle")).toEqual({ name: "Velkara", surname: "Duskmantle" });
  expect(namesFromSlug("ølvir-stål")).toEqual({ name: "Ølvir", surname: "Stål" });
  expect(namesFromSlug("wardens")).toEqual({ name: "Wardens", surname: "" });
  expect(namesFromSlug("a-b-c")).toEqual({ name: "A", surname: "B C" });
});

test("a slug is one or more lower-case words of letters and digits joined by hyphens, 64 characters at most", () => {
  for (const s of ["velkara-duskmantle", "wardens", "vélkara-dúskmantle", "guild-of-7", "ølvir", "é".repeat(64)]) expect(validArmorySlug(s)).toBe(true);
  for (const s of ["Velkara-Dusk", "Vélkara", "a--b", "-a-b", "a-b-", "a-b/../c", "a b", "a_b", "", "é".repeat(65), "x".repeat(40) + "-" + "y".repeat(30)]) {
    expect(validArmorySlug(s)).toBe(false);
  }
  expect(slugFromSegment("v%C3%A9lkara-duskmantle")).toBe("vélkara-duskmantle");
  expect(slugFromSegment("vélkara-duskmantle")).toBe("vélkara-duskmantle");
  expect(slugFromSegment("%E0%A4%A")).toBeNull();
});

test("board filters accept the four rulesets and two regions, and refuse anything else", () => {
  expect(armoryBoardQuery({})).toEqual({ region: null, ruleset: null, class: null, faction: null });
  expect(armoryBoardQuery({ region: "eu", ruleset: "15" })).toEqual({ region: "eu", ruleset: 15, class: null, faction: null });
  for (const bad of [{ region: "kr" }, { ruleset: "4" }, { ruleset: "pvp" }]) expect(armoryBoardQuery(bad)).toBeNull();
  expect(armoryBoardHref("item-level", { region: null, ruleset: null })).toBe("/armory/rankings/item-level");
  expect(armoryBoardHref("honorable-kills", { region: "us", ruleset: 1 })).toBe("/armory/rankings/honorable-kills?ruleset=1&region=us");
});

test("an unknown class or race id reads Unknown, never a guess", () => {
  expect(classTokenOfId(3)).toBe("HUNTER");
  expect(classTokenOfId(6)).toBeNull();
  expect(classTokenOfId(null)).toBeNull();
  expect(raceOfId(8)).toBe("Troll");
  expect(raceOfId(10)).toBe("Unknown");
  expect(raceOfId(95)).toBe("High Order Skyborne");
  expect(raceOfId(96)).toBe("Windshaper Skyborne");
  expect(classTokenOfName("Hunter")).toBe("HUNTER");
  expect(slotLabel("MAIN_HAND")).toBe("Main hand");
  expect(slotLabel("WEIRD")).toBe("Unknown");
});

test("the read line and the figures", () => {
  // QA round 12: one read-time format on /rankings and the armory boards, the board tooltips' "Nov 9, 2026, 10:00".
  expect(readLine("2026-11-09T10:00:00Z")).toBe("Read Nov 9, 2026, 10:00 UTC");
  expect(readLine("2026-11-23T00:05:00Z")).toBe("Read Nov 23, 2026, 00:05 UTC");
  expect(readLine(null)).toBe("Read time unrecorded");
  expect(metricValue("item-level", 57.413)).toBe("57.41");
  expect(metricValue("honorable-kills", 12345)).toBe("12,345");
  expect(armoryHidePath({ region: "eu", name: "Velkara", surname: "Duskmantle" })).toBe("/armory/hide?region=eu&name=Velkara&surname=Duskmantle");
  expect(armoryCharacterPath("eu", "vélkara-duskmantle")).toBe("/armory/eu/v%C3%A9lkara-duskmantle");
  expect(armoryGuildPath("us", "wardens")).toBe("/armory/us/guilds/wardens");
});

test("six play history boards rank whole counts, after the three gear and PvP boards on the hub", () => {
  expect(PLAY_HISTORY_METRICS).toEqual(["quests-completed", "creatures-killed", "fish-caught", "flight-paths", "dungeons-entered", "deaths"]);
  expect(HUB_PREVIEW_METRICS).toEqual(["item-level", "gear-score", "honorable-kills"]);
  expect(isArmoryMetric("fish-caught")).toBe(true);
  expect(metricOfKey("total_deaths")).toBe("deaths");
  expect(metricOfKey("quests_completed")).toBe("quests-completed");
  expect(metricValue("quests-completed", 1234)).toBe("1,234");
  expect(metricValue("deaths", 56.4)).toBe("56");
});

test("a rank says how many share it and, on a large board near the top, the share at or above it", () => {
  // Ten characters on one value: each is #6 and tied with nine others; 15 of 20,943 stand at or above it.
  expect(rankText({ rank: 6, of: 20943, tied: 9 })).toBe("#6 (tied with 9) of 20,943 · top 0.1%");
  expect(rankText({ rank: 1, of: 20943, tied: 29 })).toBe("#1 (tied with 29) of 20,943 · top 0.2%");
  expect(rankText({ rank: 1, of: 20943, tied: 1 })).toBe("#1 (tied with 1) of 20,943 · top 0.1%");
  expect(rankText({ rank: 300, of: 20943, tied: 0 })).toBe("#300 of 20,943 · top 2%");
  // Past the top quarter, or on a small board, the share says nothing useful and is left out.
  expect(rankText({ rank: 9000, of: 20943, tied: 0 })).toBe("#9,000 of 20,943");
  expect(rankText({ rank: 2, of: 40, tied: 0 })).toBe("#2 of 40");
  expect(rankText({ rank: 2, of: 40, tied: 3 })).toBe("#2 (tied with 3) of 40");
});

test("a board's rows share a rank on equal values and say they are tied, without claiming how many", () => {
  const rows = [{ v: 70 }, { v: 61 }, { v: 61 }, { v: 61 }, { v: 50 }];
  const ranks = boardRanks(rows, (r) => r.v);
  expect(ranks.map((r) => r.rank)).toEqual([1, 2, 2, 2, 5]);
  expect(ranks.map((r) => r.tied)).toEqual([false, true, true, true, false]);
  // A board's own rank (the SQL's running count) seeds each run of equal values.
  expect(boardRanks([{ v: 9, n: 4 }, { v: 9, n: 5 }], (r) => r.v, (r) => r.n).map((r) => r.rank)).toEqual([4, 4]);
  expect(boardRankText({ rank: 2, tied: true })).toBe("#2 (tied)");
  expect(boardRankText({ rank: 1, tied: false })).toBe("#1");
});

test("a rank read before the database counts ties reads as it always has", () => {
  expect(rankText({ rank: 1, of: 20943 })).toBe("#1 of 20,943");
  expect(rankText({ rank: 1, of: 20943, tied: null })).toBe("#1 of 20,943");
});
