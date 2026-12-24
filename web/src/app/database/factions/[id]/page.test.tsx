import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

const store = vi.hoisted(() => ({ loadCompletion: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  // The lore link asks the agreed object names too (a name an object and a faction share is no link): storage reads empty here.
  uploadStore: { loadCompletion: store.loadCompletion, loadCorpus: async () => ({ uploads: 0, records: [], dataAsOf: null }) },
}));
// The game files' factions: Booty Bay under the Steamwheedle Cartel, and one faction no player has reported.
const game = vi.hoisted(() => ({ factions: [] as { id: number; name: string; shown: boolean; parentId?: number }[] }));
vi.mock("@/data/game-data/client-factions", () => ({ get CLIENT_FACTIONS() { return { factions: game.factions }; } }));
vi.mock("@/data/game-data/client-titles", () => ({ get CLIENT_TITLES() { return { titles: [] }; } }));
vi.mock("@/data/game-data/client-quest-lines", () => ({ get CLIENT_QUEST_LINES() { return { questLines: [] }; } }));
vi.mock("@/data/game-data/client-achievements", () => ({ get CLIENT_ACHIEVEMENTS() { return { achievements: {} }; } }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (to: string) => { throw new Error(`REDIRECT ${to}`); },
}));
// The copy button keeps its text in a click handler, which static markup does not carry: shown here as a block instead.
vi.mock("@/components/ui/OpenData", () => ({
  default: ({ text, jsonHref }: { text: string; jsonHref?: string }) => <p><button type="button">Copy for AI</button>{jsonHref ? <a href={jsonHref}>Raw JSON</a> : null}<pre data-open-data>{text}</pre></p>,
}));
// The lore archive answers from here: no match unless a test sets one.
const lore = vi.hoisted(() => ({ match: null as { extId: string; name: string; intro: string; sourceId: string } | null, asked: [] as [string, string][] }));
vi.mock("@/lib/lore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/lore")>()),
  loreForEntity: async (type: string, name: string) => { lore.asked.push([type, name]); return lore.match; },
}));

// The asset manifest: the two faction emblems, unless a test clears it.
const art = vi.hoisted(() => ({ assets: null as unknown }));
vi.mock("@/lib/game-assets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/game-assets")>()),
  loadSiteAssets: async () => art.assets,
}));

import FactionPage, { generateMetadata } from "./page";
import { emptyCompletion, foldCompletion } from "@kb/completion-rollup";

const at = "2026-11-08T00:00:00Z";
let seq = 0;
const rep = (installId: string, id: number, name: string, header?: string) =>
  ({ kind: "reputation_catalog", installId, eventId: `e:${++seq}`, capturedAt: at, factionId: id, name, ...(header ? { header } : {}) });
/** The same faction from three installs: public. */
const agreed = (id: number, name: string, header?: string) => ["one", "two", "three"].map((i) => rep(`reporter-${i}`, id, name, header));

const html = async (id: string) => renderToStaticMarkup(await FactionPage({ params: Promise.resolve({ id }) }));
const meta = (id: string) => generateMetadata({ params: Promise.resolve({ id }) });
/** A quick fact's value markup, by its label. */
const factOf = (out: string, label: string) => new RegExp(`>${label}</dt><dd[^>]*>(.*?)</dd>`).exec(out)?.[1] ?? "";

beforeEach(() => {
  seq = 0;
  lore.match = null;
  lore.asked = [];
  game.factions = [
    { id: 169, name: "Steamwheedle Cartel", shown: true },
    { id: 21, name: "Booty Bay", shown: true, parentId: 169 },
    { id: 529, name: "Argent Dawn", shown: true },
  ];
  const state = foldCompletion(emptyCompletion(), [{ records: agreed(21, "Booty Bay", "Steamwheedle Cartel"), grants: [] }]);
  store.loadCompletion.mockResolvedValue({ state, dataAsOf: at });
});

