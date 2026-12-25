import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

const store = vi.hoisted(() => ({ loadCompletion: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  // The sitemap reads the census for the ranking pages and answers nothing while it is unreachable: readable and empty here.
  uploadStore: { loadCompletion: store.loadCompletion, loadCensus: async () => ({ rows: [], dataAsOf: null, unreachable: false }) },
}));
// The game-file base the lists start from: unreadable (null, the wrapper throws) unless a test sets it, so the cases below
// keep testing the rollup alone. An empty list is a file that was read and holds nothing.
const game = vi.hoisted(() => ({
  factions: null as { id: number; name: string; shown: boolean; parentId?: number }[] | null,
  titles: null as { id: number; name: string }[] | null,
  questLines: null as { id: number; name: string; questIds: number[] }[] | null,
  achievements: null as Record<string, { title: string; points: number; criteria: unknown[]; statistic?: true; description?: string }> | null,
}));
const file = <T,>(v: T | null): T => { if (v === null) throw new Error("game file unreadable"); return v; };
vi.mock("@/data/game-data/client-factions", () => ({ get CLIENT_FACTIONS() { return { factions: file(game.factions) }; } }));
vi.mock("@/data/game-data/client-titles", () => ({ get CLIENT_TITLES() { return { titles: file(game.titles) }; } }));
vi.mock("@/data/game-data/client-quest-lines", () => ({ get CLIENT_QUEST_LINES() { return { questLines: file(game.questLines) }; } }));
vi.mock("@/data/game-data/client-achievements", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/data/game-data/client-achievements")>();
  return { get CLIENT_ACHIEVEMENTS() { return { ...real.CLIENT_ACHIEVEMENTS, achievements: file(game.achievements) }; } };
});
vi.mock("next/link", () => ({ default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a> }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (to: string) => { throw new Error(`REDIRECT ${to}`); },
}));
// The faction page asks the lore archive for its name; no release is open here, so the page shows no lore block.
vi.mock("@/lib/release", () => ({ getRelease: () => null }));
const world = vi.hoisted(() => ({ facts: { npcs: [] as Record<string, unknown>[], quests: [] as Record<string, unknown>[], vendors: [], unreachable: false } }));
vi.mock("@/lib/rollup-compute", () => ({
  loadItemFacts: async () => ({ rates: [], names: [], npcs: [], unreachable: false }),
  loadWorldFacts: async () => world.facts,
  loadInstanceFacts: async () => ({ entrances: [], encounters: [], sightings: [], unreachable: false, dataAsOf: null }),
}));
vi.mock("@/lib/names", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/names")>()),
  loadNames: async () => ({ items: new Map(), npcs: new Map(), quests: questNames.reported, objects: new Map() }),
  objectNames: () => new Map(),
}));
vi.mock("@/lib/objects", () => ({ loadObjectFacts: async () => ({ rates: [], measuredZeros: [], names: [], unreachable: false }) }));

const questNames = vi.hoisted(() => ({ reported: new Map<number, string>(), wiki: new Map<number, { name: string }>() }));
vi.mock("@/lib/game-assets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/game-assets")>()),
  loadQuestNames: async () => ({ names: questNames.wiki }),
}));

import AchievementList, { generateMetadata as achievementListMetadata } from "./achievements/page";
import AchievementPage, { generateMetadata as achievementMetadata } from "./achievements/[id]/page";
import FactionList, { generateMetadata as factionListMetadata } from "./factions/page";
import FactionPage, { generateMetadata as factionMetadata } from "./factions/[id]/page";
import TitleList, { generateMetadata as titleListMetadata } from "./titles/page";
import TitlePage, { generateMetadata as titleMetadata } from "./titles/[id]/page";
import ChainList, { generateMetadata as chainListMetadata } from "./quest-chains/page";
import ChainPage, { generateMetadata as chainMetadata } from "./quest-chains/[id]/page";
import sitemap from "@/lib/site-sitemap";
import { loadCatalog } from "@/lib/completion-lists";
import { siteSearch } from "@/lib/site-search";
import { emptyCompletion, foldCompletion } from "@kb/completion-rollup";

const at = "2026-10-19T00:00:00Z";
let seq = 0;
const row = (installId: string, fields: Record<string, unknown>) => ({ installId, eventId: `e:${++seq}`, capturedAt: at, ...fields });
/** The same row from `n` distinct installs, each its own reporter. */
const from = (n: number, fields: Record<string, unknown>) => ["one", "two", "three", "four"].slice(0, n).map((id) => row(`reporter-${id}`, fields));
const ach = (id: number, name: string, category: string, points: number, criteriaCount: number) =>
  ({ kind: "achievement_catalog", achievementId: id, name, categoryId: 2, category, points, criteriaCount, criteria: criteriaCount > 0 ? [{ text: "Secret criterion text", required: 1 }] : [] });
const rep = (id: number, name: string, header?: string) => ({ kind: "reputation_catalog", factionId: id, name, ...(header ? { header } : {}) });

const rollup = (rows: Record<string, unknown>[]) => foldCompletion(emptyCompletion(), [{ records: rows, grants: [] }]);
const serve = (rows: Record<string, unknown>[]) => store.loadCompletion.mockResolvedValue({ state: rollup(rows), dataAsOf: "2026-10-19T06:30:00.000Z" });

const html = async (el: Promise<ReactNode>) => renderToStaticMarkup(await el);
const search = (s: Record<string, string> = {}) => ({ searchParams: Promise.resolve(s) });
const page = (id: string) => ({ params: Promise.resolve({ id }) });
/** The names linked in the table body, in order. */
const linked = (out: string, kind: string) => [...(out.split("<tbody>")[1] ?? "").matchAll(new RegExp(`href="/database/${kind}/([^"]+)"`, "g"))].map((m) => m[1]);

const rows = [
  ...from(3, ach(4, "Ten Quests", "Quests", 5, 10)),
  ...from(3, ach(9, "Explore Elwynn Forest", "Exploration", 10, 4)),
  ...from(3, ach(2, "Level 10", "General", 10, 0)),
  ...from(2, ach(20, "Only Two Saw This", "General", 5, 1)),
  // Three reporters, three different versions: no version has three backers.
  ...["one", "two", "three"].map((id, i) => row(`reporter-${id}`, ach(30, "Disputed", "General", 5 + i, 1))),
  // Two agree, one differs: still short of three.
  ...from(2, ach(31, "Split Vote", "General", 5, 1)),
  row("reporter-three", ach(31, "Split Vote", "General", 15, 1)),
  ...from(3, { kind: "title_catalog", titleId: 4, name: "Private" }),
  ...from(3, { kind: "title_catalog", titleId: 5, name: "Corporal" }),
  ...from(2, { kind: "title_catalog", titleId: 6, name: "Only Two Titles" }),
  ...["one", "two", "three"].map((id, i) => row(`reporter-${id}`, { kind: "title_catalog", titleId: 7, name: `Split ${i}` })),
  ...from(3, { kind: "quest_chain_catalog", questLineId: 900, name: "The Defias", questIds: [7, 8, 9] }),
  ...from(3, { kind: "quest_chain_catalog", questLineId: 901, name: "Long Road", questIds: [1, 2], truncated: true }),
  ...from(2, { kind: "quest_chain_catalog", questLineId: 902, name: "Two Chain", questIds: [3] }),
  ...from(3, rep(69, "Darnassus", "Alliance")),
  ...from(3, rep(76, "Orgrimmar", "Horde")),
  ...from(3, rep(529, "Argent Dawn")),
  ...from(2, rep(72, "Stormwind", "Alliance")),
  ...["one", "two", "three"].map((id, i) => row(`reporter-${id}`, rep(81, `Thunder Bluff ${i}`, "Horde"))),
];

