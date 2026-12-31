import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { withFileLevels } from "@/lib/armory-file-levels";
import { armoryCharacter, PROVEN } from "@/lib/armory.fixture";
import ProgressionMatrix from "@/components/progression/ProgressionMatrix";
import { characterProgression, progressionCatalogue } from "@kb/progression";
import { loadingArt, type SiteAssets } from "@/lib/game-assets";
import { dungeonsAndRaids } from "@/lib/dungeon-clears";
import { CHARACTER_TABS, characterPanel, isCharacterTab } from "./character-tabs";
import { DungeonRaidSlot, HeadNumbers, HowWeCount, RankBadges, SheetSummary } from "./[region]/[slug]/sheet";
import { rankBadges, shownRanks } from "./[region]/[slug]/character-data";
import { CharacterCompletion, ProgressionSummary } from "./[region]/[slug]/tracking";

const at = "2026-11-23T14:40:00.000Z";
type HeadProps = Pick<Parameters<typeof HowWeCount>[0], "character" | "computed"> & { ranks?: Parameters<typeof HeadNumbers>[0]["ranks"] };
/** The head's numbers and the line under them, as the page shows them together. */
const Head = ({ ranks = [], ...props }: HeadProps) => <><HeadNumbers {...props} ranks={ranks} /><HowWeCount {...props} ranks={ranks} lastRead={null} now={0} /></>;
/** A number the notes explain carries this mark. */
const marked = (html: string, metric: string) => new RegExp(`data-head-number="${metric}"(?:(?!data-head-number|</dl>)[\\s\\S])*see How we count`).test(html);
const noKills = { synced: false, summary: null, instances: [] };
/** Blizzard's play history with a boss-kill group, as Kaz Sneaks's read has. */
const history = { asOf: at, ranked: { quests: 988, dungeons: 42 }, groups: [
  { name: "Dungeons & Raids · Boss Kills", rows: [{ id: 1, name: "Baron Rivendare kills (Stratholme)", value: 4 }] },
  { name: "Quests", rows: [{ id: 98, name: "Quests completed", value: 988 }] },
] };
const kaz = armoryCharacter({ details: { revision: 1, playHistory: history, quests: { asOf: at, completed: [1, 2, 3] } } });

