// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ children, onNavigate: _onNavigate, prefetch: _prefetch, ...props }: { children: React.ReactNode; onNavigate?: () => void; prefetch?: boolean; href: string }) => <a {...props}>{children}</a>,
}));

import PeopleResults, { PEOPLE_PAGE_TIMEOUT_MS, PeopleTabCount } from "./PeopleResults";

let container: HTMLDivElement;
let root: Root;
let reply: { ok: boolean; body: unknown; never?: boolean };
let asked: { url: string; cache?: RequestCache }[];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  asked = [];
  reply = { ok: true, body: {} };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    asked.push({ url, cache: init?.cache });
    if (reply.never) return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))));
    return Promise.resolve({ ok: reply.ok, json: async () => reply.body });
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const show = async (q: string) => { await act(async () => root.render(<PeopleResults q={q} empty={<p>Nothing matches that.</p>} unasked={<p>No game results. <a href="/database/items">Items</a></p>} />)); };
const character = (name: string) => ({ type: "character", label: name, href: `/players/forever/pioneer/${name.toLowerCase()}`, meta: "Level 24 Shaman · Pioneer", exact: false });

test("the groups are asked for uncached and list each row with its link and meta line", async () => {
  reply.body = {
    characters: { results: [character("Thrallina")], total: 1 },
    guilds: { results: [{ type: "guild", label: "Thrall Fans", href: "/guilds/pioneer/thrall-fans", meta: "Pioneer · 4 members seen", exact: false }], total: 1 },
  };
  await show("thrall");
  expect(asked).toEqual([{ url: "/search/people?q=thrall&lookup=1", cache: "no-store" }]);
  expect(container.querySelector("#results-character")!.textContent).toContain("Characters (1)");
  expect(container.querySelector('#results-character a[href="/players/forever/pioneer/thrallina"]')!.textContent).toBe("Thrallina");
  expect(container.querySelector("#results-character")!.textContent).toContain("Level 24 Shaman · Pioneer");
  expect(container.querySelector('#results-guild a[href="/guilds/pioneer/thrall-fans"]')).not.toBeNull();
  expect(container.textContent).not.toContain("Nothing matches that.");
});

test("more than the group lists links to the full search on its own page, and a lookup that stopped at 25 says 25+", async () => {
  reply.body = { characters: { results: Array.from({ length: 8 }, (_, i) => character(`Thrall${"abcdefgh"[i]}`)), total: 25, capped: true }, guilds: { results: [], total: 0, capped: false } };
  await show("thrall");
  expect(container.querySelector("#results-character")!.textContent).toContain("Characters (25+)");
  expect(container.querySelector("#results-guild")).toBeNull();
  // Three rows first, so the item groups stay near; the button opens the rest in place and keeps the focus.
  const rows = () => container.querySelectorAll("#results-character tbody tr").length;
  const more = container.querySelector<HTMLButtonElement>("#results-character button")!;
  expect(rows()).toBe(3);
  expect(container.querySelector('a[href="/players?q=thrall"]')).toBeNull();
  expect([more.textContent, more.getAttribute("aria-expanded")]).toEqual(["Show 5 more characters", "false"]);
  more.focus();
  await act(async () => more.click());
  expect(rows()).toBe(8);
  expect([more.textContent, more.getAttribute("aria-expanded")]).toEqual(["Show fewer characters", "true"]);
  expect(document.activeElement).toBe(more);
  expect(container.querySelector('a[href="/players?q=thrall"]')!.textContent).toBe("More on Find a player");
});

test("two groups start at three rows each on a wide screen and one each on a phone", async () => {
  const guild = (name: string) => ({ type: "guild", label: name, href: `/guilds/pioneer/${name}`, meta: "Pioneer", exact: false });
  reply.body = { characters: { results: ["Tha", "Thb", "Thc", "Thd"].map(character), total: 4 }, guilds: { results: ["a", "b"].map(guild), total: 2 } };
  const rows = () => ["character", "guild"].map((t) => container.querySelectorAll(`#results-${t} tbody tr`).length);
  await show("th");
  expect(rows()).toEqual([1, 1]);
  await act(async () => root.unmount());
  root = createRoot(container);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  await show("th");
  expect(rows()).toEqual([3, 2]);
});

test("each group opens on a visible heading with its count, like the database groups above it", async () => {
  reply.body = { characters: { results: [character("Thrallina")], total: 1 } };
  await show("thrall");
  const h2 = container.querySelector("#results-character-heading")!;
  expect(h2.tagName).toBe("H2");
  expect(h2.className).not.toContain("sr-only");
  expect(h2.className).toContain("text-h2-sm");
  expect(h2.textContent).toBe("Characters (1)");
  // The table's own headers name the columns, as the other groups' do.
  expect([...container.querySelectorAll("#results-character th")].map((th) => th.textContent)).toEqual(["Name", "About"]);
});

