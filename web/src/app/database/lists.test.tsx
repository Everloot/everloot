import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

const links = vi.hoisted(() => [] as { href: string; prefetch?: boolean }[]);
const store = vi.hoisted(() => ({ loadCorpus: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: { loadCorpus: store.loadCorpus },
}));
vi.mock("next/link", () => ({ default: ({ href, children, prefetch }: { href: string; children: ReactNode; prefetch?: boolean }) => { links.push({ href, prefetch }); return <a href={href}>{children}</a>; } }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
// The quest titles a page may show from the Warcraft Wiki (none unless a test sets them).
const wiki = vi.hoisted(() => ({ titles: null as Map<number, { name: string; wikiPage: string }> | null }));
// The game files' spell names (unread unless a test sets them).
const files = vi.hoisted(() => ({ spells: null as { version: string; names: Map<number, string> } | null }));
// The asset manifest (none unless a test sets one).
const art = vi.hoisted(() => ({ assets: null as unknown }));
vi.mock("@/lib/game-assets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/game-assets")>()),
  loadSiteAssets: async () => art.assets,
  loadSpellNames: async () => files.spells,
  loadQuestNames: async () => (wiki.titles ? { version: "x", wiki: { name: "Warcraft Wiki", url: "https://warcraft.wiki.gg" }, names: wiki.titles } : null),
}));

import InstanceList, { generateMetadata as instanceMetadata } from "./instances/page";
import NpcList, { generateMetadata as npcMetadata } from "./npcs/page";
import ObjectList from "./objects/page";
import DropsList from "./drops/page";
import QuestList, { generateMetadata as questMetadata } from "./quests/page";
import SpellList, { generateMetadata as spellMetadata } from "./spells/page";
import VendorList from "./vendors/page";
import ZoneList, { generateMetadata as zoneMetadata } from "./zones/page";

let n = 0;
const base = (installId: string) => ({ installId, eventId: `e${n++}`, capturedAt: "2026-10-10T00:00:00.000Z" });
const three = ["a", "b", "c"];
// Hogger: level 11, hostile, in Elwynn Forest (UiMap 1429); a vendor at 3 installs; a quest with a reward.
const sight = (installId: string, npcId: number, name: string, level: number, reaction: string, extra: Record<string, string> = {}) =>
  ({ ...base(installId), kind: "npc_sighting", positionKind: "npc", npcId, name, mapId: 1429, x: 40, y: 60, level, reaction, ...extra });
const records = [
  ...three.map((i) => sight(i, 448, "Hogger", 11, "hostile", { creatureType: "Humanoid", rank: "elite" })),
  ...three.map((i) => sight(i, 1, "Guard Thomas", 25, "friendly", { creatureType: "Humanoid", rank: "normal" })),
  ...three.map((i) => ({ ...base(i), kind: "loot", sourceEvidence: "loot-api", sourceNpcId: 448, items: [{ itemId: 1931, count: 1 }] })),
  ...three.map((i) => ({ ...base(i), kind: "quest", questId: 176, title: "Wanted: Hogger", level: 10, giverNpcId: 1, rewardItemIds: [1931], category: "Elwynn Forest", faction: "alliance", suggestedGroup: 5, tag: "dungeon" })),
  // Seen by three Alliance and three Horde installs: offered to both sides.
  ...["a", "b", "c", "d", "e", "f"].map((i, k) => ({ ...base(i), kind: "quest", questId: 7, title: "Kobold Camp Cleanup", level: 4, rewardItemIds: [], category: "Durotar", faction: k < 3 ? "alliance" : "horde" })),
  ...three.map((i) => ({ ...base(i), kind: "vendor", vendorNpcId: 1, items: [{ itemId: 159, priceCopper: 25 }] })),
];
const html = async (el: Promise<ReactNode>) => renderToStaticMarkup(await el);
const search = (s: Record<string, string> = {}) => ({ searchParams: Promise.resolve(s) });
/** The names linked in the table body, in order. */
const rows = (page: string, kind: string) => [...(page.split("<tbody>")[1] ?? "").matchAll(new RegExp(`href="/database/${kind}/(\\d+)"`, "g"))].map((m) => Number(m[1]));

