import { expect, test } from "vitest";
import { summarizeCombatLog } from "../src/main/combat-log-summary";

const player = "Player-9999-00000001";
const other = "Player-9999-00000002";
const header = "COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,1.60.1,PROJECT_ID,18";
const line = (time: string, event: string) => `12/8/2026 ${time}-7  ${event}`;
const start = (id: number) => `ENCOUNTER_START,${id},"Synthetic Boss, Junior",1,5,123`;
const end = (id: number, result: string) => `ENCOUNTER_END,${id},"Synthetic Boss, Junior",1,5,${result}`;
const action = (source: string, dest = "Creature-0-0-0-0-999-0000000001", event = "SPELL_DAMAGE") =>
  `${event},${source},"Synthetic, ""Source""",0x511,0x0,${dest},"Synthetic Target",0x10a48,0x0,1,"Synthetic Spell",0x1,999`;
const hit = (spellId: number, amount: number, overkill = -1, event = spellId ? "SPELL_DAMAGE" : "SWING_DAMAGE") => {
  const target = "Creature-0-0-0-0-999-0000000001";
  const common = `${event},${player},"Synthetic, ""Source""",0x511,0x0,${target},"Synthetic Target",0x10a48,0x0`;
  const spell = spellId ? `,${spellId},"Spell, with comma",0x1` : "";
  const advanced = [target, "0000000000000000", ...Array(17).fill(0)].join(",");
  return `${common}${spell},${advanced},${amount},9999,${overkill},1,0,0,0,nil,nil,nil${spellId ? ",ST" : ""}`;
};

test("keeps the selected player's damage separate from other players' actions and encounter boundaries", () => {
  function* lines(): Iterable<string> {
    yield `\uFEFF${line("10:10:00.000", header)}\r`;
    yield line("10:10:01.000", action(player));
    yield line("10:10:02.000", start(241));
    yield line("10:10:03.000", action(other, player));
    yield line("10:10:04.000", action(`${player}F`));
    yield line("10:10:05.000", action(player));
    yield line("10:10:05.100", action(player, player, "SPELL_PERIODIC_HEAL"));
    yield line("10:10:05.200", action(player, player, "UNSUPPORTED_EVENT"));
    yield line("10:10:05.300", `SPELL_DAMAGE,${player},"Truncated`);
    yield line("10:10:07.250", end(241, "1"));
    yield line("10:10:08.000", action(player));
  }

  expect(summarizeCombatLog(lines(), player)).toMatchObject([{
    encounterId: 241,
    mapId: 123,
    difficultyId: 1,
    groupSizeAtStart: 5,
    groupSizeAtEnd: 5,
    result: "success",
    startedAt: "2026-12-08T17:10:02.000Z",
    endedAt: "2026-12-08T17:10:07.250Z",
    elapsedMs: 5250,
    eventCount: 2,
    directDamage: null,
    damageBySpell: [],
    provenance: { formatVersion: 22, projectId: 18, clientVersion: "1.60.1", headerLine: 1, startLine: 3, endLine: 10 },
  }]);
});

test("sums the first damage amount less overkill by spell and counts swings once", () => {
  expect(summarizeCombatLog([
    line("10:10:00.000", header), line("10:10:02.000", start(241)),
    line("10:10:03.000", hit(133, 120)), line("10:10:03.500", hit(0, 30)),
    line("10:10:03.500", hit(0, 30, -1, "SWING_DAMAGE_LANDED")),
    line("10:10:04.000", hit(133, 100, 25, "SPELL_PERIODIC_DAMAGE")),
    line("10:10:04.500", hit(17, 0)), line("10:10:05.000", end(241, "1")),
  ], player)).toMatchObject([{
    eventCount: 4, directDamage: 225,
    damageBySpell: [{ spellId: 133, damage: 195, hits: 2 }, { spellId: 0, damage: 30, hits: 1 }, { spellId: 17, damage: 0, hits: 1 }],
  }]);
});

test("keeps damage unknown if a recognized hit from the selected player cannot be decoded", () => {
  expect(summarizeCombatLog([
    line("10:10:00.000", header), line("10:10:02.000", start(241)),
    line("10:10:03.000", hit(133, 100)), line("10:10:04.000", hit(133, 100, 101)),
    line("10:10:05.000", end(241, "1")),
  ], player)).toMatchObject([{ directDamage: null, damageBySpell: [] }]);
});

