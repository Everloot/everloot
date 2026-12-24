import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

const store = vi.hoisted(() => ({ loadCompletion: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  // The lore link asks the agreed object names too (a name an object and a faction share is no link): storage reads empty here.
  uploadStore: { loadCompletion: store.loadCompletion, loadCorpus: async () => ({ uploads: 0, records: [], dataAsOf: null }) },
}));
// The game files' titles: the one three installs reported, and one no player has.
const game = vi.hoisted(() => ({ titles: [] as { id: number; name: string }[] }));
vi.mock("@/data/game-data/client-titles", () => ({ get CLIENT_TITLES() { return { titles: game.titles }; } }));
vi.mock("@/data/game-data/client-factions", () => ({ get CLIENT_FACTIONS() { return { factions: [] }; } }));
vi.mock("@/data/game-data/client-quest-lines", () => ({ get CLIENT_QUEST_LINES() { return { questLines: [] }; } }));
vi.mock("@/data/game-data/client-achievements", () => ({ get CLIENT_ACHIEVEMENTS() { return { achievements: {} }; } }));
// No lore archive is open here, so the page shows no lore block.
vi.mock("@/lib/release", () => ({ getRelease: () => null }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (to: string) => { throw new Error(`REDIRECT ${to}`); },
}));
// The copy button keeps its text in a click handler, which static markup does not carry: shown here as a block instead.
vi.mock("@/components/ui/OpenData", () => ({
  default: ({ text, jsonHref }: { text: string; jsonHref?: string }) => <p><button type="button">Copy for AI</button>{jsonHref ? <a href={jsonHref}>Raw JSON</a> : null}<pre data-open-data>{text}</pre></p>,
}));

import TitlePage, { generateMetadata } from "./page";
import { emptyCompletion, foldCompletion } from "@kb/completion-rollup";

const at = "2026-11-08T00:00:00Z";
let seq = 0;
const title = (installId: string, id: number, name: string) => ({ kind: "title_catalog", installId, eventId: `e:${++seq}`, capturedAt: at, titleId: id, name });
/** The same title from three installs: public. */
const agreed = (id: number, name: string) => ["one", "two", "three"].map((i) => title(`reporter-${i}`, id, name));

const html = async (id: string) => renderToStaticMarkup(await TitlePage({ params: Promise.resolve({ id }) }));
const meta = (id: string) => generateMetadata({ params: Promise.resolve({ id }) });
const factOf = (out: string, label: string) => new RegExp(`>${label}</dt><dd[^>]*>(.*?)</dd>`).exec(out)?.[1] ?? "";

const metaOf = (out: string) => /data-entity-meta[^>]*>([\s\S]*?)<\/header>/.exec(out)?.[1] ?? "";
const needOf = (out: string) => /<section data-slot="need"[\s\S]*?<\/section>/.exec(out)?.[0] ?? "";

beforeEach(() => {
  seq = 0;
  game.titles = [{ id: 144, name: "Bloodsail Admiral %s" }, { id: 8, name: "%s, Champion" }];
  const state = foldCompletion(emptyCompletion(), [{ records: agreed(144, "Bloodsail Admiral %s"), grants: [] }]);
  store.loadCompletion.mockResolvedValue({ state, dataAsOf: at });
});

test("a confirmed title page has the header meta, the facts, In short, Open data, a Track this link and what is still needed", async () => {
  const out = await html("144-bloodsail-admiral");
  // The top line holds what a player can use; the ID sits with the data details.
  expect(metaOf(out)).toMatch(/Title.*Bloodsail Admiral <span class="text-muted">Yourname<\/span>/);
  expect(metaOf(out)).not.toContain("144");
  expect(factOf(out, "Player reports")).toBe("3 of 3 installs agree");
  expect(factOf(out, "Track this")).toContain('href="/tools/collections"');
  expect(factOf(out, "ID")).toBe("144");
  // In short: what it is, who reported it, what the files say, what is still missing and where the name came from.
  expect(out).toContain("In short");
  expect(out).toContain("A character title in WoW: Forever.");
  expect(out).toContain("Three installs agree it is in the game client title list, by this name. That list holds every title the client knows; it is not a report of anyone holding it.");
  expect(out).toContain("The game files list it.");
  expect(out).toContain("No achievement is linked to it yet.");
  expect(out).toContain("Players agree on the name.");
  expect(out).toContain('href="/database#reading"');
  // Open data: the copy button and the record's own lines; no Raw JSON since no tooltip route serves a title.
  expect(out).toContain("Copy for AI");
  const text = /<pre data-open-data="true">([\s\S]*?)<\/pre>/.exec(out)?.[1] ?? "";
  expect(text.split("\n")).toEqual([
    "Bloodsail Admiral Yourname (title 144)",
    "A character title in WoW: Forever.",
    "Three installs agree it is in the game client title list, by this name. That list holds every title the client knows; it is not a report of anyone holding it.",
    "The game files list it.",
    "No achievement is linked to it yet.",
    "Players agree on the name.",
    "Source: https://everloot.app/database/titles/144-bloodsail-admiral",
  ]);
  expect(out).not.toContain("Raw JSON");
  // What is missing is one plain line, never an empty tab, and sends nobody to the addon for a fact it cannot change.
  expect(out).not.toContain('role="tablist"');
  expect(out).not.toContain("data-empty-state");
  expect(needOf(out)).toContain("How to earn it. The game files read so far name no title rewards.");
  // No meter in the box: three installs agree on this title already, and no report carries how it is earned.
  expect(needOf(out)).not.toContain("data-agreement");
  expect(out).not.toContain("Get the addon");
  expect(out).not.toContain("Not reported");
});