/** Canonical zone or instance links in the table body, excluding links to a section of the same page. */
const places = (page: string, kind: string) => [...(page.split("<tbody>")[1]?.split("</tbody>")[0] ?? "")
  .matchAll(new RegExp(`href="/database/${kind}/(\\d+)(?:-[^"#?]+)?"`, "g"))].map((m) => Number(m[1]));

beforeEach(() => wiki.titles = null);
beforeEach(() => files.spells = null);
beforeEach(() => art.assets = null);
beforeEach(() => store.loadCorpus.mockReset().mockResolvedValue({ uploads: 3, records, dataAsOf: `2026-10-10T00:00:${String(n++ % 60).padStart(2, "0")}.000Z` }));

test("the NPC list shows the agreed level, reaction, zone and drops, and filters and sorts by them in the URL", async () => {
  const all = await html(NpcList(search()));
  expect(rows(all, "npcs")).toEqual([1, 448]);
  expect(all).toContain(">Hostile<");
  expect(all).toContain(">Elwynn Forest<");
  expect(rows(await html(NpcList(search({ drops: "1" }))), "npcs")).toEqual([448]);
  expect(rows(await html(NpcList(search({ react: "f" }))), "npcs")).toEqual([1]);
  expect(rows(await html(NpcList(search({ level: "11-20" }))), "npcs")).toEqual([448]);
  expect(rows(await html(NpcList(search({ zone: "1429-elwynn-forest", q: "hog" }))), "npcs")).toEqual([448]);
  expect(rows(await html(NpcList(search({ sort: "-level" }))), "npcs")).toEqual([1, 448]);
  // The zone menu links the zone's page segment, so a filtered view reads as a place.
  expect(all).toContain('href="/database/npcs?zone=1429-elwynn-forest"');
  for (const bad of [{ react: "x" }, { level: "20-10" }, { zone: "99999" }, { sort: "price" }, { drops: "yes" }] as Record<string, string>[]) {
    await expect(html(NpcList(search(bad))), JSON.stringify(bad)).rejects.toThrow("NEXT_NOT_FOUND");
  }
});

test("the NPC list shows the agreed type and rank and filters by them", async () => {
  const all = await html(NpcList(search()));
  expect(all).toContain(">Humanoid<");
  expect(all).toContain(">Elite<");
  expect(rows(await html(NpcList(search({ rank: "elite" }))), "npcs")).toEqual([448]);
  expect(rows(await html(NpcList(search({ rank: "normal" }))), "npcs")).toEqual([1]);
  expect(rows(await html(NpcList(search({ type: "humanoid" }))), "npcs")).toEqual([1, 448]);
  expect(rows(await html(NpcList(search({ type: "beast" }))), "npcs")).toEqual([]);
  expect(rows(await html(NpcList(search({ sort: "-rank" }))), "npcs")).toEqual([448, 1]);
  expect(all).toContain('href="/database/npcs?type=humanoid"');
  for (const bad of [{ type: "dog" }, { rank: "epic" }] as Record<string, string>[]) {
    await expect(html(NpcList(search(bad))), JSON.stringify(bad)).rejects.toThrow("NEXT_NOT_FOUND");
  }
});

test("zero matches: one line, the filters as removable chips and Clear filters; an id offers its page", async () => {
  const none = await html(NpcList(search({ q: "999", drops: "1" })));
  expect(none).toContain("No NPCs match these filters.");
  expect(none).toContain('href="/database/npcs?q=999"');
  expect(none).toContain('href="/database/npcs/999"');
});

test("quests: level range and has-rewards filters, giver named, reward linked", async () => {
  const all = await html(QuestList(search()));
  expect(rows(all, "quests")).toEqual([7, 176]);
  expect(all).toContain(">Guard Thomas<");
  expect(all).toContain('href="/database/items/1931"');
  expect(rows(await html(QuestList(search({ rewards: "1" }))), "quests")).toEqual([176]);
  expect(rows(await html(QuestList(search({ level: "1-5" }))), "quests")).toEqual([7]);
  expect(rows(await html(QuestList(search({ sort: "name" }))), "quests")).toEqual([7, 176]);
});

