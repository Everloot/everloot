import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Tabs } from "@/components/ui";
import { armoryCharacter } from "@/lib/armory.fixture";
import { CHARACTER_TABS, EMPTY_TAB, characterTabs } from "./character-tabs";
import { characterProgression, progressionCatalogue } from "@kb/progression";

const at = "2026-11-17T08:00:00.000Z";
const full = armoryCharacter({
  class: "Warlock", classId: 9,
  details: {
    revision: 1,
    statistics: { asOf: at, rows: [{ label: "Intellect", value: 69, percent: false }] },
    talents: { asOf: at, trees: [{ name: "Demonology", points: 14, talents: [{ name: "Unholy Power", rank: 5 }] }] },
    professions: { asOf: at, rows: [{ name: "Alchemy", rank: 66, max: 150 }] },
    achievements: { asOf: at, rows: [{ id: 6, name: "Level 10", completedAt: "2026-11-01T12:26:40.000Z" }] },
    reputations: { asOf: at, rows: [{ id: 530, name: "Darkspear Trolls", standing: "Friendly", tier: 4 }] },
    quests: { asOf: at, completed: [788, 789, 804] },
    playHistory: { asOf: at, ranked: { quests: 791, creatures: 11256, fish: 1993, flights: 152, dungeons: 23 }, groups: [
      { name: "Quests", rows: [{ id: 98, name: "Quests completed", value: 791 }] },
      { name: "Character · Consumables", rows: [{ id: 1125, name: "Bandage used most", value: 31, note: "Triage Bandage" }] },
    ] },
  },
});
// A profile row from before the detail reads: gear and the PvP numbers, nothing else.
const partial = armoryCharacter({ honorableKills: null, pvpRank: null, equipment: [] });

const render = (c = full) => renderToStaticMarkup(<Tabs label="Sheet" tabs={characterTabs(c, {})} />);
const tabIds = (html: string) => [...html.matchAll(/data-tab-panel="([a-z-]+)"/g)].map((m) => m[1]);
const emptyIds = (html: string) => [...html.matchAll(/data-empty-tab="([a-z-]+)"/g)].map((m) => m[1]);

test("a character with every part stored draws every tab, none of them empty", () => {
  const html = render();
  expect(tabIds(html)).toEqual(CHARACTER_TABS.map(([id]) => id));
  expect(emptyIds(html)).toEqual([]);
  expect(html).not.toContain('href="/database/items/16846"');
  expect(html).toContain("Unholy Power");
  expect(html).toContain('href="/tools/talents/warlock"');
  expect(html).toContain("Intellect");
  expect(html).toContain("1,234");
  expect(html).toContain('href="/database/achievements/6"');
  expect(html).toContain('href="/database/factions/530"');
  expect(html).toMatch(/>3<\/span> completed quests/);
});

test("the strip includes Attunements alongside the stored profile tabs", () => {
  const labels = CHARACTER_TABS.map(([, label]) => label);
  expect(labels).toEqual(["Talents", "Stats", "PvP", "Achievements", "Reputations", "Quests", "Attunements", "Play history", "Progress"]);
  for (const out of ["Gold", "Completionist", "Alts", "Legacy perks"]) expect(labels).not.toContain(out);
});

test("Progress always holds the full catalogue and renders only the permitted history supplied by its loader", () => {
  const catalogue = progressionCatalogue({ entrances: [], encounters: [] });
  const unknown = render();
  // Every instance but the two the files give no place of their own (unnamed 3002, the one-boss "Naxxramas" 2921).
  expect([...unknown.matchAll(/data-progression-instance=/g)]).toHaveLength(catalogue.length - 2);
  // No kill at all: each instance is named once, not given its own "no data" row.
  expect(unknown).not.toContain("no data from this character");
  const progress = characterTabs(full, { progression: {
    instances: characterProgression(catalogue, [{ instanceMapId: 33, encounterId: 2748, lastKillAt: at }]),
    links: { 33: "/database/instances/33-shadowfang-keep" },
  } }).find((t) => t.id === "progress")!;
  const html = renderToStaticMarkup(<>{progress.panel}</>);
  expect(html).toContain("1 / 8 bosses");
  expect(html).toContain(">partial</span>");
  expect(html).toContain('href="/database/instances/33-shadowfang-keep"');
});

