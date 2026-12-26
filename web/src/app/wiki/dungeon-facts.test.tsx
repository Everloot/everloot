// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { ItemLook } from "@/lib/item-look";
import type { DungeonFacts } from "@/lib/wiki-dungeon";
import type { DungeonRecords } from "@/lib/wiki-dungeon-records";
import { DungeonBosses, DungeonGlance, DungeonLoadingArt, DungeonRecordedFacts } from "./dungeon-facts";

vi.mock("@/lib/world-map", () => ({ WORLD_MAP: { difficulties: { 1: { name: "Normal", maxPlayers: 5 }, 201: { name: "Normal", maxPlayers: 5 } } } }));

const facts: DungeonFacts = {
  level: null, href: "/database/instances/36", unreachable: false,
  row: {
    instanceMapId: 36, name: "Test mine", raid: false, difficulty: null, level: null,
    difficulties: [1], files: [], confirmed: [], reported: 0, bosses: [], reportedBosses: new Map(),
    encounters: [{ id: 100, name: "File-only boss" }] as DungeonFacts["row"]["encounters"],
  },
};

test("file-only encounters remain useful before launch without claiming kills or player confirmation", () => {
  const html = renderToStaticMarkup(<DungeonBosses facts={facts} />);
  expect(html).toContain("File-only boss");
  expect(html).toContain('data-badge="files"');
  expect(html).not.toMatch(/0 kills|from 0 installs|last seen|of 3 installs/);
});

test("a file-only encounter fewer than 3 installs reported says how many did, and stays unconfirmed", () => {
  const html = renderToStaticMarkup(<DungeonBosses facts={{ ...facts, row: { ...facts.row, reportedBosses: new Map([[100, 2]]) } }} />);
  expect(html).toMatch(/File-only boss(?:<[^>]*>)*\s*·\s*(?:<[^>]*>)*2 of 3 installs reported/);
  expect(html).toContain('data-badge="files"');
  expect(html).not.toMatch(/\d kills?\b|last seen/);
  // Storage down: no count, the files' list alone.
  expect(renderToStaticMarkup(<DungeonBosses facts={{ ...facts, unreachable: true, row: { ...facts.row, reportedBosses: new Map([[100, 2]]) } }} />)).not.toContain("of 3 installs");
});

test("a file-only encounter still appears when player storage is unavailable", () => {
  expect(renderToStaticMarkup(<DungeonBosses facts={{ ...facts, unreachable: true }} />)).toContain("File-only boss");
});

test("difficulty and group capacity come from the files and stay unconfirmed, even without an entrance", () => {
  const html = renderToStaticMarkup(<DungeonGlance facts={{ ...facts, row: { ...facts.row, difficulties: [1, 201] } }} />);
  expect(html).toContain("Normal");
  expect(html.match(/Normal, up to 5 players/g)).toHaveLength(1);
  expect(html).toContain('data-badge="files"');
  expect(html).not.toContain("Confirmed difficulty");
});

test("an instance with no recorded level omits the level row", () => {
  expect(renderToStaticMarkup(<DungeonGlance facts={facts} />)).not.toContain(">Level</dt>");
});

test("empty recorded sections explain missing evidence and link to upload without claiming no quests or drops", () => {
  const html = renderToStaticMarkup(<DungeonRecordedFacts records={{ loot: [], quests: [], unavailable: false }} />);
  expect(html).toContain("Unrecorded does not mean a boss drops nothing");
  expect(html).toContain("This does not mean there are no quests here");
  expect(html).toContain('href="/upload"');
});

test("a storage failure replaces recorded sections with an unknown-data notice", () => {
  const html = renderToStaticMarkup(<DungeonRecordedFacts records={{ loot: [], quests: [], unavailable: true }} />);
  expect(html).toContain("Player reports are unavailable");
  expect(html).not.toContain("No public");
});

test("recorded panels date the player reports so older observations are not presented as launch-day play", () => {
  const html = renderToStaticMarkup(<DungeonRecordedFacts records={{ loot: [], quests: [], unavailable: false, dataAsOf: "2026-10-22T01:30:27.923Z" }} />);
  expect(html).toContain("Player reports up to Oct 22, 2026.");
  expect(html).toContain("Some may be from earlier builds.");
});

test("loading art has a credit and no-map caption, while missing art draws nothing", () => {
  expect(renderToStaticMarkup(<DungeonLoadingArt art={null} />)).toBe("");
  const html = renderToStaticMarkup(<DungeonLoadingArt art={{ mapId: 36, name: "Test mine", kind: "dungeon", heldBack: false, url: "https://example.test/loading.webp", width: 1600, small: null }} />);
  expect(html).toContain('href="/methodology#credits"');
  expect(html).toContain("This is not an interior map");
});