test("quests show category, side and group, and filter by category and side", async () => {
  const all = await html(QuestList(search()));
  expect(all).toContain(">Elwynn Forest<");
  expect(all).toContain(">Alliance<");
  expect(all).toContain(">Both<");
  expect(all).toContain(">Dungeon, 5 players<");
  expect(rows(await html(QuestList(search({ side: "alliance" }))), "quests")).toEqual([176]);
  expect(rows(await html(QuestList(search({ side: "both" }))), "quests")).toEqual([7]);
  expect(rows(await html(QuestList(search({ side: "horde" }))), "quests")).toEqual([]);
  expect(rows(await html(QuestList(search({ category: "Durotar" }))), "quests")).toEqual([7]);
  expect(rows(await html(QuestList(search({ sort: "category" }))), "quests")).toEqual([7, 176]);
  await expect(html(QuestList(search({ side: "neutral" })))).rejects.toThrow("NEXT_NOT_FOUND");
});

test("the lists match every word in any order, an exact name first, and read a typo when nothing matches as typed", async () => {
  expect(rows(await html(QuestList(search({ q: "hogger wanted" }))), "quests")).toEqual([176]);
  expect(rows(await html(QuestList(search({ q: "wanted hoggr" }))), "quests")).toEqual([176]);
  expect(await html(QuestList(search({ q: "wanted hoggr" })))).toContain("Showing results for wanted hogger");
  expect(await html(QuestList(search({ q: "hogger wanted" })))).not.toContain("Showing results for");
  // An id keeps its own rule and never respells (the rank order under a sort is list-parts.test.ts).
  expect(rows(await html(QuestList(search({ q: "176" }))), "quests")).toEqual([176]);
  expect(await html(QuestList(search({ q: "176" })))).not.toContain("Showing results for");
  expect(rows(await html(NpcList(search({ q: "hogger" }))), "npcs")).toEqual([448]);
  expect(rows(await html(NpcList(search({ q: "thomas guard" }))), "npcs")).toEqual([1]);
  expect(places(await html(ZoneList(search({ q: "forest elwynn" }))), "zones").length).toBeGreaterThan(0);
  expect(rows(await html(ObjectList(search({ q: "zzzz qqqq" }))), "objects")).toEqual([]);
  // When a filter leaves none of the respelled matches, the line about the respelling would only confuse: it goes with them.
  const none = await html(QuestList(search({ q: "wanted hoggr", side: "horde" })));
  expect(none).toContain("No quests match these filters.");
  expect(none).not.toContain("Showing results for");
});

test("vendors list the agreed vendor with its name and zone", async () => {
  const page = await html(VendorList(search()));
  expect(page).toContain(">Guard Thomas<");
});

test("nothing uploaded yet: the empty meter and plain addon link stay, while the recording notice ends at launch", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], dataAsOf: "2026-10-10T00:00:00.000Z" });
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    for (const date of ["2026-10-25T12:00:00Z", "2026-11-10T12:00:00Z"]) {
      vi.setSystemTime(new Date(date));
      const page = await html(NpcList(search()));
      expect(page).toContain("data-empty-state");
      expect(page).toContain('href="/addon"');
      expect(page).not.toContain("btn");
      expect(page).not.toContain("NPC filters");
      expect(page).toContain("NPC shows here once 3 installs agree on it.");
      if (date.startsWith("2026-10")) {
        expect(page).toContain("The addon starts recording when the game launches on November 4");
      } else {
        expect(page).not.toContain("The addon starts recording");
      }
    }
  } finally {
    vi.useRealTimers();
  }
});

test("the plain lists are indexed, each page under its own URL; any filter, sort or search is noindex with the plain list as canonical", async () => {
  expect((await npcMetadata(search())).robots).toBeUndefined();
  expect((await questMetadata(search())).robots).toBeUndefined();
  for (const s of [{ zone: "1429-elwynn-forest" }, { sort: "name" }, { q: "hog" }, { sort: "name", page: "2" }] as Record<string, string>[]) {
    const m = await npcMetadata(search(s));
    expect(m.robots).toMatchObject({ index: false, follow: true });
    expect(m.alternates?.canonical).toBe("/database/npcs");
  }
  expect((await questMetadata(search({ rewards: "1" }))).robots).toMatchObject({ index: false });
  // A later page of the plain list is the only path to its rows: indexed, its own canonical, its own title.
  const second = await npcMetadata(search({ page: "2" }));
  expect(second.robots).toBeUndefined();
  expect(second.alternates?.canonical).toBe("/database/npcs?page=2");
  expect(String(second.title)).toMatch(/ – Page 2$/);
});