beforeEach(() => {
  store.loadCompletion.mockReset();
  serve(rows);
  game.factions = null; game.titles = null; game.questLines = null; game.achievements = null;
  world.facts = { npcs: [], quests: [], vendors: [], unreachable: false };
});

/** The table row that links `href`. */
const rowOf = (out: string, href: string) => out.split("<tr").find((r) => r.includes(`href="${href}"`)) ?? "";

test("factions list shows base entries unconfirmed when the rollup is null", async () => {
  game.factions = [{ id: 72, name: "Stormwind", shown: true }, { id: 1, name: "Hidden Header", shown: false }];
  store.loadCompletion.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  const out = await html(FactionList(search()));
  expect(linked(out, "factions")).toEqual(["72-stormwind"]);
  // The rollup was not read: nothing is known about confirmation, so it is never called unconfirmed.
  expect(out).not.toContain(">Unrecorded<");
  expect(out).not.toContain("Unconfirmed");
  expect(out).toContain("data-confirmations-unread");
  expect(out).toContain("Player confirmations could not be read");
  expect(out).toContain("Factions in the game files: 1");
  expect(out).not.toContain("Hidden Header");
  expect(out).not.toContain("data-empty-state");
  expect(out).not.toContain("unreachable");
});

test("profession specialisations are grouped apart from the reputations, under their own heading", async () => {
  game.factions = [
    { id: 72, name: "Stormwind", shown: true }, { id: 46, name: "Blacksmithing - Armorsmithing", shown: true },
    { id: 551, name: "Engineering - Gnome", shown: true }, { id: 549, name: "Leatherworking - Tribal", shown: true },
  ];
  store.loadCompletion.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  const out = await html(FactionList(search()));
  // The reputation table: Stormwind alone, and its count says so.
  const table = out.split("data-specialisations")[0]!;
  expect(linked(table, "factions")).toEqual(["72-stormwind"]);
  expect(table).toContain("Factions in the game files: 1");
  const specs = out.split("data-specialisations")[1] ?? "";
  expect(specs).toContain(">Profession specialisations<");
  for (const slug of ["46-blacksmithing-armorsmithing", "549-leatherworking-tribal", "551-engineering-gnome"]) expect(specs, slug).toContain(`href="/database/factions/${slug}"`);
  // A search for one finds it in its group.
  const found = await html(FactionList(search({ q: "gnome" })));
  expect(found.split("data-specialisations")[1]).toContain('href="/database/factions/551-engineering-gnome"');
});

test("the factions and the specialisations each say how they stand, by their own rows alone", async () => {
  const GNOME = { id: 551, name: "Engineering - Gnome", shown: true }, GOBLIN = { id: 550, name: "Engineering - Goblin", shown: true };
  game.factions = [{ id: 72, name: "Stormwind", shown: true }, { id: 47, name: "Ironforge", shown: true }, GNOME, GOBLIN];
  const reported = (...rows: Record<string, unknown>[]) => store.loadCompletion.mockResolvedValue({ state: rollup(rows), dataAsOf: at, unreachable: false });
  const halves = async (q: Record<string, string> = {}) => (await html(FactionList(search(q)))).split("data-specialisations") as [string, string];
  const NONE = "comes from the game files and is unconfirmed", EVERY = "here is confirmed";
  const mark = 'data-badge="files"';

  // Every faction confirmed, no specialisation: the table says all, its section says none, no row repeats it.
  reported(...from(3, rep(72, "Stormwind")), ...from(3, rep(47, "Ironforge")));
  let [table, specs] = await halves();
  expect(table).toContain(`Every faction ${EVERY}`);
  expect(specs).toContain(`Every specialisation here ${NONE}`);
  expect(specs.split("<ul")[1]).not.toContain(mark);

  // The other way round.
  reported(...from(3, rep(551, "Engineering - Gnome")), ...from(3, rep(550, "Engineering - Goblin")));
  [table, specs] = await halves();
  expect(table).toContain(`Every faction here ${NONE}`);
  expect(specs).toContain(`Every specialisation ${EVERY}`);

  // One specialisation of two: no line for the section, a mark on the other one, a filter changing neither.
  reported(...from(3, rep(551, "Engineering - Gnome")));
  for (const q of [undefined, { q: "goblin" }]) {
    [table, specs] = await halves(q);
    expect(specs).not.toMatch(/Every specialisation/);
    expect(specs.split('href="/database/factions/550-engineering-goblin"')[1]!.split("</li>")[0]).toContain(mark);
  }
  expect((await halves())[1].split('href="/database/factions/551-engineering-gnome"')[1]!.split("</li>")[0]).not.toContain(mark);
});

test("profession specialisations group by their profession, each group and its names in name order", async () => {
  game.factions = [
    { id: 551, name: "Engineering - Gnome", shown: true }, { id: 549, name: "Leatherworking - Tribal", shown: true },
    { id: 46, name: "Blacksmithing - Weaponsmithing", shown: true }, { id: 550, name: "Engineering - Goblin", shown: true },
    { id: 548, name: "Leatherworking - Elemental", shown: true }, { id: 47, name: "Blacksmithing - Armorsmithing", shown: true },
  ];
  store.loadCompletion.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  const specs = (await html(FactionList(search()))).split("data-specialisations")[1] ?? "";
  expect([...specs.matchAll(/<h3[^>]*>([^<]+)<\/h3>/g)].map((m) => m[1])).toEqual(["Blacksmithing", "Engineering", "Leatherworking"]);
  expect([...specs.matchAll(/href="\/database\/factions\/([^"]+)"/g)].map((m) => m[1])).toEqual([
    "47-blacksmithing-armorsmithing", "46-blacksmithing-weaponsmithing", "551-engineering-gnome", "550-engineering-goblin",
    "548-leatherworking-elemental", "549-leatherworking-tribal",
  ]);
  // Under its heading a name drops the repeated profession; the full name stays as the hover title and for screen readers.
  const armour = specs.split('href="/database/factions/47-blacksmithing-armorsmithing"')[1]!.split("</a>")[0]!;
  expect(armour).toContain('title="Blacksmithing - Armorsmithing"');
  expect(armour).toMatch(/<span aria-hidden="true">Armorsmithing<\/span><span class="sr-only">Blacksmithing - Armorsmithing<\/span>/);
});