test("attributes only explicit own pet damage and keeps it separate from player damage", () => {
  const pet = "Pet-0-0-0-0-333-00000001", summon = "Creature-0-0-0-0-21-0000000002";
  const target = "Creature-0-0-0-0-999-0000000001";
  const ownedHit = (source: string, flags: string, info: string, owner: string, amount: number) => hit(133, amount)
    .replace(`${player},"Synthetic, ""Source""",0x511`, `${source},"Pet",${flags}`)
    .replace(`${target},0000000000000000`, `${info},${owner}`);
  const summonEvent = `SPELL_SUMMON,${player},"Player",0x511,0x0,${summon},"Summon",0x2111,0x0,902,"Summon",1`;
  expect(summarizeCombatLog([
    line("10:10:00.000", header), line("10:10:02.000", start(241)),
    line("10:10:03.000", hit(133, 120)),
    line("10:10:03.100", ownedHit(pet, "0x1111", pet, player, 50)),
    line("10:10:03.200", ownedHit(pet, "0x1111", target, player, 1000)),
    line("10:10:03.300", ownedHit(pet, "0x1112", pet, other, 2000)),
    line("10:10:03.400", summonEvent),
    line("10:10:03.500", ownedHit(summon, "0x2111", target, "0000000000000000", 25)),
    line("10:10:03.600", ownedHit(summon, "0x2111", summon, other, 3000)),
    line("10:10:05.000", end(241, "1")),
  ], player)).toMatchObject([{ directDamage: 120, petDamage: 75, eventCount: 1 }]);
});

test("preserves a wipe and the time across a date or offset change", () => {
  expect(summarizeCombatLog([
    `12/31/2026 23:59:58.000+10\t${header}`,
    `12/31/2026 23:59:59.500+10\t${start(241)}`,
    `1/1/2027 00:00:00.00010\t${action(player)}`,
    `1/1/2027 1:00:00.75011\t${end(241, "0")}`,
  ], player)).toMatchObject([{ encounterId: 241, result: "failure", elapsedMs: 1250, eventCount: 1 }]);
});

test.each(["12/8 10:10:06.000-7", "2/30/2026 10:10:06.000-7", "12/8/2026 10:10:01.000-7"])(
  "preserves unknown elapsed time and result from %s without guessing",
  (finish) => {
    expect(summarizeCombatLog([
      line("10:10:00.000", header), line("10:10:02.000", start(241)), line("10:10:03.000", action(player)),
      `${finish}  ${end(241, "3")}`,
    ], player)).toMatchObject([{ result: "unknown", startedAt: null, endedAt: null, elapsedMs: null, eventCount: 1 }]);
  },
);

test("a new start, zone, mismatched end or header cannot carry participation into another encounter", () => {
  expect(summarizeCombatLog([
    line("10:10:00.000", header),
    line("10:10:01.000", end(240, "1")),
    line("10:10:02.000", start(241)), line("10:10:03.000", action(player)),
    line("10:10:04.000", start(241)), line("10:10:05.000", end(241, "1")),
    line("10:10:06.000", start(242)), line("10:10:07.000", action(player)),
    line("10:10:08.000", end(243, "1")), line("10:10:09.000", end(242, "1")),
    line("10:10:10.000", start(244)), line("10:10:11.000", action(player)),
    line("10:10:12.000", "ZONE_CHANGE,123,\"Synthetic Zone\",0"), line("10:10:13.000", end(244, "1")),
    line("10:10:14.000", start(245)), line("10:10:15.000", action(player)),
    line("10:10:16.000", header), line("10:10:17.000", end(245, "1")),
    line("10:10:18.000", start(246)), line("10:10:19.000", action(player)),
  ], player)).toEqual([]);
});

test.each(["ENCOUNTER_START", "ENCOUNTER_END", "COMBAT_LOG_VERSION"])(
  "a truncated %s still prevents a match across its boundary",
  (boundary) => {
    expect(summarizeCombatLog([
      line("10:10:00.000", header), line("10:10:02.000", start(241)), line("10:10:03.000", action(player)),
      line("10:10:04.000", boundary), line("10:10:05.000", end(241, "1")),
    ], player)).toEqual([]);
  },
);

test.each(["", header.replace("VERSION,22", "VERSION,23"), header.replace("PROJECT_ID,18", "PROJECT_ID,1"),
  header.replace("ENABLED,1", "ENABLED,0"), header.replace("1.60.1", "1.60.2")])(
  "requires the recognized Forever advanced-log header (%s)",
  (unrecognizedHeader) => {
    expect(summarizeCombatLog([
      line("10:10:00.000", unrecognizedHeader), line("10:10:02.000", start(241)),
      line("10:10:03.000", action(player)), line("10:10:04.000", end(241, "1")),
    ], player)).toEqual([]);
  },
);

test("requires a selected player GUID", () => {
  expect(summarizeCombatLog([
    line("10:10:00.000", header), line("10:10:02.000", start(241)),
    line("10:10:03.000", action("Pet-0-0-0-0-999-0000000001")), line("10:10:04.000", end(241, "1")),
  ], "Pet-0-0-0-0-999-0000000001")).toEqual([]);
});