test("a title only the game files know keeps an empty meter for player reports and says so in short", async () => {
  const out = await html("8-champion");
  // Unreported, so it folds into the one Not yet reported row with its empty meter.
  expect(factOf(out, "Not yet reported")).toMatch(/data-agreement="0"[\s\S]*player reports/);
  expect(out).not.toContain("3 of 3 installs agree");
  expect(out).toContain("Fewer than three installs have found it in the game client title list yet.");
  expect(out).toContain("The game files list it.");
  expect(out).toContain("The name is shown from the game files; players have not reported it yet.");
  expect(out).not.toContain("It has no agreed name yet");
  expect(out).toContain("Found in game files, unconfirmed");
  expect(out).toContain("No achievement is linked to it yet.");
  expect(needOf(out)).toContain('data-agreement="0"');
  expect((await meta("8-champion")).description).toContain("Found in game files, unconfirmed");
});

test("a title two installs reported shows a meter at two, and stays unconfirmed", async () => {
  const two = ["one", "two"].map((i) => title(`reporter-${i}`, 8, "%s, Champion"));
  const state = foldCompletion(emptyCompletion(), [{ records: [...agreed(144, "Bloodsail Admiral %s"), ...two], grants: [] }]);
  store.loadCompletion.mockResolvedValue({ state, dataAsOf: at });
  const out = await html("8-champion");
  expect(factOf(out, "Player reports")).toContain('data-agreement="2"');
  expect(factOf(out, "Player reports")).toContain("2 of 3");
  expect(out).toContain("Found in game files, unconfirmed");
  expect(out).not.toContain("3 of 3 installs agree");
});

test("a title three installs reported that the files do not list says so", async () => {
  game.titles = [];
  const out = await html("144-bloodsail-admiral");
  expect(out).toContain("No game file read so far lists it.");
  expect(out).toContain("Three installs agree it is in the game client title list, by this name. That list holds every title the client knows; it is not a report of anyone holding it.");
});

test("an id nothing lists is a 404 and a wrong slug redirects", async () => {
  await expect(html("999")).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(html("144")).rejects.toThrow("REDIRECT /database/titles/144-bloodsail-admiral");
  expect((await meta("999")).robots).toMatchObject({ index: false, follow: true });
});

test("the game's %s name slot reads as an example, Yourname in gray, on the page and in the title tag, and stays out of the slug", async () => {
  const out = await html("144-bloodsail-admiral");
  expect(out).not.toContain("%s");
  expect(out).toMatch(/<h1[^>]*>Bloodsail Admiral <span class="text-muted">Yourname<\/span><\/h1>/);
  expect(out).not.toContain("&lt;Name&gt;");
  expect((await meta("144-bloodsail-admiral")).title).toBe("Bloodsail Admiral Yourname (title)");
  expect(await html("8-champion")).toContain('<span class="text-muted">Yourname</span>, Champion');
  // The slug the site used before the fix still lands on the page.
  await expect(html("144-bloodsail-admiral-s")).rejects.toThrow("REDIRECT /database/titles/144-bloodsail-admiral");
  await expect(html("8-s-champion")).rejects.toThrow("REDIRECT /database/titles/8-champion");
});

test("a title page is a short one: In short, the ID and Open data are closed under Data details", async () => {
  const out = await html("144-bloodsail-admiral");
  expect(out).not.toContain('class="entity-layout');
  const [open, details] = out.split("<details");
  expect(open).not.toContain("In short");
  expect(open).not.toContain("data-open-data");
  expect(details).toMatch(/^(?![^>]*\bopen\b)[^>]*>.*Data details/);
  expect(details).toContain("In short");
  expect(details).toContain("data-open-data");
});

test("a title page links the titles next to it and the whole list", async () => {
  const more = /<nav data-slot="more"[\s\S]*?<\/nav>/.exec(await html("144-bloodsail-admiral"))?.[0] ?? "";
  expect(more).toContain("More titles");
  expect(more).toContain('href="/database/titles/8-champion"');
  expect(more).toContain('href="/database/titles"');
  expect(more).not.toContain("144-bloodsail-admiral");
});

test("a title the files place before the name is a prefix, and renders with a sample name in its place", async () => {
  const out = await html("144-bloodsail-admiral");
  expect(factOf(out, "Kind")).toBe("Prefix, before the name");
  expect(factOf(out, "Shown as")).toMatch(/Bloodsail Admiral <span class="text-muted">Yourname(?:\s|<[^>]*>)*\(a sample name\)/);
});

test("a title after the name is a suffix; one the files give no name slot claims neither", async () => {
  const suffix = await html("8-champion");
  expect(factOf(suffix, "Kind")).toBe("Suffix, after the name");
  expect(factOf(suffix, "Shown as")).toContain('<span class="text-muted">Yourname</span>, Champion');
  game.titles = [{ id: 9, name: "Plain" }];
  const plain = await html("9-plain");
  expect(plain).not.toMatch(/>Kind<\/dt>/);
  expect(plain).not.toMatch(/>Shown as<\/dt>/);
});

test("a confirmed title whose reported name lacks the slot still takes its kind from the files' name", async () => {
  const state = foldCompletion(emptyCompletion(), [{ records: agreed(144, "Bloodsail Admiral"), grants: [] }]);
  store.loadCompletion.mockResolvedValue({ state, dataAsOf: at });
  expect(factOf(await html("144-bloodsail-admiral"), "Kind")).toBe("Prefix, before the name");
});