test("a quest a page can title from the Warcraft Wiki is listed beside the reported ones, its unknown cells left out or '—'", async () => {
  wiki.titles = new Map([[176, { name: "Wanted: Hogger", wikiPage: "x" }], [783, { name: "A Threat Within", wikiPage: "y" }]]);
  const page = await html(QuestList(search()));
  expect(rows(page, "quests")).toEqual([7, 176, 783]);
  expect(page).toContain(">A Threat Within<");
  expect(rows(await html(QuestList(search({ q: "threat" }))), "quests")).toEqual([783]);
  // Only the wiki rows: no column that none of them has a value for.
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], dataAsOf: "2026-10-10T00:00:00.000Z" });
  const bare = await html(QuestList(search()));
  expect(rows(bare, "quests")).toEqual([176, 783]);
  const head = bare.split("<thead>")[1]!.split("</thead>")[0];
  for (const header of [">Giver<", ">Turn-in<", ">Rewards<", ">Category<"]) expect(head).not.toContain(header);
  expect(head).toContain(">Name<");
});

test("an NPC known only as a quest giver or a vendor is listed too", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 3, dataAsOf: "2026-10-10T00:00:00.000Z", records: [
    ...three.map((i) => ({ ...base(i), kind: "quest", questId: 9, title: "Report to Goldshire", level: 5, giverNpcId: 240, rewardItemIds: [] })),
    ...three.map((i) => ({ ...base(i), kind: "vendor", vendorNpcId: 74, items: [{ itemId: 159, priceCopper: 25 }] })),
  ] });
  const page = await html(NpcList(search()));
  expect(rows(page, "npcs")).toEqual([74, 240]);
  expect(page).toContain(">Unnamed NPC 240<");
  expect(page.split("<thead>")[1]!.split("</thead>")[0]).not.toContain(">Reaction<");
});

test("with nothing to list, the one line stands alone, without column headers", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 0, records: [], dataAsOf: "2026-10-10T00:00:00.000Z" });
  for (const page of [await html(NpcList(search())), await html(QuestList(search()))]) {
    expect(page).toContain("data-empty-state");
    expect(page).not.toContain("<th");
  }
});

test("the zone list filters by name and sorts by name or continent in the URL", async () => {
  // Dun Morogh (1426) and Duskwood (1431) are in the Eastern Kingdoms, Durotar (1411) and Dustwallow Marsh (1445) in Kalimdor.
  const all = places(await html(ZoneList(search())), "zones");
  expect(all.length).toBeGreaterThan(2);
  expect(all.indexOf(1431)).toBeLessThan(all.indexOf(1411));
  expect(places(await html(ZoneList(search({ q: "dur", sort: "name" }))), "zones")).toEqual([1411]);
  expect(places(await html(ZoneList(search({ q: "du", sort: "name" }))), "zones")).toEqual([1426, 1411, 1431, 1445]);
  expect(places(await html(ZoneList(search({ q: "du", sort: "-name" }))), "zones")).toEqual([1445, 1431, 1411, 1426]);
  expect(places(await html(ZoneList(search({ q: "DU" }))), "zones")).toEqual([1426, 1431, 1411, 1445]);
  expect(places(await html(ZoneList(search({ q: "du", sort: "-continent" }))), "zones")).toEqual([1445, 1411, 1431, 1426]);
  // The header links carry the search; the default order has no sort parameter.
  const sorted = await html(ZoneList(search({ q: "dur", sort: "name" })));
  expect(sorted).toContain('href="/database/zones?q=dur&amp;sort=-name"');
  expect(sorted).toContain('href="/database/zones?q=dur"');
  const none = await html(ZoneList(search({ q: "zzz" })));
  expect(none).toContain("No zones match these filters.");
  expect(none).toContain('href="/database/zones"');
  expect(none).not.toContain("data-empty-state");
  for (const bad of [{ sort: "level" }, { sort: "NAME" }, { page: "0" }, { page: "999" }] as Record<string, string>[]) {
    await expect(html(ZoneList(search(bad))), JSON.stringify(bad)).rejects.toThrow("NEXT_NOT_FOUND");
  }
  expect((await zoneMetadata(search())).robots).toBeUndefined();
  expect((await zoneMetadata(search({ q: "dur" }))).robots).toMatchObject({ index: false, follow: true });
});