test("the two item levels each say what they are: the ranked 17-slot number and Blizzard's own average", () => {
  const facts = renderToStaticMarkup(<Head character={armoryCharacter()} />);
  expect(facts).toMatch(/Item level<\/dt><dd[^>]*>57\.41</);
  expect(facts).toContain("Everloot averages 17 slots. An empty slot counts as 0");
  const summary = renderToStaticMarkup(<SheetSummary character={armoryCharacter()} />);
  expect(summary).toMatch(/Blizzard&#x27;s average item level<\/dt><dd[^>]*>58</);
});

test("a ranked item level and Gear Score computed from the game files' levels are marked, and the notes say so", () => {
  const c = armoryCharacter({ itemLevel: 7, gearScore: 8 });
  const computed = { itemLevel: true, gearScore: true, slots: 15, withheld: false, unchecked: false };
  const facts = renderToStaticMarkup(<><HeadNumbers character={{ ...c, itemLevel: null, gearScore: null }} computed={computed} ranks={[]} />
    <HowWeCount character={c} computed={computed} ranks={[]} lastRead={null} now={0} /></>);
  expect(facts).toMatch(/Item level<\/dt><dd[^>]*>Not read yet</);
  expect(facts).toMatch(/Gear Score<\/dt><dd[^>]*>Not read yet</);
  expect(facts).toContain("Ranked item level and Gear Score are computed on this page from the game files&#x27; item levels");
  expect([marked(facts, "item-level"), marked(facts, "gear-score"), marked(facts, "honorable-kills")]).toEqual([true, true, false]);
  // Only from the slots whose level is known, and it says how many.
  expect(facts).toContain("computed from 15 of 17 slots");
  expect(facts).toContain("not ranked until a read stores them");
  // Stored numbers say nothing of the kind.
  const stored = renderToStaticMarkup(<Head character={c} />);
  expect(stored).not.toContain("computed on this page");
  expect(stored).not.toContain("see How we count");
});

test("a number the page works out is in the gear summary with its slots, never at the top; stored ones stay at the top", () => {
  // 14 of 17 slots known: two worn levels from the game files, three worn items with none.
  const worn = ["HEAD", "NECK", "SHOULDER", "BACK", "CHEST"].map((slot, i) => ({ slot, itemId: 100 + i, name: slot, level: null, quality: "RARE", inventoryType: slot }));
  const c = armoryCharacter({ itemLevel: null, gearScore: null, averageItemLevel: null, details: { revision: 1 }, equipment: worn });
  const view = withFileLevels(c, (id) => (id < 102 ? 60 : null));
  expect(view.computed).toMatchObject({ itemLevel: true, gearScore: true, slots: 14 });
  const head = renderToStaticMarkup(<HeadNumbers character={view.trusted} computed={view.computed} ranks={[]} />);
  expect(head).toMatch(/Item level<\/dt><dd[^>]*>Not read yet</);
  expect(head).toMatch(/Gear Score<\/dt><dd[^>]*>Not read yet</);
  // Nothing else to summarise still shows the two.
  const summary = renderToStaticMarkup(<SheetSummary character={c} view={view} />);
  expect(summary).toMatch(new RegExp(`Item level, computed here</dt><dd[^>]*>${view.character.itemLevel}<`));
  expect(summary).toMatch(new RegExp(`Gear Score, computed here</dt><dd[^>]*>${view.character.gearScore}<`));
  expect(summary).toContain("From 14 of 17 slots, counting the game files&#x27; item level where Blizzard sends none. Not ranked.");

  const stored = armoryCharacter(PROVEN);
  const kept = withFileLevels(stored, () => null);
  expect(renderToStaticMarkup(<HeadNumbers character={kept.trusted} computed={kept.computed} ranks={[]} />)).toMatch(/Item level<\/dt><dd[^>]*>\d/);
  expect(renderToStaticMarkup(<SheetSummary character={stored} view={kept} />)).not.toContain("computed here");
});

test("a stored number the worn gear proves wrong reads Not confirmed at the top, and the notes say why", () => {
  // The fixture's two items cannot give 57.41 or 61.2.
  const c = armoryCharacter(), view = withFileLevels(c, () => null);
  const html = renderToStaticMarkup(<><HeadNumbers character={view.trusted} stored={c} computed={view.computed} ranks={[]} />
    <HowWeCount character={view.character} numbers={{ stored: c, view }} computed={view.computed} ranks={[]} lastRead={null} now={0} /></>);
  expect(html).toMatch(/Item level<\/dt><dd[^>]*>Not confirmed</);
  expect(html).toMatch(/Gear Score<\/dt><dd[^>]*>Not confirmed</);
  expect([marked(html, "item-level"), marked(html, "gear-score")]).toEqual([true, true]);
  expect(html).toContain("Not confirmed: the Item level and the Gear Score stored from an earlier armory read do not fit the gear worn now, so they are not shown.");
  expect(html).not.toContain("57.41");
});

test("How we count says for every character that the game files' level may count", () => {
  expect(renderToStaticMarkup(<Head character={armoryCharacter()} />)).toContain("Where Blizzard sends no item level, the game files&#x27; level may count.");
});

test("an item level of 0 while gear is worn shows a dash, not 0", () => {
  const c = armoryCharacter({ level: 1, itemLevel: 0, averageItemLevel: 0 });
  expect(renderToStaticMarkup(<Head character={c} />)).toMatch(/Item level<\/dt><dd[^>]*><span[^>]*>—</);
  expect(renderToStaticMarkup(<SheetSummary character={c} />)).toMatch(/average item level<\/dt><dd[^>]*><span[^>]*>—</);
});

test("with nothing synced there is no boss-kill line above the tabs: the Progress tab says it once", () => {
  expect(renderToStaticMarkup(<DungeonRaidSlot data={noKills} href="#progress" character={kaz} />)).toBe("");
  // Synced with no kill yet keeps its one line, naming Blizzard's counts when it has them.
  const line = renderToStaticMarkup(<DungeonRaidSlot data={{ ...noKills, synced: true }} href="#progress" character={kaz} />);
  expect(line).toContain("no boss kill is recorded in this character&#x27;s synced history yet");
  expect(line).toContain("Blizzard&#x27;s API lists boss kills in Play history, read 2026-11-23");
});

test("the Progress tab's empty line names its source and says where Blizzard's kills are", () => {
  const html = renderToStaticMarkup(<>{characterPanel(kaz, "progress", {})}</>);
  expect(html).toContain("No boss kills synced yet. Kills come from the Everloot Desktop App.");
  expect(html).toContain("Blizzard&#x27;s API lists boss kills in Play history, read 2026-11-23");
});

test("Play history says it is Blizzard's API, when it was read, and why its quest count can differ", () => {
  const html = renderToStaticMarkup(<>{characterPanel(kaz, "history", {})}</>);
  expect(html).toMatch(/From Blizzard&#x27;s API play history, read (?:<[^>]*>)*2026-11-23/);
  expect(html).toContain("completed-quest list");
});

test("a boss count of one reads 1 boss", () => {
  const instances = characterProgression([
    { id: 1, name: "One Room", group: "Dungeons", typeKnown: true, unconfirmed: false, bosses: [{ id: 9, name: "Ogre" }], availability: "open" },
  ], null);
  const html = renderToStaticMarkup(<ProgressionMatrix instances={instances} />);
  expect(html).toContain("1 boss<");
  expect(html).not.toContain("1 bosses");
});

test("below level 10 the Talents tab says there are no talent points yet", () => {
  const html = renderToStaticMarkup(<>{characterPanel(armoryCharacter({ level: 1 }), "talents", {})}</>);
  expect(html).toContain("No talent points before level 10.");
  expect(html).not.toContain("did not include talents");
});

test("there is no Professions tab: its bars live in the overview above the gear, and an old tab address opens the default", () => {
  expect(CHARACTER_TABS.map(([id]) => id)).not.toContain("professions");
  expect(isCharacterTab("professions")).toBe(false);
});

test("a zero count gets no rank: no badge, no PvP rank and no play-history rank for 0", () => {
  const c = armoryCharacter({ honorableKills: 0, details: { revision: 1, playHistory: { ...history, ranked: { quests: 988, deaths: 0 } } } });
  const ranks = [
    { metric: "item_level" as const, rank: 6, of: 20 }, { metric: "honorable_kills" as const, rank: 5705, of: 24403 },
    { metric: "quests_completed" as const, rank: 90, of: 15620 }, { metric: "total_deaths" as const, rank: 4159, of: 15037 },
  ];
  expect(rankBadges(c, ranks).map((b) => b.label)).toEqual(["EU Normal · Item level #6 of 20"]);
  expect(shownRanks(c, ranks).map((r) => r.metric)).toEqual(["item_level", "quests_completed"]);
});

test("reputations are ordered by standing, Exalted first, then by name", () => {
  const c = armoryCharacter({ details: { revision: 1, reputations: { asOf: at, rows: [
    { id: 1, name: "Zandalar Tribe", standing: "Friendly", tier: 4 },
    { id: 2, name: "Orgrimmar", standing: "Exalted", tier: 7 },
    { id: 3, name: "Darkspear Trolls", standing: "Friendly", tier: 4 },
  ] } } });
  const html = renderToStaticMarkup(<>{characterPanel(c, "reputations", {})}</>);
  const order = ["Orgrimmar", "Darkspear Trolls", "Zandalar Tribe"].map((n) => html.indexOf(n));
  expect(order).toEqual([...order].sort((a, b) => a - b));
});

test("the rank strip compares against the dated placement on the same board", () => {
  const c = armoryCharacter();
  const ranks = [{ metric: "item_level" as const, rank: 6, of: 20 }];
  const badges = rankBadges(c, ranks, [
    { metric: "item_level", position: 8, population: 16, captured_on: "2026-12-02" },
    { metric: "honorable_kills", position: 1, population: 16, captured_on: "2026-12-02" },
  ]);
  const html = renderToStaticMarkup(<RankBadges ranks={badges} />);
  expect(html).toContain('Up 2 since <time dateTime="2026-12-02">2026-12-02</time>');
  expect(html).toContain("Item level #6 of 20");
  expect(html).not.toContain("Honorable kills");
});

test("a public history with no kills shows zero dungeons and holds back an incomplete raid checklist", () => {
  const emptyHistory = { synced: true, summary: { cleared: 0, total: 5 }, instances: [] };
  const afterOpening = new Date("2026-12-10T12:00:00Z");
  const out = renderToStaticMarkup(<ProgressionSummary data={emptyHistory} instances={[]} now={afterOpening} />);
  expect(out).toMatch(/Dungeons cleared <span[^>]*>0 \/ 5/);
  expect(out).toMatch(/Current-tier raids <span[^>]*>Not tracked yet</);
  expect(out).toContain("Boss list unverified");
  // No checklist to count against: the label says so, where it used to show a bare dash that read like a score.
  const untracked = renderToStaticMarkup(<ProgressionSummary data={{ ...emptyHistory, summary: null }} instances={[]} now={afterOpening} />);
  expect(untracked).toMatch(/Dungeons cleared <span[^>]*>Not tracked yet</);
  expect(untracked).not.toContain("— /");
});

test("Completionist shows distinct collection counts and a recorded final attunement quest", () => {
  const character = armoryCharacter({ faction: "Horde", details: {
    revision: 1, quests: { asOf: at, completed: [6602] },
    playHistory: { ...history, collections: { mounts: 3, pets: 6 } },
  } });
  const out = renderToStaticMarkup(<CharacterCompletion character={character} />);
  expect(out).toMatch(/Mounts listed<\/span><span[^>]*>3</);
  expect(out).toMatch(/Pet species listed<\/span><span[^>]*>6</);
  expect(out).toContain("Final quest recorded");
  expect(out).toContain('href="#attunements"');
});

test("the Attunements tab shows faction quest evidence and a separate inventory reminder", () => {
  const c = armoryCharacter({ faction: "Horde", details: { revision: 1, quests: { asOf: at, completed: [6602] } } });
  const html = renderToStaticMarkup(<>{characterPanel(c, "attunements", {})}</>);
  expect(html).toContain("Final quest recorded");
  expect(html).toContain('href="/database/quests/6602"');
  expect(html).not.toContain('href="/database/quests/6502"');
  expect(html).toContain("Bring the");
  expect(html).toContain("Drakefire Amulet");
  expect(html).toContain('href="/news/wow-forever-raids-dec-9-onyxia-attunement"');
  expect(html).toContain("Tracked quest progress");
  expect(html).toContain("Quest prerequisites unverified.");
  expect(html).toContain(`dateTime="${at}"`);
});

test("the Attunements tab keeps announced raids visible with unverified requirements and missing quest evidence", () => {
  const html = renderToStaticMarkup(<>{characterPanel(armoryCharacter(), "attunements", {})}</>);
  expect(html).toContain("Barrow Deeps");
  expect(html).toContain("Hyjal Summit");
  expect(html).toContain("Entry requirements unverified");
  expect(html).toContain("Quest progress unavailable");
});

test("progression cards use the small released map art and keep held-back artwork out", () => {
  const thumbnail = (mapId: number, heldBack: boolean) => ({
    mapId, name: "Loading screen", kind: "dungeon" as const, heldBack,
    url: `https://assets.everloot.app/loading/${mapId}.webp`, width: 1600,
    small: { url: `https://assets.everloot.app/loading/${mapId}-small.webp`, width: 640 },
  });
  const assets: Pick<SiteAssets, "loadingScreens"> = { loadingScreens: new Map([[33, thumbnail(33, false)], [249, thumbnail(249, true)]]) };
  const instances = characterProgression(progressionCatalogue(null), null);
  const html = renderToStaticMarkup(<ProgressionSummary data={{ synced: true, summary: { cleared: 0, total: 5 }, instances: [] }} instances={instances} now={new Date("2026-12-03")} thumbnailFor={(id) => {
    const art = loadingArt(assets, id);
    return art?.small?.url ?? art?.url;
  }} />);
  expect(html).toMatch(/role="tablist"[^>]*aria-label="Progression type"/);
  expect(html).toContain("33-small.webp");
  expect(html).toContain("Art © Blizzard Entertainment");
  expect(html).not.toContain("Loading art");
  expect(html).not.toContain("249-small.webp");
  expect(html).toContain("Shadowfang Keep");
  expect(html).toContain("Boss checklist");
});

test("with no public kill history Progression is one line that claims no zero, with a link to the full list", () => {
  const html = renderToStaticMarkup(<ProgressionSummary data={noKills} instances={[]} now={new Date("2026-12-20")} />);
  expect(html).toContain("No public kill history.");
  expect(html).toContain('href="#progress"');
  expect(html).not.toMatch(/<li|<img|role="tab"|0 \/ /);
});

test("a synced dungeon card shows partial boss progress and its recorded dates", () => {
  const catalogue = progressionCatalogue(null);
  const shadowfang = catalogue.find((instance) => instance.id === 33)!;
  const kills = shadowfang.bosses.slice(0, 4).map(({ id }) => ({
    instanceMapId: 33, encounterId: id, firstKillAt: "2026-12-01T15:00:00Z", lastKillAt: "2026-12-02T15:00:00Z", killCount: 2,
  }));
  const instances = characterProgression(catalogue, kills);
  const data = dungeonsAndRaids(instances, kills, {});
  const html = renderToStaticMarkup(<ProgressionSummary data={data} instances={instances} now={new Date("2026-12-03")} />);
  expect(html).toMatch(/>4 \/ 8<\/span> bosses defeated/);
  expect(html).toContain('aria-label="Shadowfang Keep bosses defeated"');
  expect(html).toContain('First <time dateTime="2026-12-01">2026-12-01</time>');
  expect(html).toContain('Latest <time dateTime="2026-12-02">2026-12-02</time>');
  expect(html).toContain("No kill recorded");
});

test("QA round 2: an empty item level and a Gear Score of 0 both read as a dash, never 0", () => {
  const worn = renderToStaticMarkup(<Head character={armoryCharacter({ level: 1, itemLevel: 0, gearScore: 0 })} />);
  expect(worn).toMatch(/Gear Score<\/dt><dd[^>]*>(?:<span[^>]*>)?—</);
  expect(worn).not.toMatch(/Gear Score<\/dt><dd[^>]*>0</);
  const bare = renderToStaticMarkup(<Head character={armoryCharacter({ level: 1, itemLevel: 0, gearScore: 0, equipment: [] })} />);
  expect(bare).toMatch(/Item level<\/dt><dd[^>]*>(?:<span[^>]*>)?—</);
  expect(bare).toMatch(/Gear Score<\/dt><dd[^>]*>(?:<span[^>]*>)?—</);
});

test("QA round 4: Gear Score on the character page says it is Everloot's weighted item level", () => {
  const facts = renderToStaticMarkup(<Head character={armoryCharacter()} />);
  expect(facts).toContain("Gear Score is Everloot&#x27;s weighted item level: each item level weighted by its slot&#x27;s stat budget. Not the GearScore addon&#x27;s number.");
});

test("with too few known item levels the page shows no ranked item level or Gear Score, and says why", () => {
  const c = armoryCharacter({ itemLevel: null, gearScore: null });
  const facts = renderToStaticMarkup(<Head character={c} computed={{ itemLevel: false, gearScore: false, slots: 3, withheld: true, unchecked: false }} />);
  // The top says it plainly and marks it; How we count gives the reason.
  expect(facts).toMatch(/Item level<\/dt><dd[^>]*>Not read yet<span aria-hidden="true"[^>]*>\*</);
  expect(facts).toMatch(/Gear Score<\/dt><dd[^>]*>Not read yet<span aria-hidden="true"[^>]*>\*</);
  expect([marked(facts, "item-level"), marked(facts, "gear-score")]).toEqual([true, true]);
  expect(facts).toContain("Item levels are known for 3 of 17 slots");
  expect(facts).not.toContain("computed on this page");
});

// QA round 14: set pieces worn are counted against the set the game files list, and an equal Gear Score says why.
test("QA round 14: the gear names each item set worn with its pieces, 3/8, linked to the set's page", async () => {
  const { Equipment } = await import("./profile");
  const piece = (slot: string, itemId: number) => ({ slot, itemId, name: `Piece ${itemId}`, level: 66, quality: "EPIC", inventoryType: slot });
  const c = armoryCharacter({ equipment: [piece("HEAD", 16846), piece("CHEST", 16845), piece("LEGS", 16847), piece("NECK", 1)] });
  const gear = renderToStaticMarkup(<Equipment character={c} tips={new Map()} setNames={(id) => (id === 206 ? "Hunter Set Name" : undefined)} />);
  expect(gear).toMatch(/data-item-sets[^>]*>(?:\s|<[^>]*>)*Sets:(?:\s|<[^>]*>)*<a [^>]*href="\/database\/item-sets\/206"[^>]*>Hunter Set Name<\/a>(?:\s|<[^>]*>)*3\/8/);
  // Without set names (another page's gear), no line.
  expect(renderToStaticMarkup(<Equipment character={c} tips={new Map()} />)).not.toContain("data-item-sets");
});

test("QA round 14: a Gear Score equal to the ranked item level says why the two match", () => {
  const same = renderToStaticMarkup(<Head character={armoryCharacter({ itemLevel: 63, gearScore: 63 })} />);
  expect(same).toContain("Gear Score weighs the same 17 item levels by each slot&#x27;s stat budget, so it matches the ranked item level when the gear&#x27;s levels are close.");
  const apart = renderToStaticMarkup(<Head character={armoryCharacter({ itemLevel: 60, gearScore: 63 })} />);
  expect(apart).not.toContain("so it matches");
});

test("no rank by a stored number the worn gear proves wrong; the other ranks stay", () => {
  // Issue #2184: one known item of 66 out of a full kit was stored as floor(66 / 17) = 3.
  const slots = ["NECK", "SHOULDER", "BACK", "CHEST", "WRIST", "HANDS", "WAIST", "LEGS", "FEET"];
  const c = armoryCharacter({ itemLevel: 3, gearScore: 6, equipment: [armoryCharacter().equipment[0]!, ...slots.map((slot, i) => ({ slot, itemId: 5000 + i, name: slot, level: null, quality: "RARE", inventoryType: slot }))] });
  const ranks = [
    { metric: "item_level" as const, rank: 6, of: 20 }, { metric: "gear_score" as const, rank: 7, of: 20 }, { metric: "honorable_kills" as const, rank: 5, of: 20 },
  ];
  // Nine unknown items at level 1 at least: (66 + 9) / 17 is 4, so 3 is wrong. The least Gear Score is 6, so 6 stays.
  const labels = (stored: typeof c) => rankBadges(withFileLevels(stored, () => null).trusted, ranks).map((b) => b.label);
  expect(labels(c)).toEqual(["EU Normal · Gear Score #7 of 20", "EU Normal · Honorable kills #5 of 20"]);
  expect(labels({ ...c, itemLevel: 4 })).toContain("EU Normal · Item level #6 of 20");
  // A number the worn gear could not confirm stays, and the page is marked where it stands; the notes behind the mark say why.
  const kept = withFileLevels({ ...c, itemLevel: 4 }, () => null);
  const facts = renderToStaticMarkup(<Head character={kept.character} computed={kept.computed} />);
  expect(facts).toMatch(/Item level<\/dt><dd[^>]*>4</);
  expect(marked(facts, "item-level")).toBe(true);
  expect(facts).toContain("Ranked item level and Gear Score are from an earlier armory read and could not be checked against the gear worn now: item levels are known for 8 of 17 slots.");
});

test("a stored number that counts game-file levels kept by a refresh is marked, and the notes say so", () => {
  const equipment = armoryCharacter().equipment.map((i, k) => (k ? i : { ...i, levelFromFiles: true as const }));
  const view = withFileLevels(armoryCharacter({ itemLevel: 7, gearScore: 8, equipment }), () => null);
  const facts = renderToStaticMarkup(<Head character={view.character} computed={view.computed} />);
  expect(marked(facts, "item-level")).toBe(true);
  expect(facts).toContain("Ranked item level and Gear Score count the game files&#x27; item level for 1 worn item, as Blizzard&#x27;s armory no longer sends it.");
});

test("the head shows three numbers with their ranks, linked, in the words of the boards", () => {
  const c = armoryCharacter({ itemLevel: 71, gearScore: 72, honorableKills: 104211 });
  const ranks = rankBadges(c, [
    { metric: "item_level" as const, rank: 139, of: 20943, tied: 9 }, { metric: "gear_score" as const, rank: 146, of: 20943 }, { metric: "honorable_kills" as const, rank: 1, of: 20943 },
  ], [{ metric: "item_level", position: 8, population: 16, captured_on: "2026-12-02" }]);
  const html = renderToStaticMarkup(<HeadNumbers character={c} ranks={ranks} />);
  expect([...html.matchAll(/data-head-number="([^"]+)"/g)].map((m) => m[1])).toEqual(["item-level", "gear-score", "honorable-kills"]);
  // The long label is whole: the tie, the population and the top share. rankBadges gives the boards the same text.
  for (const rank of ranks) expect(html).toContain(`</span>${rank.rank}</a>`);
  expect(ranks[0]!.rank).toBe("#139 (tied with 9) of 20,943 · top 0.8%");
  expect(ranks[0]!.label).toBe(`${ranks[0]!.scope} · Item level ${ranks[0]!.rank}`);
  expect(html).toContain('href="/armory/rankings/item-level?ruleset=2&amp;region=eu"');
  expect(html).toContain("Down 131");
  expect(html).toContain('<time dateTime="2026-12-02">2026-12-02</time>');
});

test("a number no read has brought says Not read yet, without a rank, a mark or an estimate", () => {
  const html = renderToStaticMarkup(<Head character={armoryCharacter({ itemLevel: null, gearScore: null, averageItemLevel: null, honorableKills: null })} />);
  expect(html.match(/>Not read yet</g)).toHaveLength(3);
  expect(html).not.toContain("data-head-rank");
  expect(html).not.toContain("see How we count");
});

test("the line under the numbers names the source and the read date, and keeps its notes closed", () => {
  const html = renderToStaticMarkup(<HowWeCount character={armoryCharacter()} ranks={[]} lastRead="2026-11-09T10:00:00.000Z" now={Date.parse("2026-11-12T11:00:00Z")} />);
  expect(html).toMatch(/^<details data-how-we-count="true"(?![^>]*\sopen)/);
  const line = [...html.slice(0, html.indexOf("</summary>")).matchAll(/>([^<]*)/g)].map((m) => m[1]).join("");
  for (const text of ["Blizzard&#x27;s API", "Nov 9, 2026", "3 days ago", "How we count"]) expect(line).toContain(text);
});