test("a confirmed faction page has the header meta, the facts, In short, Open data, a Track this link and a relation tab", async () => {
  const out = await html("21-booty-bay");
  expect(out).toMatch(/data-entity-meta[^>]*>.*Faction.*Steamwheedle Cartel.*ID 21/);
  expect(out.match(/ID 21/g)).toHaveLength(1);
  // The facts: the files' parent, three installs' standing, and where to track it; no "Header: No" for a non-header.
  expect(out).not.toMatch(/>Header<\/dt>/);
  expect(factOf(out, "Parent faction")).toContain('href="/database/factions/169-steamwheedle-cartel"');
  expect(factOf(out, "Player reports")).toBe("3 of 3 installs agree");
  expect(factOf(out, "Track this")).toContain('href="/tools/collections"');
  expect(out).not.toContain("Not reported");
  expect(out).not.toMatch(/>ID<\/dt>/);
  // In short says what it is, who reported it, what the files say, what is still missing and where the name came from.
  expect(out).toContain("In short");
  expect(out).toContain("A reputation faction under Steamwheedle Cartel in WoW: Forever.");
  expect(out).toContain("Players reported it in their reputation pane, three installs agreeing.");
  expect(out).toContain("The game files list it under Steamwheedle Cartel.");
  expect(out).toContain("No quest is linked to it yet.");
  expect(out).toContain("The name is shown from the English game files; players confirm the faction, in whatever language they play.");
  expect(out).toContain('href="/database#reading"');
  // Open data: the copy button, and no Raw JSON link since no tooltip route serves a faction.
  expect(out).toContain("Copy for AI");
  expect(out).not.toContain("Raw JSON");
  // Its one relation has no rows: one line in place of a lone "(0)" tab, naming the 3-install rule without sending
  // anyone to the addon for a fact it cannot change.
  expect(out).not.toContain('role="tablist"');
  expect(out).toContain("data-tabs-empty");
  expect(out).toContain("data-empty-state");
  expect(out).toContain("No quest is linked to this faction yet. A quest shows once 3 installs report it");
  expect(out).not.toContain("Get the addon");
});

test("the Open data text is the page's own lines with the source address", async () => {
  const out = await html("21-booty-bay");
  const text = /<pre data-open-data="true">([\s\S]*?)<\/pre>/.exec(out)?.[1] ?? "";
  expect(text.split("\n")).toEqual([
    "Booty Bay (faction 21)",
    "A reputation faction under Steamwheedle Cartel in WoW: Forever.",
    "Players reported it in their reputation pane, three installs agreeing.",
    "The game files list it under Steamwheedle Cartel.",
    "No quest is linked to it yet.",
    "The name is shown from the English game files; players confirm the faction, in whatever language they play.",
    "Source: https://everloot.app/database/factions/21-booty-bay",
  ]);
});

test("a faction only the game files know keeps an empty meter for player reports and says so in short", async () => {
  const out = await html("529-argent-dawn");
  // Unreported, so it folds into the one Not yet reported row with its empty meter.
  expect(factOf(out, "Not yet reported")).toMatch(/data-agreement="0"[\s\S]*player reports/);
  expect(out).not.toContain("3 of 3 installs agree");
  expect(out).toContain("No player has reported it in a reputation pane yet.");
  expect(out).toContain("The game files list it.");
  expect(out).toContain("The name is shown from the game files; players have not reported it yet.");
  expect(out).not.toContain("It has no agreed name yet");
  expect(out).toContain("found in game files, unconfirmed");
  expect(out).not.toContain("Not reported");
  expect(factOf(out, "Track this")).toContain('href="/tools/collections"');
  expect((await meta("529-argent-dawn")).description).toContain("Found in game files, unconfirmed");
});

test("a faction two installs reported shows a meter at two, and stays unconfirmed", async () => {
  const two = ["one", "two"].map((i) => rep(`reporter-${i}`, 529, "Argent Dawn"));
  const state = foldCompletion(emptyCompletion(), [{ records: [...agreed(21, "Booty Bay", "Steamwheedle Cartel"), ...two], grants: [] }]);
  store.loadCompletion.mockResolvedValue({ state, dataAsOf: at });
  const out = await html("529-argent-dawn");
  expect(factOf(out, "Player reports")).toContain('data-agreement="2"');
  expect(factOf(out, "Player reports")).toContain("2 of 3");
  expect(out).toContain("found in game files, unconfirmed");
  expect(out).not.toContain("3 of 3 installs agree");
});