test("the instance list filters by name or id and sorts by name, type or level in the URL", async () => {
  // Ragefire Chasm is level 13. Blizzard lists Molten Core and Onyxia's Lair for level 60.
  const plain = places(await html(InstanceList(search())), "instances");
  const up = places(await html(InstanceList(search({ sort: "level" }))), "instances");
  const down = places(await html(InstanceList(search({ sort: "-level" }))), "instances");
  expect(plain[0]).toBe(389);
  expect(up[0]).toBe(389);
  expect(up).toHaveLength(plain.length);
  expect(down.indexOf(409)).toBeLessThan(down.indexOf(389));
  expect(up.indexOf(389)).toBeLessThan(up.indexOf(249));
  expect(down.indexOf(249)).toBeLessThan(down.indexOf(389));
  expect(places(await html(InstanceList(search({ q: "249", level: "60" }))), "instances")).toEqual([249]);
  const byName = places(await html(InstanceList(search({ sort: "name" }))), "instances");
  expect(byName.indexOf(409)).toBeLessThan(byName.indexOf(389));
  expect(places(await html(InstanceList(search({ sort: "-name" }))), "instances")).toEqual([...byName].reverse());
  // Dungeons before raids, and the other way round.
  const byType = places(await html(InstanceList(search({ sort: "type" }))), "instances");
  expect(byType.indexOf(389)).toBeLessThan(byType.indexOf(409));
  const byTypeDown = places(await html(InstanceList(search({ sort: "-type" }))), "instances");
  expect(byTypeDown.indexOf(409)).toBeLessThan(byTypeDown.indexOf(389));
  expect(places(await html(InstanceList(search({ q: "ragefire" }))), "instances")).toEqual([389]);
  expect(places(await html(InstanceList(search({ q: "409" }))), "instances")).toEqual([409]);
  const none = await html(InstanceList(search({ q: "zzz" })));
  expect(none).toContain("No instances match these filters.");
  expect(none).not.toContain("data-empty-state");
  // Bosses and the entrance's zone sort too; a column with no single order does not.
  const byBosses = places(await html(InstanceList(search({ sort: "-bosses" }))), "instances");
  expect(byBosses.indexOf(409)).toBeLessThan(byBosses.indexOf(389));
  expect(places(await html(InstanceList(search({ sort: "zone" }))), "instances")).toHaveLength(plain.length);
  for (const bad of [{ sort: "guide" }, { sort: "confirmed" }, { page: "999" }] as Record<string, string>[]) {
    await expect(html(InstanceList(search(bad))), JSON.stringify(bad)).rejects.toThrow("NEXT_NOT_FOUND");
  }
  expect((await instanceMetadata(search())).robots).toBeUndefined();
  expect((await instanceMetadata(search({ sort: "name" }))).robots).toMatchObject({ index: false, follow: true });
});