test("a character with partial data keeps every tab, and each empty one says why in one sentence", () => {
  const html = render(partial);
  expect(tabIds(html)).toEqual(CHARACTER_TABS.map(([id]) => id));
  expect(emptyIds(html)).toEqual(CHARACTER_TABS.filter(([id]) => id !== "progress" && id !== "attunements").map(([id]) => id));
  for (const sentence of Object.values(EMPTY_TAB)) {
    expect(html).toContain(sentence.replaceAll("'", "&#x27;"));
    // Progress says what is missing and where kills come from, the one line that tab shows.
    expect(sentence.match(/[.!?]/g)).toHaveLength(sentence === EMPTY_TAB.progress ? 2 : 1);
  }
  expect(EMPTY_TAB.talents).toBe("The last read from Blizzard's API did not include talents for this character.");
  // The gear is the page's sheet, never a tab.
  expect(html).not.toContain("data-equipment-slot");
});

test("PvP from the profile row shows without any detail read, and the gear is not a tab", () => {
  const html = render(armoryCharacter());
  expect(emptyIds(html)).toEqual(["talents", "stats", "achievements", "reputations", "quests", "history"]);
  expect(html).not.toContain("data-equipment-slot");
  expect(html).toContain("1,234");
});

test("an achievements read with nothing completed says so, not that it was missing", () => {
  const html = render(armoryCharacter({ details: { revision: 1, achievements: { asOf: at, rows: [] }, reputations: { asOf: at, rows: [] } } }));
  expect(html).toContain("None completed when it was read.");
  expect(emptyIds(html)).not.toContain("achievements");
  expect(emptyIds(html)).toContain("reputations");
});

test("play history shows the six ranked counts, an unread one as Not read, then every group with its notes", () => {
  const panel = characterTabs(full, { historyRanks: [{ metric: "fish-caught", rank: 2, of: 40, tied: 3, href: "/armory/rankings/fish-caught?ruleset=2&region=eu" }] })
    .find((t) => t.id === "history")!;
  const html = renderToStaticMarkup(<>{panel.panel}</>);
  for (const text of ["Quests completed", "791", "Fish caught", "1,993", "Dungeons entered", "Character · Consumables", "Bandage used most", "Triage Bandage"]) expect(html, text).toContain(text);
  // No deaths count was read: the headline says so instead of a 0.
  expect(html).toMatch(/Deaths<\/dt><dd[^>]*>(<span[^>]*>)?Not read/);
  expect(html).toContain('href="/armory/rankings/fish-caught?ruleset=2&amp;region=eu"');
  expect(html).toContain("#2 (tied with 3) of 40");
});

test("a character read before play history, or with none to read, has the tab saying it was not read", () => {
  expect(emptyIds(render(partial))).toContain("history");
  const none = armoryCharacter({ details: { revision: 1, playHistory: { asOf: at, groups: [], ranked: {} } } });
  expect(emptyIds(render(none))).toContain("history");
});

test("QA round 2: Progress with kills opens with one line, the rest of how kills are counted folded under a disclosure", () => {
  const catalogue = progressionCatalogue({ entrances: [], encounters: [] });
  const progress = characterTabs(full, { progression: {
    instances: characterProgression(catalogue, [{ instanceMapId: 33, encounterId: 2748, lastKillAt: at }]),
  } }).find((t) => t.id === "progress")!;
  const html = renderToStaticMarkup(<>{progress.panel}</>);
  const fold = html.indexOf("How this is counted");
  expect(fold).toBeGreaterThan(-1);
  expect(html.indexOf("Kills come from linked characters")).toBeLessThan(fold);
  for (const later of ["Lifetime progress counts each boss once", "Not seen open yet means", "raid overview"]) expect(html.indexOf(later)).toBeGreaterThan(fold);
  expect(html.indexOf("How this is counted")).toBeLessThan(html.indexOf("data-progression-instance="));
});

