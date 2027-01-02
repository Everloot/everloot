import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { RELEASED_RAIDS, renderInstanceData } from "./build-instance-data";
import { LOCAL_ONLY_KINDS, prepareUpload } from "../src/lib/upload-batches";
import { DUNGEON_PROGRESS_CATALOG, trackedDungeons } from "../../kb/src/progression";

test("the shipped Collection table matches the dated agreement snapshot and game files", () => {
  const lua = readFileSync(new URL("../../addon/modules/instance_data.lua", import.meta.url), "utf8");
  expect(lua.replace(/\r\n/g, "\n")).toBe(renderInstanceData());
  expect(lua).not.toContain("id = 2720,");
  expect(lua).toContain("unconfirmed = true");
  // The addon checks the site's counts against the site's own list, not the longer one Collection shows.
  expect(lua).toContain(`progressCatalog = ${JSON.stringify(DUNGEON_PROGRESS_CATALOG)},`);
  const complete = [...lua.matchAll(/id = (\d+),[^\n]+tracked = true/g)].map((row) => Number(row[1]));
  expect(complete).toEqual(expect.arrayContaining(trackedDungeons().map((row) => row.id)));
});

// The three lists of the table: what players agreed on, the released raids and the ones behind the spoiler setting.
const lists = (lua: string) => {
  const [head, rest] = lua.split("\n  raids = {\n");
  const [raids, spoilers] = rest.split("\n  spoilerRaids = {\n");
  return { instances: head.split("\n  instances = {\n")[1], raids, spoilers };
};
const raidNames = (part: string) => [...part.matchAll(/^    \{ (?:id = \d+, )?name = "([^"]+)"/gm)].map((row) => row[1]);

test("only the raids added by hand are released, with Blizzard's size and boss number", () => {
  expect(RELEASED_RAIDS.map(({ name, players, bossCount }) => [name, players, bossCount])).toEqual([
    ["Onyxia's Lair", 40, 1], ["The Barrow Deeps", 10, 8], ["Hyjal Summit", 20, 13],
  ]);
  const { instances, raids, spoilers } = lists(renderInstanceData());
  expect(raidNames(raids)).toEqual(RELEASED_RAIDS.map((raid) => raid.name));
  // One boss name in the whole list: the two raids whose map one install reported get no names from it.
  expect([...raids.matchAll(/^      \{ id = (\d+), name = "([^"]+)"/gm)].map((row) => [row[1], row[2]])).toEqual([["1084", "Onyxia"]]);
  expect(raids).toContain('{ id = 3052, name = "The Barrow Deeps", players = 10, bossCount = 8, bosses = {\n    } }');
  expect(raids).toContain('{ id = 2981, name = "Hyjal Summit", players = 20, bossCount = 13, bosses = {\n    } }');
  expect(raidNames(spoilers)).toEqual(expect.arrayContaining(["Molten Core", "Blackwing Lair", "Naxxramas"]));
  for (const name of raidNames(spoilers)) expect(instances + raids).not.toContain(JSON.stringify(name));
  expect(instances).not.toContain('group = "Raids"');
});

test("players agreeing on a raid does not release it", () => {
  const { instances, raids, spoilers } = lists(renderInstanceData({ asOf: "2026-12-29T00:00:00.000Z",
    entrances: [{ instanceMapId: 409, instanceType: "raid" }], bosses: [{ instanceMapId: 409, encounterId: 663 }] }));
  expect(instances + raids).not.toContain("Molten Core");
  expect(spoilers).toContain('{ id = 409, name = "Molten Core"');
});

test("a newer Collection snapshot leaves the site's dungeon totals alone", () => {
  // The owner decides when the site's list grows: every character's share there changes with it.
  expect(trackedDungeons().map((row) => row.id)).toEqual([33, 43, 47, 189, 389]);
});

test("an instance without a name in the game files is left out, and the file says so", () => {
  const lua = renderInstanceData({ asOf: "2026-12-29T00:00:00.000Z", entrances: [],
    bosses: [{ instanceMapId: 3002, encounterId: 3369 }, { instanceMapId: 33, encounterId: 2748 }] });
  expect(lua).not.toContain("id = 3002,");
  expect(lua).toContain("-- Left out: map 3002 has agreed bosses and no name in the game files.");
  // One of Shadowfang Keep's bosses: listed, and not complete.
  expect(lua).toContain('{ id = 33, name = "Shadowfang Keep", group = "Dungeons", unconfirmed = false, bosses = {');
});

test("a dungeon is complete on its normal bosses, without the raid copies in the game files", () => {
  const five = [2768, 2769, 2770, 2771, 2772].map((encounterId) => ({ instanceMapId: 90, encounterId }));
  const render = (bosses: typeof five) => renderInstanceData({ asOf: "2026-12-29T00:00:00.000Z", entrances: [], bosses });
  const complete = 'name = "Gnomeregan", group = "Dungeons", unconfirmed = false, tracked = true,';
  expect(render(five)).toContain(complete);
  expect(render(five.slice(1))).not.toContain(complete);
  // A listed raid copy (2925) could never be killed on a normal run, so the list does not count as complete.
  expect(render([...five, { instanceMapId: 90, encounterId: 2925 }])).not.toContain(complete);
});

test("boss kill history stays out of public uploads", () => {
  expect(LOCAL_ONLY_KINDS).toContain("boss_kill_owned");
  expect(prepareUpload({ addonVersion: "0.3.22", records: [{ kind: "boss_kill_owned", encounterId: 3026 }] }, {}, []).batches).toEqual([]);
});