test("the object list sorts by name by default, and a row with no agreed name says why", async () => {
  // Three installs agree on two names; nobody named object 35591, the most looted of the three.
  const chest = (installId: string, objectId: number, name?: string) =>
    ({ ...base(installId), kind: "loot", sourceEvidence: "loot-api", sourceObjectId: objectId, ...(name ? { sourceObjectName: name } : {}), items: [{ itemId: 2770, count: 1 }] });
  store.loadCorpus.mockResolvedValue({ uploads: 3, dataAsOf: "2026-10-10T00:01:00.000Z", records: [
    ...three.map((i) => chest(i, 1731, "Copper Vein")),
    ...three.map((i) => chest(i, 1618, "Battered Chest")),
    ...three.flatMap((i) => [chest(i, 35591), chest(i, 35591)]),
  ] });
  const all = await html(ObjectList(search()));
  expect(rows(all, "objects")).toEqual([1618, 1731, 35591]);
  expect(rows(await html(ObjectList(search({ sort: "-name" }))), "objects")).toEqual([1731, 1618, 35591]);
  expect(rows(await html(ObjectList(search({ sort: "-windows" }))), "objects")[0]).toBe(35591);
  expect(rows(await html(ObjectList(search({ sort: "id" }))), "objects")).toEqual([1618, 1731, 35591]);
  const unnamed = all.split("<tr").find((r) => r.includes('href="/database/objects/35591"')) ?? "";
  expect(unnamed).toContain(">Object 35591</a>");
  expect(unnamed).toContain("no agreed name yet");
  expect(unnamed).toContain('title="No agreed name yet. A name needs 3 installs reporting the same one."');
  expect(all.split("<tr").find((r) => r.includes('href="/database/objects/1731"'))).not.toContain("no agreed name yet");
  await expect(html(ObjectList(search({ sort: "price" })))).rejects.toThrow("NEXT_NOT_FOUND");
});

test("the spell list with no names read says the build's names could not be read, with no addon link", async () => {
  for (const spells of [null, { version: "x", names: new Map<number, string>() }]) {
    files.spells = spells;
    const page = await html(SpellList(search()));
    expect(page).toMatch(/The spell names for build [\d.]+ could not be read\./);
    expect(page).not.toContain('href="/addon"');
    expect(page).not.toContain("data-empty-state");
    expect(page).not.toContain("No spell is listed yet");
  }
  files.spells = { version: "x", names: new Map([[133, "Fireball"]]) };
  expect(await html(SpellList(search({ q: "frost" })))).toContain("No spells match these filters.");
});

test("the spell list leaves the files' test and retired spells out unless asked, with a toggle that counts them", async () => {
  files.spells = { version: "x", names: new Map([
    [133, "Fireball"], [900001, "Hot Foot (TEST)"], [900002, "Word of Recall (OLD)"], [900003, "SWORDSPECIAL (DND)"],
  ]) };
  const plain = await html(SpellList(search()));
  expect(rows(plain, "spells")).toEqual([133]);
  expect(plain).toContain('href="/database/spells?dev=1"');
  expect(plain).toContain("Show 3 development leftovers");
  const dev = await html(SpellList(search({ dev: "1" })));
  expect(rows(dev, "spells")).toEqual([133, 900001, 900003, 900002]);
  expect(dev).toContain("Hide 3 development leftovers");
  // The list with them is not the plain list.
  expect((await spellMetadata(search({ dev: "1" }))).robots).toMatchObject({ index: false });
});

test("a spell named with Test as a word is a leftover too, but the quest spells named Test of stay", async () => {
  // Real ids and names (build 71139): 68 opened the list by id before.
  files.spells = { version: "x", names: new Map([[68, "Editor Test Spell"], [133, "Fireball"], [6714, "Test of Faith"]]) };
  expect(rows(await html(SpellList(search())), "spells")).toEqual([133, 6714]);
  expect(rows(await html(SpellList(search({ dev: "1" }))), "spells")).toEqual([68, 133, 6714]);
});

test("rows whose name repeats with nothing else to tell them apart say their ID", async () => {
  // Real ids (build 71139): two Heavy Linen Bandage spells, no rank or level in the files for either.
  files.spells = { version: "x", names: new Map([[3276, "Heavy Linen Bandage"], [3281, "Heavy Linen Bandage"], [3275, "Linen Bandage"]]) };
  const page = await html(SpellList(search({ q: "Linen Bandage" })));
  const row = (id: number) => page.split("<tr").find((r) => r.includes(`href="/database/spells/${id}"`)) ?? "";
  // Beside the name, not only in the small-screen line under it (a div).
  expect(row(3276)).toMatch(/>Heavy Linen Bandage<\/a><span[^>]*>ID 3276<\/span>/);
  expect(row(3281)).toMatch(/>Heavy Linen Bandage<\/a><span[^>]*>ID 3281<\/span>/);
  // Once: the small-screen line under the name does not say the ID again.
  expect(row(3276).match(/ID 3276/g)).toHaveLength(1);
  // A name that does not repeat gets nothing added, and its ID stays in the line under it.
  expect(row(3275)).toMatch(/>Linen Bandage<\/a><\/span>/);
  expect(row(3275)).toMatch(/class="dt-meta">ID 3275</);
});