/** The English game file's rows for the four factions below, and the two headings players see them under. */
const FACTION_FILE = [
  { id: 69, name: "Darnassus", shown: true }, { id: 72, name: "Stormwind", shown: true }, { id: 76, name: "Orgrimmar", shown: true },
  { id: 529, name: "Argent Dawn", shown: true }, { id: 469, name: "Alliance", shown: false }, { id: 67, name: "Horde", shown: false },
];

test("an agreed faction shows as confirmed and keeps the rollup's header", async () => {
  game.factions = FACTION_FILE;
  const out = await html(FactionList(search()));
  expect(linked(out, "factions")).toEqual(["529-argent-dawn", "69-darnassus", "76-orgrimmar", "72-stormwind"]);
  const agreed = rowOf(out, "/database/factions/69-darnassus");
  expect(out).toContain(">Confirmed</span></th>");
  expect(agreed).toContain(">Confirmed<");
  expect(agreed).toContain(">Alliance<");
  expect(agreed).not.toContain("Unconfirmed");
  expect(rowOf(out, "/database/factions/72-stormwind")).toContain(">Unconfirmed<");
  // With the rollup read, files and players are counted apart and no notice shows.
  expect(out).toContain("Factions in the game files or reported by players: 4, 3 confirmed by players");
  expect(out).not.toContain("data-confirmations-unread");
  expect(out).not.toContain("three players reported:");
});

test("a faction's name wears its side's colour; unconfirmed rows carry the hollow diamond", async () => {
  game.factions = FACTION_FILE;
  const out = await html(FactionList(search()));
  expect(rowOf(out, "/database/factions/69-darnassus")).toMatch(/class="[^"]*text-faction-alliance[^"]*">Darnassus</);
  expect(rowOf(out, "/database/factions/76-orgrimmar")).toMatch(/class="[^"]*text-faction-horde[^"]*">Orgrimmar</);
  const neutral = rowOf(out, "/database/factions/529-argent-dawn");
  expect(neutral).toMatch(/class="[^"]*text-fg[^"]*">Argent Dawn</);
  expect(neutral).not.toContain("text-faction-");
  expect(rowOf(out, "/database/factions/72-stormwind")).toContain('data-badge="files"');
});

test("titles, quest chains and achievements list from the base too; statistics stay out", async () => {
  game.titles = [{ id: 7, name: "%s, Champion" }];
  game.questLines = [{ id: 1, name: "The Missing Diplomat", questIds: [11, 10] }];
  game.achievements = { "50": { title: "Loremaster", points: 10, criteria: [{}, {}] }, "51": { title: "Kills", points: 0, criteria: [], statistic: true } };
  store.loadCompletion.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  const titles = await html(TitleList(search()));
  expect(titles).not.toContain(">Unrecorded<");
  expect(titles).toContain("Player confirmations could not be read");
  expect(titles).toContain("Titles in the game files: 1");
  const chains = await html(ChainList(search()));
  expect(linked(chains, "quest-chains")).toEqual(["1-the-missing-diplomat"]);
  expect(chains).toContain(">2<");
  expect(chains).toContain("Quest chains in the game files: 1");
  const achievements = await html(AchievementList(search()));
  expect(linked(achievements, "achievements")).toEqual(["50-loremaster"]);
  expect(achievements).not.toContain("Kills");
  expect(achievements).toContain("Achievements in the game files: 1");
  // No list says Unconfirmed while the rollup is unread, and each one says why the column is unrecorded.
  for (const out of [titles, chains, achievements]) {
    expect(out).not.toContain("Unconfirmed");
    expect(out).toContain("Player confirmations could not be read");
  }
});

test("the list captions and descriptions keep the game files and the players apart", async () => {
  game.titles = [{ id: 7, name: "%s, Champion" }];
  game.questLines = [{ id: 1, name: "The Missing Diplomat", questIds: [11, 10] }];
  game.achievements = { "50": { title: "Loremaster", points: 10, criteria: [{}, {}] } };
  game.factions = [{ id: 72, name: "Stormwind", shown: true }];
  for (const [el, caption] of [
    [AchievementList(search()), "Achievements in the game files or reported by players: 4, 3 confirmed by players"],
    [TitleList(search()), "Titles in the game files or reported by players: 3, 2 confirmed by players"],
    [ChainList(search()), "Quest chains in the game files or reported by players: 3, 2 confirmed by players"],
    [FactionList(search()), "Factions in the game files or reported by players: 4, 3 confirmed by players"],
  ] as const) {
    const out = await html(el);
    expect(out).toContain(caption);
    expect(out).not.toMatch(/three players reported:/);
  }
  const description = (await achievementListMetadata({ searchParams: Promise.resolve({}) })).description!;
  expect(description).toContain("From the game files; confirmed once three installs report each the same way.");
  expect(description).not.toContain("is listed once three installs");
  for (const meta of [factionListMetadata, titleListMetadata, chainListMetadata]) {
    expect((await meta({ searchParams: Promise.resolve({}) })).description).toContain("From the game files; confirmed once three installs");
  }
});

test("the achievement list shows what three reporters agree on and hides the rest", async () => {
  const out = await html(AchievementList(search()));
  expect(linked(out, "achievements")).toEqual(["9-explore-elwynn-forest", "2-level-10", "4-ten-quests"]);
  expect(out).toContain(">Exploration<");
  for (const hidden of ["Only Two Saw This", "Disputed", "Split Vote"]) expect(out).not.toContain(hidden);
  // Criteria wording is for the entry's own page, never the list.
  expect(out).not.toContain("Secret criterion text");
  for (const col of ["Name", "Category", "Points", "Criteria", "ID"]) expect(out).toContain(`>${col}`);
});

test("the faction list leaves out the Header column when no row has one", async () => {
  game.factions = [{ id: 72, name: "Stormwind", shown: true }];
  store.loadCompletion.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  const out = await html(FactionList(search()));
  expect(out).not.toMatch(/<th[^>]*>(?:<[^>]*>)*Header</);
  expect(out).toMatch(/<th[^>]*>(?:<[^>]*>)*Name</);
});

test("the title list leaves out the Kind column when no title says prefix or suffix", async () => {
  game.titles = [{ id: 7, name: "Champion" }];
  store.loadCompletion.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  expect(await html(TitleList(search()))).not.toMatch(/<th[^>]*>(?:<[^>]*>)*Kind</);
  game.titles = [{ id: 7, name: "%s, Champion" }];
  expect(await html(TitleList(search()))).toMatch(/<th[^>]*>(?:<[^>]*>)*Kind</);
});