test("no rows leave the page's own text; a failed or partial lookup never says nothing matched, and keeps the links", async () => {
  await show("zzz");
  expect(container.textContent).toBe("Nothing matches that.");
  // A failed lookup is not an answer: the page says so and keeps its own text.
  reply = { ok: false, body: null };
  await show("zzzz");
  expect(container.textContent).toBe("Characters and guilds could not be looked up right now. Try again in a minute.No game results. Items");
  reply = { ok: true, body: { characters: { results: [], total: 0 }, guilds: { results: [], total: 0 }, incomplete: true } };
  await show("zzzzz");
  expect(container.textContent).toContain("could not be looked up right now");
  expect(container.textContent).not.toContain("Nothing matches that.");
  expect(container.querySelector('a[href="/database/items"]')).not.toBeNull();
});

test("without JavaScript the page's own HTML has the links and no lasting loading line, and asks for no name", () => {
  const box = document.createElement("div");
  box.innerHTML = renderToString(<PeopleResults q="zuljinna" empty={<p>Nothing matches that.</p>} unasked={<p>No game results. <a href="/database/items">Items</a></p>} />);
  const fallback = box.querySelector("noscript")!;
  expect(fallback.innerHTML).toContain('href="/database/items"');
  expect(box.innerHTML).not.toContain("Nothing matches that.");
  // The loading line sits in the part a browser without JavaScript hides; the links do not.
  const hidden = box.querySelector('[class~="[@media(scripting:none)]:hidden"]')!;
  expect(hidden.contains(box.querySelector('[role="status"]'))).toBe(true);
  expect(hidden.contains(fallback)).toBe(false);
  expect(asked).toEqual([]);
});

test("while the answer is out the slot says it is searching, and a slow answer counts as failed after the page timeout", async () => {
  vi.useFakeTimers();
  try {
    reply.never = true;
    await show("slow");
    // Never "Nothing matches" first and then replaced, and never a blank page: a page with no database match says it
    // is still looking (/search?q=zzqxv stayed blank for seconds).
    expect(container.querySelector('[role="status"]')!.textContent).toBe("Looking for characters and guilds");
    expect(container.textContent).not.toContain("Nothing matches");
    await act(async () => { await vi.advanceTimersByTimeAsync(PEOPLE_PAGE_TIMEOUT_MS - 1); });
    expect(container.textContent).toBe("Looking for characters and guilds");
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(container.textContent).toMatch(/could not be looked up right now.*No game results\. Items$/);
  } finally {
    vi.useRealTimers();
  }
});

test("above database results the space is held while it waits and with names, and closes to one line without", async () => {
  const box = () => container.firstElementChild!;
  const line = () => container.querySelector('[role="status"]')!;
  const on = (q: string, kinds = {}) => act(async () => root.render(<PeopleResults q={q} {...kinds} />));
  reply.never = true;
  await on("slow");
  const announced = line();
  expect(announced.textContent).toBe("Looking for characters and guilds");
  expect(box().className).toContain("min-h-");
  // Without JavaScript no name can arrive, so no space waits for one.
  expect(box().className).toContain("scripting:none");
  reply = { ok: true, body: { characters: { results: [character("Thrallina")], total: 1 } } };
  await on("thrall");
  expect(box().className).toContain("min-h-");
  // The same line, so the change is announced; the groups say it on screen.
  expect(line()).toBe(announced);
  expect([announced.textContent, announced.className]).toEqual(["Found 1 character", "sr-only"]);
  reply.body = { characters: { results: [], total: 0 }, guilds: { results: [], total: 0 } };
  await on("zzz");
  expect(box().className).not.toContain("min-h-");
  expect(container.textContent).toBe("No characters or guilds match “zzz”.");
  await on("zzz two", { characters: false });
  expect(container.textContent).toBe("No guilds match “zzz two”.");
  reply = { ok: false, body: null };
  await on("zzzz", { characters: false });
  expect(box().className).not.toContain("min-h-");
  expect(container.textContent).toBe("Guilds could not be looked up right now. Try again in a minute.");
});

test("names that arrived while another lookup failed are shown, with a line that some may be missing", async () => {
  reply.body = { characters: { results: [character("Thrallina")], total: 1 }, guilds: { results: [], total: 0 }, incomplete: true };
  await show("thrall");
  expect(container.querySelector("#results-character a")!.textContent).toBe("Thrallina");
  expect(container.querySelector('[role="status"]')!.textContent).toBe("Some characters or guilds may be missing. Try again in a minute.");
  expect(container.querySelector('[role="status"]')!.className).not.toContain("sr-only");
});

test("the Characters and Guilds tabs take their counts from the same answer", async () => {
  reply.body = { characters: { results: [character("Thrallina"), character("Thrallo")], total: 2 }, guilds: { results: [], total: 25, capped: true } };
  await act(async () => root.render(<><span id="c"><PeopleTabCount q="thrall" kind="characters" /></span><span id="g"><PeopleTabCount q="thrall" kind="guilds" /></span><PeopleResults q="thrall" /></>));
  expect(container.querySelector("#c")!.textContent).toBe(" (2)");
  expect(container.querySelector("#g")!.textContent).toBe(" (25+)");
});