test("a talent's level column is blank: its level is its row in the tree, as on the spell page", async () => {
  // Real ids (build 71139): Improved Frostbolt is a mage talent the files give spell level 1; Frost Armor is trained at 1.
  files.spells = { version: "x", names: new Map([[11070, "Improved Frostbolt"], [168, "Frost Armor"]]) };
  const page = await html(SpellList(search()));
  const row = (id: number) => page.split("<tr").find((r) => r.includes(`href="/database/spells/${id}"`)) ?? "";
  expect(row(168)).toContain("Level 1 · ID 168");
  expect(row(11070)).not.toContain("Level 1");
});

test("a class's spells of one name show their rank and the level the files give, so ranks are not identical rows", async () => {
  // Frostbolt's first ranks (116 at level 4, 205 at level 8) on the mage's skill lines; 900010 is no class's.
  files.spells = { version: "x", names: new Map([[116, "Frostbolt"], [205, "Frostbolt"], [900010, "Frostbolt"]]) };
  const mage = await html(SpellList(search({ class: "mage", q: "frostbolt" })));
  const row = (id: number) => mage.split("<tr").find((r) => r.includes(`href="/database/spells/${id}"`)) ?? "";
  expect(heads(mage)).toEqual(["Spell", "Rank", "Level", "ID"]);
  expect(row(116)).toMatch(/>Rank 1</);
  expect(row(116)).toMatch(/>4</);
  expect(row(205)).toMatch(/>Rank 2</);
  expect(row(205)).toMatch(/>8</);
  expect(row(205)).toContain("Rank 2 · Level 8 · ID 205");
  const all = await html(SpellList(search({ q: "frostbolt" })));
  expect(all.split("<tr").find((r) => r.includes('href="/database/spells/900010"'))).not.toContain("Rank");
});

test("a rank the files give in a circle is no rank: no empty Rank column", async () => {
  // Real id (build 71139): the earlier ranks the files give 411128 end in a spell that names itself, so none is its first.
  files.spells = { version: "x", names: new Map([[411128, "Invented Circle"], [168, "Frost Armor"]]) };
  expect(heads(await html(SpellList(search())))).not.toContain("Rank");
});

/** The column headers, in order. */
const heads = (page: string) => [...(page.split("<thead>")[1]?.split("</thead>")[0] ?? "").matchAll(/<th[^>]*>(?:<[^>]+>)*([^<]+)/g)].map((m) => m[1]);

test("every list orders its columns the same way: name and kind, key numbers, where, status, id", async () => {
  expect(heads(await html(NpcList(search())))).toEqual(["Name", "Type", "Rank", "Reaction", "Level", "Drops", "Zone", "ID"]);
  expect(heads(await html(QuestList(search())))).toEqual(["Name", "Level", "Side", "Category", "Group", "Giver", "Rewards", "ID"]);
  expect(heads(await html(VendorList(search())))).toEqual(["Vendor", "Reaction", "Items", "Zone", "ID"]);
  expect(heads(await html(ObjectList(search())))).toEqual(["Object", "Type", "Lowest skill", "Loot windows", "Items seen", "Zone", "Installs"]);
  expect(heads(await html(InstanceList(search())))).toEqual(["Name", "Type", "Level", "Bosses", "Entered from", "Entrance confirmed", "Guide"]);
});