test("an achievement's criteria table leaves out Required when no criterion needs more than one", async () => {
  game.achievements = {
    "50": { title: "Loremaster", points: 10, criteria: [{ text: "Eastern Kingdoms" }, { text: "Kalimdor" }] },
    "60": { title: "Skilled", points: 10, criteria: [{ text: "First Aid", amount: 75 }, { text: "Cooking" }] },
  };
  store.loadCompletion.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  const none = await html(AchievementPage(page("50-loremaster")));
  expect(none).toContain("Eastern Kingdoms");
  expect(none).not.toMatch(/<th[^>]*>(?:<[^>]*>)*Required</);
  expect(await html(AchievementPage(page("60-skilled")))).toMatch(/<th[^>]*>(?:<[^>]*>)*Required</);
});

test("the faction list shows the standing header, and a faction with no header still lists", async () => {
  const out = await html(FactionList(search()));
  expect(linked(out, "factions")).toEqual(["529-argent-dawn", "69-darnassus", "76-orgrimmar"]);
  for (const hidden of ["Stormwind", "Thunder Bluff"]) expect(out).not.toContain(hidden);
  expect(out).toContain(">Alliance<");
});

test("filters, sort and the name box work from the URL; a bad value is a 404", async () => {
  expect(linked(await html(AchievementList(search({ category: "Quests" }))), "achievements")).toEqual(["4-ten-quests"]);
  expect(linked(await html(AchievementList(search({ q: "elwynn" }))), "achievements")).toEqual(["9-explore-elwynn-forest"]);
  expect(linked(await html(AchievementList(search({ q: "forest elwynn" }))), "achievements")).toEqual(["9-explore-elwynn-forest"]);
  expect(linked(await html(AchievementList(search({ q: "#2" }))), "achievements")).toEqual(["2-level-10"]);
  expect(linked(await html(AchievementList(search({ sort: "-points" }))), "achievements")).toEqual(["2-level-10", "9-explore-elwynn-forest", "4-ten-quests"]);
  expect(linked(await html(FactionList(search({ header: "Horde" }))), "factions")).toEqual(["76-orgrimmar"]);
  expect(await html(AchievementList(search({ category: "Nothing" })))).toContain("No achievements match these filters.");
  await expect(AchievementList(search({ sort: "secret" }))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(AchievementList(search({ page: "2" }))).rejects.toThrow("NEXT_NOT_FOUND");
});

test("only the plain list is indexed", async () => {
  expect((await achievementListMetadata({ searchParams: Promise.resolve({}) })).robots).toBeUndefined();
  for (const s of [{ q: "ten" }, { category: "Quests" }, { sort: "name" }]) {
    expect((await achievementListMetadata({ searchParams: Promise.resolve(s) })).robots).toMatchObject({ index: false });
  }
});

test("before three players report anything, each list says so and shows no rows", async () => {
  serve(from(2, ach(4, "Ten Quests", "Quests", 5, 10)));
  for (const el of [AchievementList(search()), FactionList(search())]) {
    const out = await html(el);
    expect(out).toContain("data-empty-state");
    expect(out).toContain("None is in the game files, and none has been confirmed by three installs.");
    expect(out).not.toContain("Ten Quests");
  }
});

test("an unreadable rollup says unrecorded, never empty", async () => {
  store.loadCompletion.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  expect(await html(AchievementList(search()))).toContain("unreachable");
  expect(await html(AchievementList(search()))).not.toContain("data-empty-state");
});

test("an achievement page has its facts and is indexed; an unlisted one is a 404", async () => {
  game.achievements = {}; // the page reads the files too: readable, and without these ids
  const out = await html(AchievementPage(page("4-ten-quests")));
  expect(out).toContain("Ten Quests");
  expect(out).toContain("Quests");
  expect(out).toContain("5");
  expect(out).not.toContain("Secret criterion text");
  expect((await achievementMetadata(page("4-ten-quests"))).robots).toMatchObject({ index: true });
  expect((await achievementMetadata(page("4-ten-quests"))).title).toBe("Ten Quests – WoW Forever achievement");
  expect((await achievementMetadata(page("30-disputed"))).robots).toMatchObject({ index: false });
  await expect(AchievementPage(page("30-disputed"))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(AchievementPage(page("20"))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(AchievementPage(page("abc"))).rejects.toThrow("NEXT_NOT_FOUND");
});

test("a bare id or a wrong slug redirects to the canonical address", async () => {
  game.achievements = {}; // the page reads the files too: readable, and without these ids
  await expect(AchievementPage(page("4"))).rejects.toThrow("REDIRECT /database/achievements/4-ten-quests");
  await expect(FactionPage(page("69-wrong"))).rejects.toThrow("REDIRECT /database/factions/69-darnassus");
});

test("a faction page says whether it is a header, links the files' parent, and shows its id once", async () => {
  game.factions = [{ id: 469, name: "Alliance", shown: true }, { id: 69, name: "Darnassus", shown: true, parentId: 469 }, { id: 529, name: "Argent Dawn", shown: true }];
  const out = await html(FactionPage(page("69-darnassus")));
  // "Header: No" says nothing a reader needs: the fact shows only for a header.
  expect(out).not.toMatch(/>Header<\/dt>/);
  expect(out).toMatch(/>Parent faction<\/dt><dd[^>]*><a href="\/database\/factions\/469-alliance"[^>]*>Alliance<\/a><\/dd>/);
  expect(out).not.toContain("Not reported");
  expect(out).not.toMatch(/>ID<\/dt>/);
  expect(out.match(/ID 69/g)).toHaveLength(1);
  // A header the files name as other factions' parent, with no standing of its own: a page, but noindex.
  const alliance = await html(FactionPage(page("469-alliance")));
  expect(alliance).toMatch(/>Header<\/dt><dd[^>]*>Yes<\/dd>/);
  expect(alliance).not.toContain("Parent faction");
  expect((await factionMetadata(page("469-alliance"))).robots).toMatchObject({ index: false });
  expect((await factionMetadata(page("69-darnassus"))).robots).toMatchObject({ index: true });
  expect((await factionMetadata(page("69-darnassus"))).title).toBe("Darnassus – WoW Forever faction");
  // Once three players report a standing for the header, it is a faction too, and indexed.
  serve([...rows, ...from(3, rep(469, "Alliance"))]);
  expect((await factionMetadata(page("469-alliance"))).robots).toMatchObject({ index: true });
  await expect(FactionPage(page("72-stormwind"))).rejects.toThrow("NEXT_NOT_FOUND");
});

test("without the game file, a faction page claims no header flag and keeps the header players saw it under", async () => {
  const out = await html(FactionPage(page("69-darnassus")));
  expect(out).not.toContain(">Header<");
  expect(out).toMatch(/>Parent faction<\/dt><dd[^>]*>Alliance<\/dd>/);
  expect(await html(FactionPage(page("529-argent-dawn")))).not.toContain("Not reported");
});

test("the sitemap lists both lists and only the entries that passed the gate", async () => {
  const paths = (await sitemap())!.map((e) => new URL(e.url).pathname);
  expect(paths).toContain("/database/achievements");
  expect(paths).toContain("/database/factions");
  expect(paths).toContain("/database/achievements/4-ten-quests");
  expect(paths).toContain("/database/factions/69-darnassus");
  expect(paths.filter((p) => /^\/database\/(achievements|factions)\//.test(p)).sort()).toEqual(["/database/achievements/2-level-10", "/database/achievements/4-ten-quests", "/database/achievements/9-explore-elwynn-forest", "/database/factions/529-argent-dawn", "/database/factions/69-darnassus", "/database/factions/76-orgrimmar"]);
  // A header-only faction from the files is left out, as its page says noindex; the factions under it are listed.
  game.factions = [{ id: 469, name: "Alliance", shown: true }, { id: 72, name: "Stormwind", shown: true, parentId: 469 }];
  const withFiles = (await sitemap())!.map((e) => new URL(e.url).pathname);
  expect(withFiles).toContain("/database/factions/72-stormwind");
  expect(withFiles).not.toContain("/database/factions/469-alliance");
  store.loadCompletion.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  const down = (await sitemap())!.map((e) => new URL(e.url).pathname);
  expect(down).toContain("/database/achievements");
  expect(down.filter((p) => p.startsWith("/database/achievements/"))).toEqual([]);
});

test("site search finds an agreed achievement or faction by name or id, and nothing unlisted", async () => {
  const groups = await siteSearch("elwynn");
  expect(groups.find((g) => g.type === "achievement")!.results[0]).toMatchObject({ label: "Explore Elwynn Forest", href: "/database/achievements/9-explore-elwynn-forest" });
  expect(groups.find((g) => g.type === "achievement")!.heading).toBe("Achievements");
  expect((await siteSearch("darnassus")).find((g) => g.type === "faction")!.results[0].href).toBe("/database/factions/69-darnassus");
  expect((await siteSearch("69")).find((g) => g.type === "faction")!.results[0]).toMatchObject({ href: "/database/factions/69-darnassus", exact: true });
  expect((await siteSearch("disputed")).some((g) => g.type === "achievement")).toBe(false);
  expect((await siteSearch("elwynn", { only: "item" })).some((g) => g.type === "achievement")).toBe(false);
});

test("the title and quest chain lists apply the same three-reporter gate", async () => {
  const titles = await html(TitleList(search()));
  expect(linked(titles, "titles")).toEqual(["5-corporal", "4-private"]);
  for (const hidden of ["Only Two Titles", "Split"]) expect(titles).not.toContain(hidden);
  expect(linked(await html(TitleList(search({ q: "corp" }))), "titles")).toEqual(["5-corporal"]);
  expect(linked(await html(TitleList(search({ sort: "-name" }))), "titles")).toEqual(["4-private", "5-corporal"]);
  const chains = await html(ChainList(search()));
  expect(linked(chains, "quest-chains")).toEqual(["901-long-road", "900-the-defias"]);
  expect(chains).toContain(">2+<");
  expect(chains).not.toContain("Two Chain");
  await expect(TitleList(search({ sort: "points" }))).rejects.toThrow("NEXT_NOT_FOUND");
});

test("a development title stays out of the list and has no page, even once three installs confirm it", async () => {
  serve([...rows, ...from(3, { kind: "title_catalog", titleId: 36, name: "[DNT] Test" })]);
  const titles = await html(TitleList(search()));
  expect(titles).not.toContain("[DNT]");
  expect(linked(titles, "titles")).toEqual(["5-corporal", "4-private"]);
  await expect(TitlePage(page("36"))).rejects.toThrow("NEXT_NOT_FOUND");
});

test("title and quest chain pages: facts, quest links, redirects and 404s", async () => {
  expect(await html(TitlePage(page("5-corporal")))).toContain("Corporal");
  await expect(TitlePage(page("6"))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(TitlePage(page("5"))).rejects.toThrow("REDIRECT /database/titles/5-corporal");
  const chain = await html(ChainPage(page("900-the-defias")));
  expect(chain).toContain("The Defias");
  for (const q of [7, 8, 9]) expect(chain).toContain(`href="/database/quests/${q}"`);
  expect(await html(ChainPage(page("901-long-road")))).toContain("Longer than the 80 quests listed");
  await expect(ChainPage(page("902"))).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(ChainPage(page("900"))).rejects.toThrow("REDIRECT /database/quest-chains/900-the-defias");
});

test("empty and unreadable states for titles and quest chains", async () => {
  serve(from(2, { kind: "title_catalog", titleId: 4, name: "Private" }));
  for (const el of [TitleList(search()), ChainList(search())]) {
    const out = await html(el);
    expect(out).toContain("None is in the game files, and none has been confirmed by three installs.");
    expect(out).not.toContain("Private");
  }
  store.loadCompletion.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  expect(await html(TitleList(search()))).not.toContain("data-empty-state");
});

test("sitemap and search include agreed titles and quest chains only", async () => {
  const paths = (await sitemap())!.map((e) => new URL(e.url).pathname);
  for (const p of ["/database/titles", "/database/quest-chains", "/database/titles/5-corporal", "/database/quest-chains/900-the-defias"]) expect(paths).toContain(p);
  expect(paths.filter((p) => /two-titles|two-chain|split/.test(p))).toEqual([]);
  expect((await siteSearch("corporal")).find((g) => g.type === "title")!.results[0].href).toBe("/database/titles/5-corporal");
  expect((await siteSearch("defias")).find((g) => g.type === "chain")!.heading).toBe("Quest chains");
  expect((await siteSearch("900")).find((g) => g.type === "chain")!.results[0]).toMatchObject({ exact: true });
  expect((await siteSearch("two chain")).some((g) => g.type === "chain")).toBe(false);
});

test("an achievement page lists its criteria once three players sent the same full list", async () => {
  game.achievements = {}; // the page reads the files too: readable, and without these ids
  serve([...rows, ...from(3, { ...ach(5, "Two Steps", "General", 5, 2), criteria: [{ text: "Visit Goldshire", required: 1 }, { text: "Kill 12 Kobolds", required: 12 }] })]);
  expect(await html(AchievementList(search()))).not.toContain("Visit Goldshire");
  const out = await html(AchievementPage(page("5-two-steps")));
  expect(out).toContain("Criteria of Two Steps");
  expect(out).toContain("Visit Goldshire");
  expect(out).toContain("Kill 12 Kobolds");
  expect(out).toContain(">12<");
  // A list cut short of the count is not shown, and the page says when it will be.
  const partial = await html(AchievementPage(page("4-ten-quests")));
  expect(partial).not.toContain("Secret criterion text");
  expect(partial).toContain("The criteria show once three installs report the same full list.");
});

test("base is true when a game file was read and holds no eligible entry; null only when nothing is readable", async () => {
  store.loadCompletion.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  expect(await loadCatalog()).toBeNull();
  game.factions = [{ id: 1, name: "Hidden Header", shown: false }];
  expect(await loadCatalog()).toMatchObject({ base: true, factions: [], dataAsOf: null, confirmations: false });
  serve(rows);
  expect(await loadCatalog()).toMatchObject({ confirmations: true });
  expect(await html(FactionList(search()))).not.toContain("unreachable");
});

test("a base-only faction page says it is in the game files, unconfirmed, and never claims player reports", async () => {
  game.factions = [{ id: 69, name: "Darnassus", shown: true }, { id: 72, name: "Stormwind", shown: true }];
  const out = await html(FactionPage(page("72-stormwind")));
  expect(out).toContain("Found in game files, unconfirmed");
  expect(out).not.toContain("as players reported it");
  const description = (await factionMetadata(page("72-stormwind"))).description;
  expect(description).toContain("Found in game files, unconfirmed");
  expect(description).not.toContain("three players");
  expect((await factionMetadata(page("69-darnassus"))).description).toContain("Three installs report it");
});

test("a base-only title page says it is in the game files, unconfirmed", async () => {
  game.titles = [{ id: 8, name: "%s, Champion" }];
  const out = await html(TitlePage(page("8-champion")));
  expect(out).toContain("Found in game files, unconfirmed");
  expect(out).not.toContain("as players reported it");
  const description = (await titleMetadata(page("8-champion"))).description;
  expect(description).toContain("Found in game files, unconfirmed");
  expect(description).not.toContain("three players");
  expect((await titleMetadata(page("5-corporal"))).description).toContain("as three installs reported it");
});

test("a base-only quest chain page says it is in the game files, unconfirmed", async () => {
  game.questLines = [{ id: 1, name: "The Missing Diplomat", questIds: [11, 10] }];
  const out = await html(ChainPage(page("1-the-missing-diplomat")));
  expect(out).toContain("found in game files, unconfirmed");
  expect(out).not.toContain("as players reported it");
  const description = (await chainMetadata(page("1-the-missing-diplomat"))).description;
  expect(description).toContain("Found in game files, unconfirmed");
  expect(description).not.toContain("three players");
  expect((await chainMetadata(page("900-the-defias"))).description).toContain("as three installs reported it");
});

test("a base-only achievement page keeps the file-only presentation and the unconfirmed notice", async () => {
  game.achievements = { "50": { title: "Loremaster", points: 10, description: "Complete every zone.", criteria: [{ text: "Elwynn", amount: 1 }] } };
  const out = await html(AchievementPage(page("50-loremaster")));
  expect(out).toContain("Complete every zone.");
  expect(out).toContain("from the game files");
  expect(out).toContain("found in game files, unconfirmed");
  expect(out).not.toContain("as players reported it");
  expect(out).not.toContain("three players reported them");
  expect(out).toContain("Criteria, text, category and rewards are the game files");
  expect(out).toContain("appears once three installs agree");
  expect(out).not.toContain("No player has reported");
  expect(out).not.toContain("becomes a page in the list");
  expect(out).not.toContain("report it the same way");
  const description = (await achievementMetadata(page("50-loremaster"))).description;
  expect(description).toContain("Found in game files, unconfirmed");
  expect(description).not.toContain("player reports");
});

test("an achievement the files give 0 points says it has none in this game, never \"0 points\"", async () => {
  game.achievements = { "50": { title: "Loremaster", points: 0, description: "Complete every zone.", criteria: [{ text: "Elwynn", amount: 1 }] } };
  const out = await html(AchievementPage(page("50-loremaster")));
  expect(out).toMatch(/>Points<\/dt><dd[^>]*>No points in this game</);
  // Said once, in the facts: not again in the box (QA r15).
  expect(out).not.toContain("<p>No points in this game</p>");
  expect(out).not.toMatch(/(?<![0-9])0 points/);
});

test("chain quests use player names first, then wiki names, and explain unnamed positions", async () => {
  questNames.reported.set(7, "Reported quest");
  questNames.wiki.set(7, { name: "Wiki loses" });
  questNames.wiki.set(8, { name: "Wiki quest" });
  try {
    const out = await html(ChainPage(page("900-the-defias")));
    expect(out).toContain("Reported quest");
    expect(out).not.toContain("Wiki loses");
    expect(out).toContain("Wiki quest");
    expect(out).toContain("name from the warcraft wiki");
    expect(out).toContain("Quest 9");
    expect(out).toContain("Position 3");
    expect(out).toContain("Name not reported yet.");
  } finally {
    questNames.reported.clear();
    questNames.wiki.clear();
  }
});

test("a one-quest game-file chain explains why it is listed", async () => {
  game.questLines = [{ id: 5963, name: "To Have Loved and Lost", questIds: [91564] }];
  const out = await html(ChainPage(page("5963-to-have-loved-and-lost")));
  expect(out).toContain("The game files list this chain with one quest.");
  expect(out).toContain("Quest 91564");
  expect(out).toContain("Position 1");
});

test("the faction list has one Group column: the parent the files name, or how many factions a heading one holds", async () => {
  game.factions = [{ id: 169, name: "Steamwheedle Cartel", shown: true }, { id: 21, name: "Booty Bay", shown: true, parentId: 169 }, { id: 577, name: "Everlook", shown: true, parentId: 169 }];
  const out = await html(FactionList(search()));
  expect(out).toContain('href="/database/factions?sort=group"');
  expect(out).not.toMatch(/>Parent<|>Sub-factions</);
  const bay = rowOf(out, "/database/factions/21-booty-bay");
  expect(bay).toContain('href="/database/factions/169-steamwheedle-cartel"');
  // The cartel's own row: the one whose name cell links it (Booty Bay's row links it as the parent).
  const cartel = (out.split("<tr").find((r) => r.includes('href="/database/factions/169-steamwheedle-cartel" class="min-w-0')) ?? "").split("<td");
  expect(cartel.some((cell) => /^[^>]*>2 factions<\/td>/.test(cell))).toBe(true);
  // Sorted by group, the heading faction and the ones under it stand together, away from the ungrouped ones.
  const grouped = linked(await html(FactionList(search({ sort: "group" }))), "factions").filter((x, i, a) => a.indexOf(x) === i);
  expect(grouped.slice(0, 3).sort()).toEqual(["169-steamwheedle-cartel", "21-booty-bay", "577-everlook"]);
});

test("the title list says whether each title goes before or after the name", async () => {
  game.titles = [{ id: 144, name: "Bloodsail Admiral %s" }, { id: 1224, name: "%s the Alchemist" }];
  const out = await html(TitleList(search()));
  expect(out).toContain(">Kind<");
  expect(rowOf(out, "/database/titles/144-bloodsail-admiral")).toContain(">Prefix<");
  expect(rowOf(out, "/database/titles/1224-the-alchemist")).toContain(">Suffix<");
});

test("the quest chain list shows the agreed level range and the start NPC", async () => {
  world.facts.quests = ["a", "b", "c"].flatMap((installId) => [
    { installId, questId: 7, title: "One", level: 18, giverNpcId: 234, rewardItemIds: [] },
    { installId, questId: 9, title: "Three", level: 22, rewardItemIds: [] },
  ]);
  world.facts.npcs = ["a", "b", "c"].map((installId) => ({ installId, npcId: 234, name: "Gryan Stoutmantle", mapId: 1429, x: 1, y: 1, positionKind: "interaction", capturedAt: at }));
  const out = await html(ChainList(search()));
  expect(out).toContain(">Levels<");
  expect(out).toContain(">Start<");
  const defias = rowOf(out, "/database/quest-chains/900-the-defias");
  expect(defias).toContain("18–22");
  expect(defias).toContain('href="/database/npcs/234');
  expect(rowOf(out, "/database/quest-chains/901-long-road")).not.toContain("–");
});

test("a confirmed title and its game-files row are one row: the files' kind, the confirmed mark, sorted by the readable title", async () => {
  // Players report "Private" and "Corporal" under the game's own ids (4, 5); the files list "Private %s" (1258) and
  // "Corporal %s" (1259). "Sergeant %s" twice (Alliance and Horde) with no report stays as two files rows.
  game.titles = [{ id: 1017, name: "%s of the Magram" }, { id: 1258, name: "Private %s" }, { id: 1259, name: "Corporal %s" }, { id: 1260, name: "Sergeant %s" }, { id: 1273, name: "Sergeant %s" }];
  const out = await html(TitleList(search()));
  expect(linked(out, "titles")).toEqual(["5-corporal", "1017-of-the-magram", "4-private", "1260-sergeant", "1273-sergeant"]);
  expect(out).toContain("Titles in the game files or reported by players: 5, 2 confirmed by players");
  const corporal = rowOf(out, "/database/titles/5-corporal");
  expect(corporal).toContain("Corporal <span class=\"text-muted\">Yourname</span>");
  expect(corporal).toMatch(/>Prefix</);
  expect(corporal).toMatch(/>Confirmed</);
  expect(out).not.toContain('href="/database/titles/1259-corporal"');
  // Name order reads the title, not the sample name's slot: Corporal, of the Magram, Private, Sergeant.
  expect(linked(await html(TitleList(search({ sort: "name" }))), "titles")).toEqual(["5-corporal", "1017-of-the-magram", "4-private", "1260-sergeant", "1273-sergeant"]);
});

test("the title list sorts by the readable title unless asked, and names the side of each PvP rank the files list twice", async () => {
  game.titles = [{ id: 1017, name: "%s of the Magram" }, { id: 1258, name: "Private %s" }, { id: 1259, name: "Corporal %s" }, { id: 1260, name: "Sergeant %s" }, { id: 1273, name: "Sergeant %s" }];
  const out = await html(TitleList(search()));
  expect(linked(out, "titles")).toEqual(["5-corporal", "1017-of-the-magram", "4-private", "1260-sergeant", "1273-sergeant"]);
  expect(out).toMatch(/<th[^>]*>(?:<[^>]*>)*Side</);
  expect(rowOf(out, "/database/titles/1260-sergeant")).toMatch(/>Alliance</);
  expect(rowOf(out, "/database/titles/1273-sergeant")).toMatch(/>Horde</);
  // A merged row keeps the side of its files row; a title outside the two ladders has none.
  expect(rowOf(out, "/database/titles/5-corporal")).toMatch(/>Alliance</);
  expect(rowOf(out, "/database/titles/1017-of-the-magram")).not.toMatch(/>(?:Alliance|Horde)</);
  // An explicit id sort still reads by id.
  expect(linked(await html(TitleList(search({ sort: "id" }))), "titles")).toEqual(["4-private", "5-corporal", "1017-of-the-magram", "1260-sergeant", "1273-sergeant"]);
});

test("an achievement the files carry twice (same name, text, category and criteria) lists once, the confirmed id first", async () => {
  const spelunker = { title: "Novice Spelunker", points: 0, description: "Complete the following dungeons.", criteria: [{ text: "The Deadmines" }, { text: "Wailing Caverns" }] };
  game.achievements = { "62031": { ...spelunker }, "64016": { ...spelunker }, "64017": { ...spelunker, criteria: [{ text: "Gnomeregan" }] } };
  serve(from(3, ach(62031, "Novice Spelunker", "Dungeons", 0, 2)));
  const out = await html(AchievementList(search()));
  expect(linked(out, "achievements")).toEqual(["62031-novice-spelunker", "64017-novice-spelunker"]);
  const paths = (await sitemap())!.map((e) => new URL(e.url).pathname);
  expect(paths).not.toContain("/database/achievements/64016-novice-spelunker");
  await expect(AchievementPage(page("64016-novice-spelunker"))).rejects.toThrow("REDIRECT /database/achievements/62031-novice-spelunker");
  // With no confirmation either way, the lower id stays.
  store.loadCompletion.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  expect(linked(await html(AchievementList(search())), "achievements")).toEqual(["62031-novice-spelunker", "64017-novice-spelunker"]);
});

test("a merged-away title row has no sitemap entry and its page redirects to the title it merged into", async () => {
  // As above: "Corporal %s" (1259) is the files' row of the confirmed "Corporal" (5); the list links only 5.
  game.titles = [{ id: 1017, name: "%s of the Magram" }, { id: 1258, name: "Private %s" }, { id: 1259, name: "Corporal %s" }, { id: 1260, name: "Sergeant %s" }, { id: 1273, name: "Sergeant %s" }];
  const paths = (await sitemap())!.map((e) => new URL(e.url).pathname).filter((p) => p.startsWith("/database/titles/"));
  expect(paths.sort()).toEqual(["/database/titles/1017-of-the-magram", "/database/titles/1260-sergeant", "/database/titles/1273-sergeant", "/database/titles/4-private", "/database/titles/5-corporal"]);
  await expect(TitlePage(page("1259-corporal"))).rejects.toThrow("REDIRECT /database/titles/5-corporal");
  await expect(TitlePage(page("1258"))).rejects.toThrow("REDIRECT /database/titles/4-private");
  expect(await html(TitlePage(page("1260-sergeant")))).toContain("Sergeant");
});

test("the achievement list leaves out Points when no row on the page has any, and a row with none is an empty cell, not a dash", async () => {
  game.achievements = { "50": { title: "Loremaster", points: 0, criteria: [{}] }, "60": { title: "Skilled", points: 0, criteria: [] } };
  store.loadCompletion.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  const none = await html(AchievementList(search()));
  expect(none).not.toMatch(/<th[^>]*>(?:<[^>]*>)*Points</);
  game.achievements["60"]!.points = 1;
  const some = await html(AchievementList(search()));
  expect(some).toMatch(/<th[^>]*>(?:<[^>]*>)*Points</);
  expect(rowOf(some, "/database/achievements/50-loremaster")).not.toContain("—");
});

/** A menu choice's count, or null when the menu leaves the choice out (it would match nothing). */
const menuCount = (out: string, menu: string, label: string) => {
  const part = out.split(`data-filter="${menu}"`)[1]?.split("</details>")[0] ?? "";
  const at = part.split(`>${label}</span><span class="tabular-nums text-muted">`)[1];
  return at === undefined ? null : Number(at.split("<")[0].replace(/,/g, ""));
};

test("the achievement and faction menus count with the name box on, and a category counts what it lists", async () => {
  expect(menuCount(await html(AchievementList(search())), "category", "General")).toBe(1);
  const named = await html(AchievementList(search({ q: "elwynn" })));
  expect(menuCount(named, "category", "Exploration")).toBe(1);
  expect(menuCount(named, "category", "General")).toBeNull();
  expect(menuCount(await html(FactionList(search())), "header", "Alliance")).toBe(1);
  const factions = await html(FactionList(search({ q: "orgrimmar" })));
  expect(menuCount(factions, "header", "Horde")).toBe(1);
  expect(menuCount(factions, "header", "Alliance")).toBeNull();
});

// QA round 13: "1 quests" on /database/quest-chains; a one-quest chain says "1 quest", in the list and on its page.
test("QA round 13: a one-quest chain counts one quest, singular", async () => {
  game.questLines = [{ id: 1, name: "The Missing Diplomat", questIds: [11] }];
  const list = await html(ChainList(search()));
  expect(list).toMatch(/>1 quest · [^<]*ID 1</);
  expect(list).not.toContain("1 quests");
  const one = await html(ChainPage(page("1-the-missing-diplomat")));
  expect(one).toContain("1 quest");
  expect(one).not.toContain("1 quests");
});

test("names three players report from a French game show in English, by the game files' name for the same id", async () => {
  serve([
    ...from(3, rep(59, "Confrérie du thorium", "Classique")),
    ...from(3, rep(510, "Les Profanateurs", "Horde")),
    // An id the files do not list: its language is unknown, so no name is shown as if it were English.
    ...from(3, rep(990001, "Terrier des Peau-d'écorce", "Classique")),
    ...from(3, ach(50, "Maître des traditions", "Quêtes", 10, 1)),
    ...from(3, { kind: "quest_chain_catalog", questLineId: 1, name: "Le diplomate disparu", questIds: [11, 10] }),
  ]);
  game.factions = [
    { id: 59, name: "Thorium Brotherhood", shown: true, parentId: 1118 }, { id: 1118, name: "Classic", shown: false },
    { id: 510, name: "The Defilers", shown: true, parentId: 67 }, { id: 67, name: "Horde", shown: false },
  ];
  game.questLines = [{ id: 1, name: "The Missing Diplomat", questIds: [11, 10] }];
  game.achievements = { "50": { title: "Loremaster", points: 10, criteria: [{ text: "Complete 700 quests" }] } };

  const out = await html(FactionList(search()));
  expect(linked(out, "factions").sort()).toEqual(["510-the-defilers", "59-thorium-brotherhood", "990001-unnamed-faction-id-990001"]);
  for (const french of ["Confrérie", "Profanateurs", "Terrier", "Classique"]) expect(out, french).not.toContain(french);
  expect(rowOf(out, "/database/factions/59-thorium-brotherhood")).toContain(">Classic<");
  // Every row is confirmed here, so the line above the list says it once.
  expect(out).toContain("Every faction here is confirmed");
  expect(out).toContain("Unnamed faction (ID 990001)");

  // The French address keeps working: it leads to the English one.
  await expect(html(FactionPage(page("59-confrerie-du-thorium")))).rejects.toThrow("REDIRECT /database/factions/59-thorium-brotherhood");
  const unnamed = await factionMetadata(page("990001-unnamed-faction-id-990001"));
  expect(unnamed.description).toContain("do not name, ID 990001");
  expect(unnamed.description).not.toContain("The Unnamed");

  const achievements = await html(AchievementList(search()));
  expect(linked(achievements, "achievements")).toEqual(["50-loremaster"]);
  expect(achievements).not.toMatch(/Maître|Quêtes/);
  // Three installs confirm the entry and its points. The name is the files', so no line gives it to the players.
  const achievement = await html(AchievementPage(page("50-loremaster")));
  expect(achievement).not.toMatch(/Maître|Quêtes|Secret criterion/);
  expect(achievement).not.toContain("as players reported it");
  expect(achievement).toContain("Loremaster, confirmed by players, name from the game files");
  expect(achievement).toMatch(/The points are as they reported them; the name[^.]* shown are the game files&#x27; \(build [^)]+\), unconfirmed/);
  expect(achievement).toContain("Confirmed: three installs reported this achievement identically");
  const chain = await html(ChainPage(page("1-the-missing-diplomat")));
  expect(chain).not.toMatch(/as players reported it|Players agree on the name/);
  expect(chain).toContain("The Missing Diplomat, confirmed by players, name from the game files");
  expect(chain).toContain("The name is shown from the English game files");
  expect(chain).toContain("Players reported it, three installs agreeing");
  expect((await chainMetadata(page("1-the-missing-diplomat"))).description).toContain("the name is from the game files, unconfirmed");
  expect(linked(await html(ChainList(search())), "quest-chains")).toEqual(["1-the-missing-diplomat"]);
});

test("a name players report in the files' own words stays theirs", async () => {
  serve([...from(3, ach(50, "Loremaster", "Quests", 10, 1)), ...from(3, { kind: "quest_chain_catalog", questLineId: 1, name: "The Missing Diplomat", questIds: [11, 10] })]);
  game.questLines = [{ id: 1, name: "The Missing Diplomat", questIds: [11, 10] }];
  game.achievements = { "50": { title: "Loremaster", points: 10, criteria: [{ text: "Complete 700 quests" }] } };
  expect(await html(AchievementPage(page("50-loremaster")))).toContain("Loremaster, as players reported it");
  const chain = await html(ChainPage(page("1-the-missing-diplomat")));
  expect(chain).toContain("The Missing Diplomat, as players reported it");
  expect(chain).toContain("Players agree on the name.");
});

test("a faction file that cannot be read changes no reported name", async () => {
  serve(from(3, rep(59, "Thorium Brotherhood")));
  expect(linked(await html(FactionList(search())), "factions")).toEqual(["59-thorium-brotherhood"]);
});
