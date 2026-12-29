import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { renderInstanceData } from "./build-instance-data";
import { LOCAL_ONLY_KINDS, prepareUpload } from "../src/lib/upload-batches";
import { DUNGEON_PROGRESS_CATALOG, trackedDungeons } from "../../kb/src/progression";

test("the shipped Collection table matches the dated agreement snapshot and game files", () => {
  const lua = readFileSync(new URL("../../addon/modules/instance_data.lua", import.meta.url), "utf8");
  expect(lua.replace(/\r\n/g, "\n")).toBe(renderInstanceData());
  expect(lua).not.toContain("id = 2720,");
  // No raid is in the table the dungeon counts read.
  expect(lua.split("  raids = {")[0]).not.toMatch(/id = (249|409), name =|group = "Raids"/);
  expect(lua).toContain("unconfirmed = true");
  // The addon checks the site's counts against the site's own list, not the longer one Collection shows.
  expect(lua).toContain(`progressCatalog = ${JSON.stringify(DUNGEON_PROGRESS_CATALOG)},`);
  const complete = [...lua.matchAll(/id = (\d+),[^\n]+tracked = true/g)].map((row) => Number(row[1]));
  expect(complete).toEqual(expect.arrayContaining(trackedDungeons().map((row) => row.id)));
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

test("only the raids on the hand-kept list are released, with Blizzard's players and bosses", () => {
  const rows = (lua: string) => lua.split("  raids = {")[1].split("\n").filter((line) => line.startsWith("    { "));
  const shipped = rows(renderInstanceData());
  expect(shipped.filter((row) => row.includes("released"))).toEqual([
    `    { id = 249, name = "Onyxia's Lair", released = true, players = 40, bossCount = 1, bosses = {`,
    '    { name = "The Barrow Deeps", released = true, players = 10, bossCount = 8, bosses = {',
    '    { name = "Hyjal Summit", released = true, players = 20, bossCount = 13, bosses = {',
  ]);
  // Players agreeing on a raid's bosses neither releases it nor puts it among the dungeons.
  const agreed = renderInstanceData({ asOf: "2026-12-29T00:00:00.000Z", entrances: [{ instanceMapId: 409, instanceType: "raid" }],
    bosses: [{ instanceMapId: 409, encounterId: 663 }] });
  expect(rows(agreed)).toEqual(shipped);
  expect(agreed.split("  raids = {")[0]).not.toContain("Molten Core");
});

test("boss kill history stays out of public uploads", () => {
  expect(LOCAL_ONLY_KINDS).toContain("boss_kill_owned");
  expect(prepareUpload({ addonVersion: "0.3.22", records: [{ kind: "boss_kill_owned", encounterId: 3026 }] }, {}, []).batches).toEqual([]);
});