const drop = (over: Partial<DungeonRecords["loot"][number]>): DungeonRecords["loot"][number] =>
  ({ encounterId: 100, boss: "First boss", itemId: 200, itemName: null, sourceNpcId: 10, kills: 12, drops: 3, rate: 0.25, reporters: 4, public: true, ...over });
const plain = (html: string) => new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";

test("loot is listed once per boss, by item name, with its counts and no dash", () => {
  const records: DungeonRecords = { quests: [], unavailable: false, loot: [drop({}), drop({ itemId: 201, drops: 1 }), drop({ encounterId: 101, boss: "Second boss", itemId: 202, itemName: "Agreed name" })] };
  const look = (id: number): ItemLook => id === 200
    ? { name: { name: "Files name", source: "files", color: null, wikiPage: null }, quality: undefined, icon: null, tip: undefined }
    : { name: null, quality: undefined, icon: null, tip: undefined };
  const html = renderToStaticMarkup(<DungeonRecordedFacts records={records} look={look} />);
  expect(html.match(/>First boss</g)).toHaveLength(1);
  expect(html.match(/<h3/g)).toHaveLength(2);
  expect(html).toContain(">Files name</a>");
  expect(html.match(/data-badge="files"/g)).toHaveLength(1);
  // No source names it: the id stays, never a guess.
  expect(html).toContain(">Item 201</a>");
  expect(html).toContain(">Agreed name</a>");
  expect(plain(html)).toContain("dropped 3 times");
  expect(plain(html)).toContain("from 4 installs");
  expect(html).not.toContain("—");
});

test("a wiki item name is credited, and a quest shows its giver's and rewards' names", () => {
  const quest = { questId: 300, title: "Synthetic quest", side: null, giverNpcId: 40, giverName: "Agreed giver", rewards: [200], rewardNames: [null] } as unknown as DungeonRecords["quests"][number];
  const wiki = (): ItemLook => ({ name: { name: "Wiki name", source: "wiki", color: null, wikiPage: null }, quality: undefined, icon: null, tip: undefined });
  const html = renderToStaticMarkup(<DungeonRecordedFacts records={{ loot: [], quests: [quest], unavailable: false }} look={wiki} />);
  expect(html).toContain(">Agreed giver</a>");
  expect(html).toContain(">Wiki name</a>");
  expect(html).toContain("Item names players have not confirmed yet are from the Warcraft Wiki.");
  expect(plain(renderToStaticMarkup(<DungeonRecordedFacts records={{ loot: [], quests: [{ ...quest, giverName: null }], unavailable: false }} />))).toContain("given by NPC 40");
});

const named = (name: string, source: "wiki" | "files") => ({ name: { name, source, color: null, wikiPage: null }, quality: undefined, icon: null, tip: undefined }) satisfies ItemLook;

test("a name players agree on now beats an older look's, with no unconfirmed mark or wiki credit, for loot and rewards", () => {
  const quest = { questId: 300, title: "Synthetic quest", side: null, giverNpcId: null, giverName: null, rewards: [201], rewardNames: ["Agreed reward"] } as unknown as DungeonRecords["quests"][number];
  const records: DungeonRecords = { loot: [drop({ itemName: "Agreed drop" })], quests: [quest], unavailable: false };
  const html = renderToStaticMarkup(<DungeonRecordedFacts records={records} look={(id) => named("Older name", id === 200 ? "files" : "wiki")} />);
  expect(html).toContain(">Agreed drop</a>");
  expect(html).toContain(">Agreed reward</a>");
  expect(html).not.toContain("Older name");
  expect(html).not.toContain('data-badge="files"');
  expect(html).not.toContain("Warcraft Wiki");
});

test("the wiki credit leaves out names that are only from the game files", () => {
  const records: DungeonRecords = { loot: [drop({}), drop({ itemId: 201 })], quests: [], unavailable: false };
  const mixed = plain(renderToStaticMarkup(<DungeonRecordedFacts records={records} look={(id) => (id === 200 ? named("Files name", "files") : named("Wiki name", "wiki"))} />));
  expect(mixed).toContain("are from the Warcraft Wiki, except the ones marked unconfirmed, which are from the game files.");
  expect(plain(renderToStaticMarkup(<DungeonRecordedFacts records={records} look={() => named("Files name", "files")} />))).not.toContain("Warcraft Wiki");
});