test("QA round 4: with no kill at all Progress is one line, its notes and the instance list closed", () => {
  const progress = characterTabs(full, {}).find((t) => t.id === "progress")!;
  const html = renderToStaticMarkup(<>{progress.panel}</>);
  expect(html).toContain("No boss kills synced yet. Kills come from the Everloot Desktop App.");
  // One paragraph before the disclosures: the notes, then every instance, each behind its own.
  const firstDisclosure = html.indexOf("<details");
  expect(html.slice(0, firstDisclosure).match(/<\/p>/g)).toHaveLength(1);
  expect(html.indexOf("Kills come from linked characters")).toBeGreaterThan(firstDisclosure);
  expect(html).toMatch(/Every dungeon, raid and world boss \(\d+\)/);
  expect(html.indexOf("Every dungeon, raid and world boss")).toBeLessThan(html.indexOf("data-progression-instance="));
});

test("QA round 5: with no data for any instance the folded list names each instance once, with no per-row checklist or no data", () => {
  const html = renderToStaticMarkup(<>{characterTabs(full, {}).find((t) => t.id === "progress")!.panel}</>);
  const list = html.slice(html.indexOf("Every dungeon, raid and world boss"));
  const rows = [...list.matchAll(/data-progression-instance=/g)].length;
  expect(rows).toBeGreaterThan(30);
  for (const repeated of ["Boss checklist", "no data from this character", ">no data<", "availability unavailable"]) expect(list).not.toContain(repeated);
  expect(list).toContain(">Raids<");
  expect(list.match(/>Naxxramas</g)).toHaveLength(1);
});

test("QA round 11: the folded list says why some names are plain text, and only when one is", () => {
  const KEY = "Names without a link have no page yet";
  const panel = (links: Record<number, string>) => renderToStaticMarkup(<>{characterTabs(full, { progression: {
    instances: characterProgression(progressionCatalogue(null), null), links,
  } }).find((t) => t.id === "progress")!.panel}</>);
  const some = panel({ 33: "/database/instances/33-shadowfang-keep" });
  expect(some).toContain(KEY);
  expect(some.indexOf(KEY)).toBeGreaterThan(some.indexOf("Every dungeon, raid and world boss"));
  const ids = [...panel({}).matchAll(/data-progression-instance="(\d+)"/g)].map((m) => Number(m[1]));
  expect(panel(Object.fromEntries(ids.map((id) => [id, `/database/instances/${id}`])))).not.toContain(KEY);
});

test("QA round 4: Progress leaves out the unnamed map and shows Naxxramas once, under Raids", () => {
  const html = renderToStaticMarkup(<>{characterTabs(full, {}).find((t) => t.id === "progress")!.panel}</>);
  expect(html).not.toMatch(/Unnamed [a-z ]+(?:<span[^>]*>|\()?ID 3002\b/);
  expect(html).not.toContain('data-progression-instance="2921"');
  expect(html.match(/>Naxxramas</g)).toHaveLength(1);
  const raids = html.slice(html.indexOf('aria-label="Raids"'));
  expect(raids).toContain('data-progression-instance="533"');
  // A kill recorded on such a map keeps its row.
  const catalogue = progressionCatalogue({ entrances: [], encounters: [] });
  const mograine = catalogue.find((r) => r.id === 2921)!.bosses[0]!.id;
  const kept = renderToStaticMarkup(<>{characterTabs(full, { progression: {
    instances: characterProgression(catalogue, [{ instanceMapId: 2921, encounterId: mograine, lastKillAt: at }]),
  } }).find((t) => t.id === "progress")!.panel}</>);
  expect(kept).toContain('data-progression-instance="2921"');
});
