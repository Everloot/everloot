import { mkdir, mkdtemp, rmdir, truncate, unlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { importCombatLog, latestCombatLog, readCombatLog } from "../src/main/combat-log-import";
import { attachDungeonRuns } from "../src/main/dungeon-recordings";
import { factsFrom } from "../src/main/save-facts";
import { combatReport } from "../src/renderer/reports";

const player = "Player-9999-00000001";
const healer = "Player-9999-00000002";
const support = "Player-9999-00000003";
const outsider = "Player-9999-00000004";
const npc = "Creature-0-1-2-3-45-0000000001";
const logHeader = "COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,1.60.1,PROJECT_ID,18";
const line = (sec: number, fields: string) => `12/8/2026 02:00:${String(sec).padStart(2, "0")}.000-7  ${fields}`;
const action = `SPELL_HEAL,${player},"Fixture Player",0x511,0x0,${player},"Fixture Player",0x511,0x0,17,"Fixture Heal",0x2,100`;
const pull = [line(2, 'ENCOUNTER_START,241,"Fixture Boss",1,5,36'), line(3, action), line(7, 'ENCOUNTER_END,241,"Fixture Boss",1,4,1')];
let folder: string | undefined;
let fixturePath: string | undefined;

afterEach(async () => {
  if (fixturePath) await unlink(fixturePath);
  if (folder) await rmdir(folder);
  folder = fixturePath = undefined;
});

async function fixture(lines: string[], name = "WoWCombatLog-fixture.txt") {
  folder = await mkdtemp(join(tmpdir(), "everloot-combat-test-"));
  fixturePath = join(folder, name);
  await writeFile(fixturePath, lines.join("\r\n"));
  return fixturePath;
}

test("imports a selected file across chunk boundaries and renders only encounter summaries", async () => {
  const file = await fixture([`\uFEFF${line(0, logHeader)}`, 'x'.repeat(65530), ...pull]);
  const report = await importCombatLog(file, player.toLowerCase());
  expect(report).toMatchObject({ status: "ready", encounters: [{
    encounterId: 241, mapId: 36, difficultyId: 1, groupSizeAtStart: 5, groupSizeAtEnd: 4,
    result: "success", elapsedMs: 5000, directDamage: null, eventCount: 1,
    provenance: { formatVersion: 22, projectId: 18, clientVersion: "1.60.1", headerLine: 1, startLine: 3, endLine: 5 },
  }] });
  const html = combatReport(report);
  expect(html).toContain("Encounter 241");
  expect(html).toContain("Damage unknown");
  const named = report.status === "ready" ? {
    ...report, encounters: report.encounters.map((encounter) => ({ ...encounter, participants: [
      { ...encounter.participants[0], name: "Owner selected name", selected: true },
      { ...encounter.participants[0], name: "Party member name", selected: false },
    ] })),
  } : report;
  expect(combatReport(named)).toContain("Party member name");
  const anonymous = combatReport(named, false, "", true);
  expect(anonymous).toContain("Your character");
  expect(anonymous).toContain("Player 2");
  expect(anonymous).toContain("Encounter 241");
  expect(anonymous).not.toMatch(/Party member name|Owner selected name/);
  const rendered = JSON.stringify(report) + html;
  for (const privateValue of [player, "Fixture Boss", file]) {
    expect(rendered).not.toContain(privateValue);
  }
});

test("finds the unique recording character from the advanced game log without a GUID from the player", async () => {
  const file = await fixture([line(0, logHeader), ...pull]);
  const { report } = await readCombatLog(file);
  expect(report).toMatchObject({ status: "ready", totalEncounters: 1, encounters: [{ participants: [{ selected: true }] }] });
  expect(JSON.stringify(report)).not.toContain(player);
  await writeFile(file, [line(0, logHeader), ...pull, line(8, action.replaceAll(player, healer))].join("\n"));
  expect((await readCombatLog(file)).report).toEqual({ status: "choose-character" });
  expect((await readCombatLog(file, player)).report.status).toBe("ready");
});

test("opens the newest game-written log from the configured folder and ignores unrelated files", async () => {
  folder = await mkdtemp(join(tmpdir(), "everloot-latest-combat-"));
  const directory = join(folder, "Logs");
  await mkdir(directory);
  const older = join(directory, "WoWCombatLog-old.txt"), newer = join(directory, "WoWCombatLog-new.txt"), other = join(directory, "readme.txt");
  try {
    for (const name of [older, newer, other]) await writeFile(name, "");
    const epoch = new Date("2026-12-08T09:00:00Z");
    await utimes(older, epoch, epoch);
    await utimes(newer, new Date(epoch.getTime() + 5_000), new Date(epoch.getTime() + 5_000));
    expect(await latestCombatLog(folder)).toBe(newer);
  } finally {
    for (const name of [older, newer, other]) await unlink(name);
    await rmdir(directory);
  }
});

test("shows a wipe and a kill in one recorded dungeon run, and leaves unmatched fights separate", async () => {
  const file = await fixture([line(0, logHeader),
    pull[0], pull[1], line(5, 'ENCOUNTER_END,241,"Fixture Boss",1,5,0'),
    line(6, 'ENCOUNTER_START,241,"Fixture Boss",1,5,36'), line(7, action), line(9, 'ENCOUNTER_END,241,"Fixture Boss",1,5,1'),
    line(12, 'ENCOUNTER_START,777,"Other Boss",1,5,37'), line(13, action), line(15, 'ENCOUNTER_END,777,"Other Boss",1,5,1')]);
  const at = Date.parse("2026-12-08T09:00:00.000Z") / 1000;
  const facts = factsFrom(`EverlootDB = { version = "0.3.40", installId = "test-01234", records = {}, dungeonRecordings = {
    { guid = "${player}", name = "Test dungeon", mapId = 36, difficulty = 1, startedAt = ${at + 1}, endedAt = ${at + 10} },
    { guid = "${healer}", name = "Someone else's run", mapId = 37, difficulty = 1, startedAt = ${at + 10}, endedAt = ${at + 16} },
  } }`);
  const report = attachDungeonRuns(await importCombatLog(file, player), player, facts.dungeonRecordings);
  const html = combatReport(report);
  expect(html).toContain("Test dungeon · 2 boss pulls");
  expect(html).toContain("Encounter 241 · Wipe");
  expect(html).toContain("Encounter 241 · Kill");
  expect(html.indexOf("Encounter 241 · Wipe")).toBeLessThan(html.indexOf("Encounter 241 · Kill"));
  expect(html).toContain("Other boss encounters");
  expect(JSON.stringify(report)).not.toContain(player);
  expect(html).not.toContain("Someone else's run");
});

test("retains forty unique raid participants and a measured zero heal", async () => {
  const raid = Array.from({ length: 39 }, (_, i) => unit(`Player-9999-${(i + 100).toString(16)}`, `Raid member ${i + 1}`, "0x514"));
  const file = await fixture([
    line(0, logHeader), line(1, 'ENCOUNTER_START,241,"Raid boss",1,40,36'),
    line(2, heal(self, self, player, 120, 120)),
    ...raid.map(member => line(3, damage(member, boss, npc, 100))),
    line(4, 'ENCOUNTER_END,241,"Raid boss",1,40,1'),
  ]);
  const report = await importCombatLog(file, player);
  expect(report.status).toBe("ready");
  if (report.status !== "ready") return;
  const [fight] = report.encounters;
  expect(fight.participants).toHaveLength(40);
  expect(fight.participants.find(member => member.selected)?.healingDone).toBe(0);
  expect(fight.participants.filter(member => member.damageDone === 100)).toHaveLength(39);
});

const unit = (guid: string, name: string, flags: string) => `${guid},"${name}",${flags},0x0`;
const self = unit(player, "Fixture Player", "0x511");
const ally = unit(healer, "Same Name", "0x512");
const raider = unit(support, "Same Name", "0x514");
const guest = unit(outsider, "<Outsider>", "0x548");
const boss = unit(npc, "Fixture NPC", "0xa48");
const noUnit = unit("0000000000000000", "", "0x80000000");
const advanced = (guid: string) => `${guid},0000000000000000,${Array(17).fill(0).join(",")}`;
const damage = (from: string, to: string, target: string, amount: number, overkill = -1) =>
  `SPELL_DAMAGE,${from},${to},133,"Fireball",0x4,${advanced(target)},${amount},${amount},${overkill},4,0,0,0,nil,nil,nil,ST`;
const heal = (from: string, to: string, target: string, amount: number, overheal: number) =>
  `SPELL_HEAL,${from},${to},17,"Heal",0x2,${advanced(target)},${amount},${amount},${overheal},0,nil`;

test("counts the whole recorded PvE group, even when the selected player only takes damage", async () => {
  const file = await fixture([
    line(0, logHeader), pull[0],
    line(3, `COMBATANT_INFO,Player-9999-00000005,1`),
    line(3, heal(ally, self, player, 160, 60)),
    line(3, damage(boss, self, player, 130, 15)),
    line(4, damage(guest, boss, npc, 999)),
    line(4, damage(raider, boss, npc, 300, 25)),
    line(4, `SPELL_CAST_SUCCESS,${raider},${boss},1766,"Kick",0x1`),
    line(5, `SPELL_INTERRUPT,${raider},${boss},1766,"Kick",0x1,133,"Fireball",0x4`),
    line(5, `SPELL_DISPEL,${ally},${self},527,"Purify",0x2,589,"Pain",0x20,DEBUFF`),
    line(5, `SPELL_AURA_APPLIED,${ally},${self},17,"Heal",0x2,BUFF`),
    line(5, `UNIT_DIED,${noUnit},${self},0`), pull[2],
  ]);
  const report = await importCombatLog(file, player);
  expect(report).toMatchObject({ status: "ready", encounters: [{ participants: [
    { name: "Fixture Player", selected: true, damageTaken: 115, deaths: 1 },
    { name: "Same Name", selected: false, damageDone: 275, casts: 1, interrupts: 1,
      spells: expect.arrayContaining([{ spellId: 1766, name: "Kick", casts: 1, interrupts: 1, damage: 0, hits: 0, healing: 0, dispels: 0, buffs: 0, debuffs: 0 }]) },
    { name: "Same Name", selected: false, healingDone: 100, dispels: 1, buffs: 1 },
    { name: null, selected: false, damageDone: null, healingDone: null },
  ] }] });
  const html = combatReport(report);
  for (const text of ["Same Name", "Kick", "Interrupts", "Damage taken", "275", "100"]) expect(html).toContain(text);
  for (const privateValue of [player, healer, support, outsider, "<Outsider>", "Fixture NPC", file]) {
    expect(JSON.stringify(report) + html).not.toContain(privateValue);
  }
});

test("scopes undecodable damage to its player and does not count duplicate swing or cast start rows", async () => {
  const file = await fixture([line(0, logHeader), pull[0],
    line(3, damage(self, boss, npc, 40)), line(3, damage(ally, boss, npc, 30)),
    line(4, damage(ally, boss, npc, 40, 41)),
    line(4, `SWING_DAMAGE,${self},${boss},${advanced(player)},50,60,-1,1,0,0,0,nil,nil,nil`),
    line(4, `SWING_DAMAGE_LANDED,${self},${boss},${advanced(npc)},50,60,-1,1,0,0,0,nil,nil,nil`),
    line(4, `SPELL_CAST_START,${self},${boss},133,"Fireball",0x4`),
    line(4, `SPELL_CAST_SUCCESS,${self},${boss},133,"Fireball",0x4`), pull[2],
  ]);
  expect(await importCombatLog(file, player)).toMatchObject({ status: "ready", encounters: [{ directDamage: 90, participants: [
    { name: "Fixture Player", damageDone: 90, casts: 1 },
    { name: "Same Name", damageDone: null },
  ] }] });
});

test("reads both sides only inside explicit arena markers and rejects unclosed matches", async () => {
  const file = await fixture([line(0, logHeader),
    line(1, damage(guest, self, player, 999)),
    line(2, "ARENA_MATCH_START,1505,0,Skirmish,0"),
    line(3, damage(guest, self, player, 75)),
    line(4, damage(ally, guest, outsider, 120)),
    line(4, `PARTY_KILL,${ally},${guest},0`), line(4, `UNIT_DIED,${noUnit},${guest},0`),
    line(5, "ARENA_MATCH_END,0,3,0,0"),
    line(6, "ARENA_MATCH_START,1505,0,Skirmish,0"), line(7, damage(guest, self, player, 900)),
    line(8, 'ZONE_CHANGE,1,"Zone",0'), line(9, "ARENA_MATCH_END,0,3,0,0"),
  ]);
  const report = await importCombatLog(file, player);
  expect(report).toMatchObject({ status: "ready", encounters: [], totalArenas: 1, arenas: [{
    mapId: 1505, result: "win", elapsedMs: 3000, participants: [
      { name: "Fixture Player", side: "group", damageTaken: 75 },
      { name: "Same Name", side: "group", damageDone: 120, killingBlows: 1 },
      { name: "<Outsider>", side: "opponent", damageDone: 75, deaths: 1 },
    ],
  }] });
  const html = combatReport(report);
  expect(html).toContain("Arena");
  expect(html).toContain("&lt;Outsider&gt;");
  expect(html).not.toContain("<Outsider>");
});

test("reports only the selected player's longest interval between completed casts", async () => {
  const own = `SPELL_CAST_SUCCESS,${self},${boss},133,"Fireball",0x4`;
  const other = `SPELL_CAST_SUCCESS,${ally},${boss},17,"Heal",0x2`;
  const file = await fixture([line(0, logHeader), pull[0], line(3, own), line(4, other), line(5, own), line(6, own), pull[2]]);
  const report = await importCombatLog(file, player);
  expect(report).toMatchObject({ status: "ready", encounters: [{ ownCastGapMs: 2000 }] });
  expect(combatReport(report)).toContain("between your recorded successful casts");
  const outOfOrder = await fixture([line(0, logHeader), pull[0], line(5, own), line(4, own), line(6, own), pull[2]]);
  const unreliable = await importCombatLog(outOfOrder, player);
  expect(unreliable.status).toBe("ready");
  if (unreliable.status === "ready") expect(unreliable.encounters[0].ownCastGapMs).toBeUndefined();
});

test("reports direct hostile player damage between log boundaries and flushes the last observation at EOF", async () => {
  const file = await fixture([line(0, logHeader),
    line(1, damage(guest, self, player, 80)),
    line(2, damage(self, guest, outsider, 120, 20)),
    line(3, 'ZONE_CHANGE,1,"Private zone",0'),
    line(4, "ARENA_MATCH_START,1505,0,Skirmish,0"),
    line(5, damage(guest, self, player, 210)),
    line(6, "ARENA_MATCH_END,0,3,0,0"),
    line(7, damage(self, guest, outsider, 150)),
  ]);
  const report = await importCombatLog(file, player.toLowerCase());
  expect(report).toMatchObject({ status: "ready", totalEncounters: 0, totalArenas: 1, totalPvpObservations: 2,
    arenas: [{ result: "win", participants: [{ damageTaken: 210 }, { damageDone: 210 }] }],
    pvpObservations: [
      { kind: "pvp-observation", mapId: null, provenance: { headerLine: 1, startLine: 8, endLine: 8 },
        participants: [{ selected: true, damageDone: 150 }, { side: "opponent", damageTaken: 150 }] },
      { kind: "pvp-observation", mapId: null, elapsedMs: 1000, provenance: { headerLine: 1, startLine: 2, endLine: 3 },
        participants: [
          { selected: true, side: "group", damageDone: 100, damageTaken: 80 },
          { name: "<Outsider>", side: "opponent", damageDone: 80, damageTaken: 100 },
        ] },
    ],
  });
  const html = combatReport(report);
  expect(html).toContain("Observed PvP damage (2 of 2)");
  expect(html).toContain("PvP mode and match result are unknown");
  expect(html).toContain("&lt;Outsider&gt;");
  for (const privateValue of [player, outsider, "Private zone", file]) {
    expect(JSON.stringify(report) + html).not.toContain(privateValue);
  }
});

test("ignores unlinked or non-hostile damage and avoids guessing inside unreadable match markers", async () => {
  const friendlyGuest = unit(outsider, "Friendly outsider", "0x518");
  const wrongType = unit(outsider, "Wrong type", "0xa48");
  const mislabeledSelf = unit(player, "Selected in another player's log", "0x512");
  const file = await fixture([line(0, logHeader),
    line(1, damage(self, friendlyGuest, outsider, 100)),
    line(2, damage(ally, guest, outsider, 100)),
    line(3, damage(self, boss, npc, 100)),
    line(4, damage(self, wrongType, outsider, 100)),
    line(5, damage(mislabeledSelf, guest, outsider, 100)),
    line(6, `PARTY_KILL,${self},${guest},0`),
    line(7, damage(self, guest, outsider, 100).replace("SPELL_DAMAGE", "SWING_DAMAGE_LANDED")),
    line(9, "ARENA_MATCH_START,invalid"),
    line(10, damage(self, guest, outsider, 150)),
    line(10, 'ENCOUNTER_END,241,"Fixture Boss",1,4,1'),
    line(10, damage(self, guest, outsider, 150)),
    line(11, "ARENA_MATCH_END,0,3,0,0"),
    line(12, logHeader.replace("PROJECT_ID,18", "PROJECT_ID,1")),
    line(13, damage(guest, self, player, 150)),
  ]);
  expect(await importCombatLog(file, player)).toEqual({ status: "empty" });
});

test("retains marked boss and arena reports when only some PvP observations fit", async () => {
  const file = await fixture([line(0, logHeader), ...pull,
    line(8, "ARENA_MATCH_START,1505,0,Skirmish,0"),
    line(9, damage(guest, self, player, 210)),
    line(10, "ARENA_MATCH_END,0,3,0,0"),
    ...Array.from({ length: 201 }, (_, i) => [
      line(11, 'ZONE_CHANGE,1,"Fixture zone",0'), line(12, damage(guest, self, player, i + 1)),
    ]).flat(),
  ]);
  const report = await importCombatLog(file, player);
  expect(report).toMatchObject({ status: "ready", encounters: [{ encounterId: 241 }], arenas: [{ result: "win" }],
    totalPvpObservations: 201 });
  if (report.status !== "ready") return;
  expect(report.pvpObservations).toHaveLength(198);
  expect(report.pvpObservations[0].participants[0].damageTaken).toBe(201);
  expect(combatReport(report)).toContain("201 damage taken by you");
});

test("distinguishes an unsupported file from a supported file without this character's encounters", async () => {
  const file = await fixture([line(0, logHeader.replace("PROJECT_ID,18", "PROJECT_ID,1")), ...pull]);
  expect(await importCombatLog(file, player)).toEqual({ status: "unsupported" });
  await writeFile(file, [line(0, logHeader), ...pull].join("\n"));
  expect(await importCombatLog(file, "Player-9999-00000002")).toEqual({ status: "empty" });
});

test("tells the player how to retry when the game created a file without writing any events", async () => {
  const report = await importCombatLog(await fixture([]), player);
  expect(report).toEqual({ status: "unwritten" });
  expect(combatReport(report)).toContain("This combat log is empty");
});

test("recognizes a basic Forever capture and can still read a later advanced capture in the same file", async () => {
  const basic = line(0, logHeader.replace("ADVANCED_LOG_ENABLED,1", "ADVANCED_LOG_ENABLED,0"));
  const file = await fixture([basic]);
  const report = await importCombatLog(file, player);
  expect(report).toEqual({ status: "basic" });
  expect(combatReport(report)).toContain("Advanced Combat Logging was off");
  await writeFile(file, [basic, line(0, logHeader), ...pull].join("\n"));
  expect(await importCombatLog(file, player)).toMatchObject({ status: "ready", totalEncounters: 1 });
});

test("rejects invalid characters, a non-game filename, and excessive file or line input without exposing paths", async () => {
  const file = await fixture([line(0, logHeader), 'x'.repeat(65537)]);
  await expect(importCombatLog(file, "bad")).rejects.toThrow("character GUID");
  await expect(importCombatLog(file, player)).rejects.toThrow("line is too long");
  await expect(importCombatLog(join(folder!, "SavedVariables.lua"), player)).rejects.toThrow("WoWCombatLog");
  await truncate(file, 128 * 1024 * 1024 + 1);
  await expect(importCombatLog(file, player)).rejects.toThrow("128 MiB");
});
