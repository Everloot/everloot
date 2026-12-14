import { expect, test } from "vitest";
import { cooldownReport } from "../src/main/cooldown-report";
import { factsFrom } from "../src/main/save-facts";

const savedAt = 1_797_000_000;
const source = (readyAt: number) => `EverlootDB = {
  ["version"] = "0.3.40",
  ["installId"] = "fixture-install",
  ["records"] = {},
  ["roster"] = { ["private-key"] = { ["name"] = "Luma", ["surname"] = "Oak", ["realm"] = "Forever US PvP", ["copper"] = 123 } },
  ["professionCooldowns"] = {
    ["private-key"] = {
      [18560] = { ["name"] = "Mooncloth", ["readyAt"] = ${readyAt}, ["reportedAt"] = 1796999900 },
      ["saltShaker"] = { ["readyAt"] = 1797000040, ["unknown"] = true },
    },
    ["missing-roster"] = { [1] = { ["name"] = "Hidden" } },
  },
}`;

test("exports only named local cooldown data, preferring the newest save of the same character", () => {
  const older = factsFrom(source(savedAt + 20)).cooldowns;
  const newer = factsFrom(source(savedAt + 40)).cooldowns;
  const report = cooldownReport([{ savedAt: savedAt - 3, characters: older }, { savedAt, characters: newer }], savedAt + 10);
  expect(report).toEqual({
    schema: "everloot.cooldowns/1",
    exportedAt: savedAt + 10,
    characters: [{
      name: "Luma Oak", realm: "Forever US PvP", savedAt,
      timers: [
        { id: "18560", name: "Mooncloth", readyAt: savedAt + 40, reportedAt: savedAt - 100 },
        { id: "saltShaker", name: "Salt Shaker", readyAt: null, reportedAt: null },
      ],
    }],
  });
  expect(JSON.stringify(report)).not.toMatch(/private-key|install|copper|missing-roster/);
});

test("honors the roster toggle and keeps old reports without inventing a timer-read date", () => {
  const disabled = source(savedAt).replace('["records"] = {},', '["records"] = {}, ["toggles"] = { ["roster"] = false },');
  expect(factsFrom(disabled).cooldowns).toEqual([]);
  const earlier = source(savedAt).replace(', ["reportedAt"] = 1796999900', "");
  expect(factsFrom(earlier).cooldowns[0]?.timers[0]?.reportedAt).toBeNull();
});

test("a newer save that cleared the timers supersedes an older exportable snapshot", () => {
  const older = factsFrom(source(savedAt + 20)).cooldowns;
  const newer = factsFrom(`EverlootDB = {
    ["records"] = {},
    ["roster"] = { ["key"] = { ["name"] = "Luma Oak", ["realm"] = "Forever US PvP" } },
    ["professionCooldowns"] = {},
  }`).cooldowns;
  expect(cooldownReport([{ savedAt: savedAt - 1, characters: older }, { savedAt, characters: newer }], savedAt + 10).characters).toEqual([]);
});
