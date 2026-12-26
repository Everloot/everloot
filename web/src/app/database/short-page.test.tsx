import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";

/** A page we hold little about is short: what we know, what we still need and where to go next. */

const store = vi.hoisted(() => ({ loadCompletion: vi.fn(), loadCorpus: vi.fn() }));
vi.mock("@/lib/upload-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload-store")>()),
  uploadStore: {
    loadCorpus: store.loadCorpus,
    loadCompletion: store.loadCompletion,
    loadMarket: async () => ({ state: null, dataAsOf: null, unreachable: true }),
  },
}));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (url: string) => { throw new Error(`PERMANENT ${url}`); },
  redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); },
  useRouter: () => ({ push: () => {} }),
  usePathname: () => "/",
}));

const names = vi.hoisted(() => ({ files: new Map<number, string>() }));
vi.mock("@/lib/game-assets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/game-assets")>()),
  loadSpellNames: async () => ({ version: "x", names: names.files }),
}));

// The stored item view a mount's teaching items are named from; missing unless a test sets it.
const view = vi.hoisted(() => ({ stored: null as { agreed: Map<number, string>; dropped: Set<number> } | null }));
vi.mock("@/lib/item-view-store", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/item-view-store")>()), loadItemView: async () => view.stored }));

import { emptyCompletion } from "@kb/completion-rollup";
import AchievementPage from "./achievements/[id]/page";
import CurrencyPage, { generateMetadata as currencyMeta } from "./currencies/[id]/page";
import { EntityPage } from "./entity";
import FactionPage from "./factions/[id]/page";
import MountPage from "./mounts/[id]/page";
import PetPage, { generateMetadata as petMeta } from "./pets/[id]/page";
import { currencyEntries } from "@/lib/collectibles";
import { isShortPage, neighbours } from "./short-page";
import SpellPage from "./spells/[id]/page";
import TitlePage from "./titles/[id]/page";

beforeEach(() => {
  store.loadCorpus.mockReset().mockResolvedValue({ uploads: 0, records: [], dataAsOf: "2026-10-10T00:00:00.000Z" });
  store.loadCompletion.mockReset().mockResolvedValue({ state: emptyCompletion(), dataAsOf: null });
  names.files = new Map();
  view.stored = null;
});

const id = (value: string) => ({ params: Promise.resolve({ id: value }) });
const html = async (page: Promise<ReactNode>) => renderToStaticMarkup(await page);
const slot = (out: string, tag: string, name: string) => new RegExp(`<${tag} data-slot="${name}"[\\s\\S]*?</${tag}>`).exec(out)?.[0] ?? "";
/** What shows before a reader opens Data details, and what is inside it. */
const parts = (out: string) => { const at = out.indexOf("<details"); return { open: out.slice(0, at), details: out.slice(at) }; };

test("a page with no facts, one or two is short; one with more keeps the full layout", () => {
  expect(isShortPage([])).toBe(true);
  expect(isShortPage([null, false, "", undefined, 0])).toBe(true);
  expect(isShortPage(["a cost", null])).toBe(true);
  expect(isShortPage(["a cost", "a source"])).toBe(true);
  expect(isShortPage(["a cost", "a source", "a use"])).toBe(false);
});

test("neighbours follow the entry, wrap round the list, and never name the entry itself", () => {
  expect(neighbours(["a", "b", "c", "d"], (x) => x === "c", 2)).toEqual(["d", "a"]);
  expect(neighbours(["a", "b", "c"], (x) => x === "b")).toEqual(["c", "a"]);
  expect(neighbours(["a"], (x) => x === "a")).toEqual([]);
  expect(neighbours(["a", "b", "c"], (x) => x === "z", 2)).toEqual(["a", "b"]);
});

test("a page with no facts shows its name, what is needed and where to go, with no box, heading or list left empty", () => {
  const out = renderToStaticMarkup(EntityPage({
    name: "Nothing Known",
    header: { trail: [], title: "Nothing Known" },
    facts: [{ label: "ID", value: 7 }],
    short: { needs: ["How to get it."], path: "/database/pets/7-nothing-known", more: { heading: "More pets", all: { href: "/database/pets", name: "All companion pets" } } },
  }));
  const { open, details } = parts(out);
  expect(open).toMatch(/<h1[^>]*>Nothing Known<\/h1>/);
  expect(slot(open, "section", "need")).toContain("How to get it.");
  expect(slot(open, "section", "need")).toContain('href="/report?area=data&amp;page=%2Fdatabase%2Fpets%2F7-nothing-known"');
  expect(slot(open, "nav", "more")).toContain('href="/database/pets"');
  expect(slot(open, "nav", "more")).not.toContain("<ul");
  expect(open).not.toContain(">ID<");
  expect(details).toContain(">ID<");
});

test("a pet the files know by its spell alone is short, keeps its unconfirmed label, and guesses at nothing", async () => {
  const out = await html(PetPage(id("39-mechanical-squirrel")));
  const { open, details } = parts(out);
  expect(open).toContain("Found in game files, unconfirmed");
  expect(open).toContain('href="/database/spells/4055"');
  expect(slot(open, "section", "need")).toContain("How to get it.");
  expect(slot(open, "nav", "more").match(/href="\/database\/pets\/\d+/g)).toHaveLength(6);
  expect(slot(open, "nav", "more")).not.toContain("39-mechanical-squirrel");
  // No empty tooltip box, tab or section above the fold; the ID, the build and Copy for AI stay on the page.
  expect(out).not.toContain("entity-box");
  expect(out).not.toContain("data-empty-state");
  for (const kept of ["Data details", ">ID<", "Build", "Copy for AI", "Report wrong data"]) {
    expect(open, kept).not.toContain(kept);
    expect(details, kept).toContain(kept);
  }
  // Closed until a reader opens it.
  expect(details).toMatch(/^<details(?![^>]*\sopen)/);
});

test("Merchant's Favor links the page that prices a delivery; other currencies link none", async () => {
  const cost = 'href="/tools/professions/delivery-cost"';
  expect(slot(await html(CurrencyPage(id("3402-merchant-s-favor"))), "nav", "more")).toContain(cost);
  expect(await html(CurrencyPage(id("515-darkmoon-prize-ticket")))).not.toContain(cost);
});

test("a currency asks only for what its own text leaves out", async () => {
  // Every currency in the files has a text of its own, so each has its own list; a new one shows the general line.
  for (const c of currencyEntries()!) {
    const need = slot(await html(CurrencyPage(id(`${c.id}-${c.name.toLowerCase().replaceAll("'", "-").replaceAll(" ", "-")}`))), "section", "need");
    expect(need, c.name).toContain("<li>");
    expect(need, c.name).not.toContain("Anything the text above leaves out");
    // Awarded, gained or gained by: the text above the box already says how.
    if (/awarded for|gained by/i.test(c.description ?? "")) expect(need, c.name).not.toContain("How to earn it");
  }
});

test.each([
  ["faction", () => FactionPage(id("83-leatherworking-elemental"))],
  ["title", () => TitlePage(id("1277-blood-guard"))],
])("a %s whose reports could not be read says so, and never shows 0 of 3", async (_, page) => {
  expect(slot(await html(page()), "section", "need")).toContain('data-agreement="0"');
  store.loadCompletion.mockResolvedValue({ state: null, dataAsOf: null, unreachable: true });
  const out = await html(page());
  expect(slot(out, "section", "need")).toContain("Player reports could not be read just now.");
  expect(out).toContain("Unrecorded");
  for (const claim of ["data-agreement", "0 of 3", "No player has reported", "Fewer than three", "players have not reported"]) expect(out, claim).not.toContain(claim);
});

test("a short spell page names its source in view, and keeps the build under Data details", async () => {
  names.files = new Map([[1234, "Name Only"]]);
  const { open, details } = parts(await html(SpellPage(id("1234"))));
  expect(open).toMatch(/<h1[^>]*>Name Only<\/h1>/);
  expect(open).toContain("Found in game files, unconfirmed");
  expect(open.replaceAll(/<[^>]+>/g, " ")).not.toMatch(/\bbuild \d/i);
  expect(details).toContain("Build");
});

test("a faction only the files know is short; one that parents others, or is confirmed, keeps the full layout", async () => {
  const out = await html(FactionPage(id("83-leatherworking-elemental")));
  expect(slot(out, "section", "need")).toContain('data-agreement="0"');
  expect(out).not.toContain('role="tablist"');
  expect(await html(FactionPage(id("169-steamwheedle-cartel")))).not.toContain('data-slot="need"');
});

test("a page with plenty of facts keeps its full layout", async () => {
  for (const page of [SpellPage(id("2963")), AchievementPage(id("627-explore-dun-morogh"))]) {
    const out = await html(page);
    expect(out).not.toContain('data-slot="need"');
    expect(out).not.toContain("Data details");
    expect(out).toContain('data-slot="summary"');
  }
});

test("a mount says what is missing and names the three installs that confirm it", async () => {
  view.stored = { agreed: new Map(), dropped: new Set() };
  const out = await html(MountPage(id("6-brown-horse")));
  expect(slot(out, "section", "need")).toMatch(/Three installs|3 installs/);
  // The six after it, not itself.
  const more = slot(out, "nav", "more");
  expect(more).not.toContain("Brown Horse");
  expect(more.match(/href="\/database\/mounts\/\d+/g)).toHaveLength(6);
  // Items that could not be read are not missing: the full page says so where a reader sees it.
  view.stored = null;
  const unread = await html(MountPage(id("6-brown-horse")));
  expect(unread).toContain("Could not be read just now");
  expect(unread).not.toContain('data-slot="need"');
  expect(unread).not.toContain("the item that teaches it");
});

test("which pages search engines may list is the same as before", async () => {
  for (const meta of [await petMeta(id("39-mechanical-squirrel")), await currencyMeta(id("3402-merchant-s-favor"))]) expect(meta.robots).toEqual({ index: true, follow: true });
});