test("a header the files name as other factions' parent says so in short", async () => {
  const out = await html("169-steamwheedle-cartel");
  expect(factOf(out, "Header")).toBe("Yes");
  expect(out).toContain("A header of the reputation pane in WoW: Forever.");
  expect(out).toContain("The game files list it and name it as other factions&#x27; parent.");
  expect((await meta("169-steamwheedle-cartel")).robots).toMatchObject({ index: false });
});

test("the lore block shows when the archive has a page under the faction's name, and is asked as an 'other' page", async () => {
  expect(await html("21-booty-bay")).not.toContain("lore archive");
  lore.match = { extId: "4242", name: "Booty Bay", intro: "Booty Bay is a goblin port on the southern tip of Stranglethorn Vale.", sourceId: "warcraft-wiki-2023" };
  const out = await html("21-booty-bay");
  expect(lore.asked).toContainEqual(["other", "Booty Bay"]);
  expect(out).toContain("Booty Bay is a goblin port");
  expect(out).toContain('href="/lore/4242-booty-bay"');
  expect(out).toContain("Read Booty Bay in the lore archive");
});

test("an id nothing lists is a 404 and a wrong slug redirects", async () => {
  await expect(html("999")).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(html("21-wrong")).rejects.toThrow("REDIRECT /database/factions/21-booty-bay");
  expect((await meta("999")).robots).toMatchObject({ index: false, follow: true });
});

test("a faction page sits in the wide-screen entity layout, In short and Open data in its side column", async () => {
  const out = await html("21-booty-bay");
  expect(out).toContain('class="entity-layout');
  const side = out.split("data-entity-sidebar")[1] ?? "";
  expect(side).toContain("In short");
  expect(side).toContain("data-open-data");
});

test("the Alliance and Horde pages show their emblem in the header; other factions, and a manifest without one, show no icon", async () => {
  game.factions.push({ id: 469, name: "Alliance", shown: true }, { id: 67, name: "Horde", shown: true });
  const header = (out: string) => out.split("data-entity-header")[1]?.split("</header>")[0] ?? "";
  art.assets = { factions: new Map([["alliance", "https://a.test/emblems/alliance.webp"], ["horde", "https://a.test/emblems/horde.webp"]]) };
  try {
    expect(header(await html("469-alliance"))).toContain('src="https://a.test/emblems/alliance.webp"');
    expect(header(await html("67-horde"))).toContain('src="https://a.test/emblems/horde.webp"');
    expect(header(await html("21-booty-bay"))).not.toContain("data-game-icon");
    art.assets = { factions: new Map() };
    expect(header(await html("469-alliance"))).not.toContain("data-game-icon");
  } finally {
    art.assets = null;
  }
});

test("the header line links the parent faction the files name, beside the faction's own kind", async () => {
  const out = await html("21-booty-bay");
  const metaLine = /data-entity-meta[^>]*>(.*?)<\/p>/.exec(out)?.[1] ?? out;
  expect(metaLine).toContain('href="/database/factions/169-steamwheedle-cartel"');
});

test("a faction with a standing shows the eight standings in order, and says the files hold no thresholds", async () => {
  const out = await html("21-booty-bay");
  const legend = /data-standings[^>]*>([\s\S]*?)<\/section>/.exec(out)?.[1] ?? "";
  const names = [...legend.matchAll(/data-standing="([^"]+)"/g)].map((m) => m[1]);
  expect(names).toEqual(["Hated", "Hostile", "Unfriendly", "Neutral", "Friendly", "Honored", "Revered", "Exalted"]);
  expect(legend).toContain("The points each standing needs are in none of the game files read so far.");
});

test("a header the files list with no standing of its own shows no standing legend, and lists its sub-factions", async () => {
  const out = await html("169-steamwheedle-cartel");
  expect(out).not.toContain("data-standings");
  const tab = out.split('data-tab-panel="sub-factions"')[1] ?? "";
  expect(out).toContain("Sub-factions");
  expect(tab).toContain('href="/database/factions/21-booty-bay"');
  expect(factOf(out, "Sub-factions")).toBe("1");
});

test("a faction with no sub-factions in the files shows no sub-faction tab", async () => {
  const out = await html("21-booty-bay");
  expect(out).not.toContain("Sub-factions");
});