test("a quest's side wears its faction colour; both sides stay plain", async () => {
  const all = await html(QuestList(search()));
  expect(all).toMatch(/class="[^"]*text-faction-alliance[^"]*">Alliance</);
  expect(all).toMatch(/>Both</);
  expect(all).not.toMatch(/text-faction-[a-z]+[^"]*">Both</);
});

test("a list's page size is in the URL: ?per= picks 25, 50 or 100, and sorting and paging keep it", async () => {
  // 52 NPCs with names: more than the smallest page.
  const many = Array.from({ length: 52 }, (_, k) => three.map((i) => sight(i, 1000 + k, `Kobold ${k}`, 5, "hostile"))).flat();
  store.loadCorpus.mockResolvedValue({ uploads: 3, records: [...records, ...many], dataAsOf: "2026-10-10T00:02:00.000Z" });
  const plain = await html(NpcList(search()));
  expect(plain).toContain("data-page-sizes");
  expect(plain).toContain('href="/database/npcs?per=25"');
  expect(plain).toContain('href="/database/npcs?per=100"');
  const small = await html(NpcList(search({ per: "25" })));
  expect(rows(small, "npcs")).toHaveLength(25);
  expect(small).toContain('href="/database/npcs?per=25&amp;page=2"');
  expect(small).toContain('href="/database/npcs?sort=name&amp;per=25"');
  expect(rows(await html(NpcList(search({ per: "100" }))), "npcs")).toHaveLength(54);
  await expect(html(NpcList(search({ per: "30" })))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(html(NpcList(search({ per: "100", page: "2" })))).rejects.toThrow("NEXT_NOT_FOUND");
  // Another size is not the plain list: noindex, canonical page 1.
  expect((await npcMetadata(search({ per: "100" }))).robots).toMatchObject({ index: false, follow: true });
});

test("the spell list has a class filter in the URL, each class in its colour, and a spell's icon where the art exists", async () => {
  files.spells = { version: "x", names: new Map([[133, "Fireball"], [10, "Blizzard"], [71, "Defensive Stance"]]) };
  art.assets = { spellIcons: new Map([[10, "https://a.test/icons/135857.webp"]]), maps: [], loadingScreens: new Map() };
  const all = await html(SpellList(search()));
  expect(all).toContain('data-filter="class"');
  expect(all).toContain('href="/database/spells?class=mage"');
  expect(all).toMatch(/text-class-mage[^>]*>Mage</);
  expect(all).toContain('src="https://a.test/icons/135857.webp"');
  const mage = await html(SpellList(search({ class: "mage" })));
  // Defensive Stance is a warrior's: the mage list leaves it out.
  expect(rows(mage, "spells")).toEqual([10, 133]);
  // The menu's button names the class it is on.
  expect(mage).toContain('Class: <span class="text-fg">Mage</span>');
});

test("the instance list folds on a phone: the other columns as one line under the name", async () => {
  const all = await html(InstanceList(search()));
  const rfc = all.split("<tr").find((r) => r.includes('href="/database/instances/389')) ?? "";
  expect(rfc).toMatch(/class="dt-meta">Dungeon · Level 13/);
});

beforeEach(() => { links.length = 0; });

test("database list row links navigate on click without prefetching", async () => {
  for (const [Page, prefix] of [
    [NpcList, "/database/npcs/"], [QuestList, "/database/quests/"],
    [VendorList, "/database/vendors/"], [ZoneList, "/database/zones/"],
    [InstanceList, "/database/instances/"],
  ] as const) {
    links.length = 0;
    await html(Page(search()));
    const rows = links.filter((link) => link.href.startsWith(prefix));
    expect(rows.length, prefix).toBeGreaterThan(0);
    expect(rows.every((link) => link.prefetch === false), prefix).toBe(true);
  }
});


test("drops list item, NPC and object row links navigate without prefetching", async () => {
  store.loadCorpus.mockResolvedValue({ uploads: 3, dataAsOf: "2026-10-10T00:01:00.000Z", records: [
    ...records,
    ...three.map((i) => ({ ...base(i), kind: "loot", sourceEvidence: "loot-api", sourceObjectId: 1731, items: [{ itemId: 2770, count: 1 }] })),
  ] });
  await html(DropsList(search()));
  for (const href of ["/database/items/1931", "/database/items/2770", "/database/npcs/448", "/database/objects/1731"]) {
    const rowLinks = links.filter((link) => link.href === href);
    expect(rowLinks.length, href).toBeGreaterThan(0);
    expect(rowLinks.every((link) => link.prefetch === false), href).toBe(true);
  }
});

// QA round 13: the NPC list's phone line counts one drop in the singular (Hogger drops one item).
test("QA round 13: an NPC with one drop says 1 drop", async () => {
  const all = await html(NpcList(search()));
  expect(all).toContain("1 drop · ");
  expect(all).not.toContain("1 drops");
});
