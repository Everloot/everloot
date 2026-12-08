// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { categoryCounts, CATEGORY_IDS, DEFAULT_URL_STATE, spotBox, type MapItems } from "@/lib/map-view";
import type { LeafletMapProps } from "@/components/map/LeafletMap";

// The map itself needs a real browser; a stand-in records what the view hands it.
const leaflet = vi.hoisted(() => ({ props: null as unknown as LeafletMapProps }));
vi.mock("next/dynamic", () => ({
  default: () => (props: LeafletMapProps) => { leaflet.props = props; return <div data-leaflet-stub />; },
}));
vi.mock("next/link", () => ({
  default: ({ children, onClick, onNavigate: _n, prefetch: _p, ...props }: { children: ReactNode; onClick?: (e: MouseEvent) => void; href: string; onNavigate?: unknown; prefetch?: unknown }) => (
    <a {...props} onClick={(e) => { onClick?.(e.nativeEvent); e.preventDefault(); }}>{children}</a>
  ),
}));

import WorldMapView, { SIDEBAR_KEY, type WorldMapViewProps } from "./WorldMapView";

const items: MapItems = {
  zones: [
    { mapId: 1411, name: "Durotar", x: 0, y: 0, width: 1000, height: 1000, heldBack: false },
    { mapId: 1413, name: "The Barrens", x: 1000, y: 0, width: 1000, height: 2000, heldBack: false },
  ],
  entrances: [{ id: "x", names: ["Ragefire Chasm"], raid: false, x: 400, y: 300, worldX: 1, worldY: 2 }],
  pins: [],
  treasures: [],
  flightMasters: [
    { id: "f1", name: "Orgrimmar, Durotar", x: 500, y: 100, heldBack: false },
    { id: "f2", name: "Crossroads, The Barrens", x: 1500, y: 800, heldBack: false },
  ],
  flightLines: [{ id: "l1", from: "f1", to: "f2", points: [[500, 100], [1500, 800]], heldBack: false }],
};
const base = { x: 0, y: 0, width: 2000, height: 2000 };
// The page carries no flight paths and only the first player points; the rest comes from the pins route.
const seedItems: MapItems = { ...items, flightLines: [] };
const pinSet = { entrances: items.entrances, flightMasters: items.flightMasters, flightLines: items.flightLines, pins: items.pins };
const props: WorldMapViewProps = {
  title: "WoW Forever World Map", name: "Kalimdor", continentId: 1,
  continents: [{ id: 0, name: "Eastern Kingdoms" }, { id: 1, name: "Kalimdor" }],
  base, items: seedItems, pinsUrl: "/api/map/pins?continent=1", cellsUrl: "/api/map/cells?continent=1",
  seed: { counts: categoryCounts(items, false), pins: { npc: 0, vendor: 0 } }, candidates: [],
  zonePages: { 1411: "/database/zones/1411-durotar" }, url: DEFAULT_URL_STATE,
  spoilers: false, spoilerHref: "/map/kalimdor?spoilers=1", marker: null, zoneId: null,
  view: { at: null, zoom: null, pin: null },
};
const answer = (body: unknown) => vi.fn(async (_url: string) => ({ ok: true, json: async () => body }));
let fetcher = answer({ ok: true, ...pinSet });

let container: HTMLDivElement;
let root: Root;
const mount = async (p: Partial<WorldMapViewProps> = {}) => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<WorldMapView {...props} {...p} />));
  // The pins route answers.
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
};
const unmount = async () => {
  await act(async () => root.unmount());
  container.remove();
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  window.history.replaceState(null, "", "/map");
  fetcher = answer({ ok: true, ...pinSet });
  vi.stubGlobal("fetch", fetcher);
  // jsdom lays nothing out; anything rendered counts as on screen.
  Object.defineProperty(HTMLElement.prototype, "offsetParent", { configurable: true, get() { return this.isConnected ? document.body : null; } });
});
afterEach(async () => {
  if (container?.isConnected) await unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// jsdom's import.meta.url is not a file URL; vitest runs from web/.
const source = (path: string) => resolve(process.cwd(), "src", path);

const $ = <T extends Element = HTMLElement>(sel: string) => container.querySelector<T>(sel)!;
const button = (label: string, scope: ParentNode = container) =>
  Array.from(scope.querySelectorAll("button")).find((b) => b.getAttribute("aria-label") === label || (b.querySelector("[data-copy-labels] > span") ?? b).textContent?.trim() === label)!;
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const shell = () => $("[data-map-shell]");
const panel = () => $("#map-panel");

test("a coordinate pin from the URL renders a marker and survives camera changes", async () => {
  window.history.replaceState(null, "", "/map?pin=25,40&keep=yes");
  await mount({ coordinatePin: new URLSearchParams(window.location.search).get("pin")! });
  expect(leaflet.props.marker).toMatchObject({ x: 500, y: 800 });
  expect(leaflet.props.initial).toEqual({ fit: spotBox(500, 800) });
  vi.useFakeTimers();
  await act(async () => leaflet.props.onView({ x: 600, y: 900, zoom: 1 }));
  await act(async () => vi.advanceTimersByTime(300));
  expect(new URLSearchParams(window.location.search).get("pin")).toBe("25,40");
  expect(new URLSearchParams(window.location.search).get("keep")).toBe("yes");
  await click(button("Clear pin"));
  expect(leaflet.props.marker).toBeNull();
  expect(new URLSearchParams(window.location.search).has("pin")).toBe(false);
});

test("keyboard button and direct placement write a pin without losing other parameters", async () => {
  window.history.replaceState(null, "", "/map?keep=yes&spoilers=1");
  await mount();
  await act(async () => leaflet.props.onView({ x: 500, y: 800, zoom: 1 }));
  button("Pin map centre").focus();
  await click(button("Pin map centre"));
  expect(leaflet.props.marker).toMatchObject({ x: 500, y: 800 });
  expect(new URLSearchParams(window.location.search).get("pin")).toBe("25,40");
  await act(async () => leaflet.props.onPin(100, 200));
  expect(new URLSearchParams(window.location.search).get("pin")).toBe("5,10");
  expect(new URLSearchParams(window.location.search).get("keep")).toBe("yes");
  expect(new URLSearchParams(window.location.search).get("spoilers")).toBe("1");
});

test.each(["bad", "101,20"])("invalid coordinate pin %s renders safely", async (coordinatePin) => {
  await mount({ coordinatePin });
  expect(leaflet.props.marker).toBeNull();
  expect(button("Clear pin")).toBeUndefined();
});

test("hover outside a zone uses the game's continent bounds", async () => {
  await mount({ coordinateBounds: { x: -1000, y: -1000, width: 4000, height: 4000 } });
  await act(async () => leaflet.props.onHover({ x: -500, y: -500 }));
  expect($("[data-coordinates]").textContent).toBe("Kalimdor 12.5, 12.5");
});
test("the hover readout and the zone in focus name the creature level range players saw, with the source on hover", async () => {
  const zones = [{ ...items.zones[0]!, levels: { min: 1, max: 10 } }, items.zones[1]!];
  await mount({ items: { ...seedItems, zones }, zoneId: 1411 });
  await act(async () => leaflet.props.onHover({ x: 250, y: 400 }));
  expect($("[data-coordinates]").textContent).toBe("Durotar 25, 40 · Levels 1–10");
  const focus = $("[data-map-zone-levels]");
  expect(focus.textContent).toBe("Levels 1–10");
  expect(focus.getAttribute("title")).toContain("creatures players saw here");
  // A zone with no range: coordinates only, and no levels line.
  await act(async () => leaflet.props.onHover({ x: 1500, y: 400 }));
  expect($("[data-coordinates]").textContent).toBe("The Barrens 50, 20");
});
test("pointer coordinates update without rendering the surrounding map view", async () => {
  await mount();
  const before = leaflet.props;
  await act(async () => before.onHover({ x: 250, y: 400 }));
  expect($("[data-coordinates]").textContent).toContain("Durotar 25, 40");
  expect(leaflet.props).toBe(before);
  await act(async () => before.onHover(null));
  expect($("[data-coordinates]").textContent).toContain("Move over the map");
});
const listRows = (id: string) => Array.from(container.querySelectorAll(`[aria-labelledby="${id}"] li`)).map((li) => li.textContent ?? "");

test("the desk sidebar collapses to a rail, and this browser remembers it", async () => {
  await mount();
  expect(shell().hasAttribute("data-collapsed")).toBe(false);
  await click(button("Collapse the sidebar"));
  expect(shell().hasAttribute("data-collapsed")).toBe(true);
  expect(localStorage.getItem(SIDEBAR_KEY)).toBe("collapsed");

  // A new visit opens collapsed.
  await unmount();
  await mount();
  expect(shell().hasAttribute("data-collapsed")).toBe(true);

  // The rail's buttons open it again: Search opens it on the field.
  await click(button("Search the map", $("[data-map-rail]")));
  expect(shell().hasAttribute("data-collapsed")).toBe(false);
  expect(localStorage.getItem(SIDEBAR_KEY)).toBeNull();
  expect(document.activeElement).toBe($("#map-search"));
});

test("Show all and Hide all switch every category; the map and the list follow the same switches", async () => {
  await mount();
  const boxes = () => Array.from(container.querySelectorAll<HTMLInputElement>("fieldset input[type=checkbox]"));
  expect(boxes()).toHaveLength(CATEGORY_IDS.length);
  expect(boxes().every((b) => b.checked)).toBe(true);
  expect(button("Show all").disabled).toBe(true);

  await click(button("Hide all"));
  expect(boxes().every((b) => !b.checked)).toBe(true);
  expect(leaflet.props.items).toEqual({ zones: [], entrances: [], pins: [], treasures: [], flightMasters: [], flightLines: [] });
  expect(listRows("map-list-entrances")).toEqual([]);
  expect($("[aria-labelledby=map-list-entrances]").textContent).toContain("This category is off.");

  await click(button("Show all"));
  expect(boxes().every((b) => b.checked)).toBe(true);
  expect(leaflet.props.items.flightMasters).toHaveLength(2);
});

test("the List tab lists what the map draws, layer by layer, with counts to match", async () => {
  await mount();
  expect($("[data-map-list]").hidden).toBe(true);
  await click(button("List"));
  expect($("[data-map-list]").hidden).toBe(false);
  expect($("[data-map-categories]").hidden).toBe(true);

  const names = (rows: string[]) => rows.map((r) => r.replace(/Show on map$/, "").split(" · ")[0]!.trim());
  expect(names(listRows("map-list-flights"))).toEqual(leaflet.props.items.flightMasters.map((f) => f.name));
  expect(names(listRows("map-list-entrances"))).toEqual(leaflet.props.items.entrances.map((e) => e.names.join(", ")));
  expect(listRows("map-list-zones")).toEqual(["Durotar", "The Barrens"]);

  // Switch a layer off: it leaves the map and the list together.
  await click(button("Categories"));
  const entrances = Array.from(container.querySelectorAll("fieldset label")).find((l) => l.textContent?.startsWith("Dungeon entrances"))!;
  expect(entrances.textContent).toBe("Dungeon entrances, 1");
  await click(entrances.querySelector("input")!);
  expect(leaflet.props.items.entrances).toEqual([]);
  expect(listRows("map-list-entrances")).toEqual([]);
});

test("Show on map moves the map, opens the card with focus on it, and closing it gives focus back", async () => {
  await mount();
  await click(button("List"));
  const show = Array.from(container.querySelectorAll("[aria-labelledby=map-list-flights] button"))[0] as HTMLButtonElement;
  show.focus();
  await click(show);
  expect(leaflet.props.selectedId).toBe("f1");
  expect(leaflet.props.request?.box).toEqual(spotBox(500, 100));
  const card = $("[data-map-card]");
  expect(card.textContent).toContain("Orgrimmar, Durotar");
  expect(card.textContent).toContain("Durotar 50, 10");
  expect(document.activeElement).toBe(card);
  // The zone in view is named in the sidebar, with a way back to the whole continent.
  expect($("[data-map-zone]").textContent).toContain("Durotar");

  await click(button("Close", card));
  expect(container.querySelector("[data-map-card]")).toBeNull();
  expect(document.activeElement).toBe(show);
});

test("a phone's bar opens each sheet; Escape closes it and focus goes back to the bar", async () => {
  await mount();
  const bar = $("[data-map-bar]");
  expect(panel().hasAttribute("data-open")).toBe(false);

  await click(button("List", bar));
  expect(panel().hasAttribute("data-open")).toBe(true);
  expect(button("List", bar).getAttribute("aria-expanded")).toBe("true");
  expect($("[data-map-list]").hidden).toBe(false);
  expect(document.activeElement).toBe(panel());

  await act(async () => { panel().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(panel().hasAttribute("data-open")).toBe(false);
  expect(document.activeElement).toBe(button("List", bar));

  // Search: the field alone, focused.
  await click(button("Search", bar));
  expect(panel().getAttribute("data-mode")).toBe("search");
  expect(document.activeElement).toBe($("#map-search"));

  // The handle: tapped (or Enter) it goes full height, again back to half.
  const handle = button("Full height");
  await act(async () => { handle.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })); });
  expect(panel().hasAttribute("data-full")).toBe(true);

  // Choosing a result makes way for the card.
  await act(async () => {
    const input = $<HTMLInputElement>("#map-search");
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, "ragefire");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click(button("Ragefire ChasmDungeon entrance"));
  expect(panel().hasAttribute("data-open")).toBe(false);
  expect(leaflet.props.selectedId).toBe("ex");
});

test("the address keeps an old link's parts and adds the camera; an old at/z link opens where it says", async () => {
  vi.useFakeTimers();
  window.history.replaceState(null, "", "/map?zone=1411&spoilers=1");
  await mount({ view: { at: [-512, 1830], zoom: 1.5, pin: "f1" } });
  expect(leaflet.props.initial).toEqual({ x: -512, y: 1830, zoom: 1.5 });
  await act(async () => { leaflet.props.onView({ x: 640.4, y: 320.6, zoom: 2.123 }); vi.advanceTimersByTime(300); });
  expect(window.location.search).toBe("?zone=1411&spoilers=1&at=640%2C321&z=2.12&pin=f1");
});

test("the pins come from the pins route, not the page: flight paths and points appear once it answers", async () => {
  let reply!: (v: unknown) => void;
  fetcher = vi.fn(() => new Promise((resolve) => { reply = resolve; }) as never);
  vi.stubGlobal("fetch", fetcher);
  await mount();
  expect(fetcher).toHaveBeenCalledWith("/api/map/pins?continent=1");
  // Until then the page's own items: entrances and flight masters, no flight paths; the counts are the page's.
  expect(leaflet.props.items.flightLines).toEqual([]);
  expect(leaflet.props.items.flightMasters).toHaveLength(2);
  const count = (name: string) => Array.from(container.querySelectorAll("fieldset label")).find((l) => l.textContent?.startsWith(name))!.textContent;
  expect(count("Flight paths")).toBe("Flight paths, 1");
  await act(async () => { reply({ ok: true, json: async () => ({ ok: true, ...pinSet }) }); await Promise.resolve(); await Promise.resolve(); });
  expect(leaflet.props.items.flightLines.map((l) => l.id)).toEqual(["l1"]);
  expect(container.textContent).not.toContain("did not load");
});

test("a pins route that fails says so and keeps the page's items", async () => {
  fetcher = vi.fn(async () => ({ ok: false, json: async () => ({}) })) as never;
  vi.stubGlobal("fetch", fetcher);
  await mount();
  expect($("[data-map-meta]").textContent).toContain("Flight paths and player points did not load.");
  expect(leaflet.props.items.flightMasters).toHaveLength(2);
});

test("categories that wait for uploads are listed with their zero, greyed, with the addon named once per group", async () => {
  await mount({ candidates: [{ category: "npc", mapId: 1411, count: 2 }] });
  const row = (name: string) => Array.from(container.querySelectorAll("fieldset label")).find((l) => l.textContent?.startsWith(name))!;
  for (const name of ["Herbs", "Ore", "Chests and treasure", "Trainers", "Vendors"]) {
    expect(row(name).querySelector("input")!.disabled, name).toBe(true);
    const note = document.getElementById(row(name).querySelector("input")!.getAttribute("aria-describedby")!)!;
    expect(note.textContent, name).toBe("waiting for player uploads");
  }
  // Seen by 1 or 2 installs: a count, never a pin.
  const npc = row("Other NPCs").querySelector("input")!;
  expect(document.getElementById(npc.getAttribute("aria-describedby")!)!.textContent).toBe("2 places seen by 1 or 2 installs");
  expect(leaflet.props.items.pins).toEqual([]);
  expect(row("Flight masters").querySelector("input")!.disabled).toBe(false);
  for (const group of ["services", "gathering"]) expect($(`[data-category-group=${group}] a[href="/addon"]`)).not.toBeNull();
  for (const group of ["travel", "instances", "places"]) expect(container.querySelector(`[data-category-group=${group}] a[href="/addon"]`)).toBeNull();
});

test("a phone's List sheet puts view=list in the address only while it is open", async () => {
  vi.useFakeTimers();
  await mount();
  const bar = $("[data-map-bar]");
  const view = async () => { await act(async () => { vi.advanceTimersByTime(300); }); return new URLSearchParams(window.location.search).get("view"); };
  await click(button("List", bar));
  expect(await view()).toBe("list");
  await click(button("Close", panel()));
  expect(await view()).toBeNull();
  // Going to an item from the list closes the sheet the same way.
  await click(button("List", bar));
  expect(await view()).toBe("list");
  await click(Array.from($("[data-map-list]").querySelectorAll("button")).find((b) => b.textContent?.includes("Show on map"))!);
  expect(panel().hasAttribute("data-open")).toBe(false);
  expect(await view()).toBeNull();
});

test("the sidebar's state goes into the address and comes back from it", async () => {
  vi.useFakeTimers();
  window.history.replaceState(null, "", "/map/kalimdor?spoilers=1");
  await mount();
  const row = (name: string) => Array.from(container.querySelectorAll("fieldset label")).find((l) => l.textContent?.startsWith(name))!.querySelector("input")!;
  await click(row("Flight paths"));
  await act(async () => { vi.advanceTimersByTime(300); });
  expect(new URLSearchParams(window.location.search).get("show")).toBe(CATEGORY_IDS.filter((id) => id !== "path").join(","));
  await click(button("List"));
  await act(async () => {
    const input = $<HTMLInputElement>("#map-search");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "orgri");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { vi.advanceTimersByTime(300); });
  const q = new URLSearchParams(window.location.search);
  expect(q.get("view")).toBe("list");
  expect(q.get("q")).toBe("orgri");
  expect(q.get("spoilers")).toBe("1");
  // The continent tabs carry it along.
  expect(container.querySelector('a[href^="/map/eastern-kingdoms?"]')!.getAttribute("href")).toBe(`/map/eastern-kingdoms?show=${encodeURIComponent(CATEGORY_IDS.filter((id) => id !== "path").join(","))}&view=list`);

  // A link with that state opens the same sidebar.
  await unmount();
  await mount({ url: { show: { ...DEFAULT_URL_STATE.show, path: false }, q: "orgri", tab: "list" } });
  expect(row("Flight paths").checked).toBe(false);
  expect($("[data-map-list]").hidden).toBe(false);
  expect($<HTMLInputElement>("#map-search").value).toBe("orgri");
  expect(container.querySelector('[aria-label="Search results"]')!.textContent).toContain("Orgrimmar, Durotar");
});

// Lines with their times, each way, as the pins route answers them: f1 to f2 direct is slow; f1-f3-f2 is quicker and cheaper.
const timedLines: MapItems["flightLines"] = [
  { id: "l1", from: "f1", to: "f2", points: [[500, 100], [1500, 800]], heldBack: false, cost: 330, seconds: 400, back: { cost: 330, seconds: 400, points: [[1500, 800], [500, 100]] } },
  { id: "l2", from: "f1", to: "f3", points: [[500, 100], [900, 900]], heldBack: false, cost: 110, seconds: 100, back: { cost: 110, seconds: 100, points: [[900, 900], [500, 100]] } },
  { id: "l3", from: "f3", to: "f2", points: [[900, 900], [1500, 800]], heldBack: false, cost: 110, seconds: 160 },
  // A post flown from, never to.
  { id: "l4", from: "f4", to: "f1", points: [[100, 100], [500, 100]], heldBack: false, cost: 50, seconds: 20 },
];
const timedMasters: MapItems["flightMasters"] = [
  ...items.flightMasters,
  { id: "f3", name: "Ratchet, The Barrens", x: 900, y: 900, heldBack: false },
  { id: "f4", name: "Lonely Post, Durotar", x: 100, y: 100, heldBack: false },
];
/** The text a screen reader gets: the coins' pictures (aria-hidden) left out. */
const readable = (el: Element) => {
  const copy = el.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent ?? "";
};
const pick = async (label: "From" | "To", value: string) => {
  const select = Array.from(container.querySelectorAll<HTMLSelectElement>("[data-map-flight] select")).find((s) => s.closest("label")?.textContent?.startsWith(label))!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
};

test("the flight picker names the time, the cost and the way the game flies, draws it, and keeps it in the address", async () => {
  vi.useFakeTimers();
  fetcher = answer({ ok: true, ...pinSet, flightMasters: timedMasters, flightLines: timedLines });
  vi.stubGlobal("fetch", fetcher);
  await mount({ items: { ...seedItems, flightMasters: timedMasters }, seed: { counts: categoryCounts({ ...items, flightMasters: timedMasters, flightLines: timedLines }, false), pins: { npc: 0, vendor: 0 } } });
  // The pickers list every flight master, with the page's own list before the pins answer.
  const options = Array.from(container.querySelectorAll("[data-map-flight] select")[0]!.querySelectorAll("option")).map((o) => o.textContent);
  expect(options).toEqual(["Choose a flight master", "Crossroads, The Barrens", "Lonely Post, Durotar", "Orgrimmar, Durotar", "Ratchet, The Barrens"]);
  expect($("[data-map-flight-answer]").textContent).toBe("");

  await pick("From", "f1");
  await pick("To", "f2");
  const answerBox = $("[data-map-flight-answer]");
  expect(answerBox.querySelector("[data-map-flight-total]")!.textContent).toContain("about 4 min 20 s");
  expect(answerBox.querySelector("[data-map-flight-total]")!.textContent).toContain("2 flights");
  expect(readable(answerBox.querySelector("[data-map-flight-total]")!)).toBe("about 4 min 20 s · 2 silver 20 copper · 2 flights");
  expect(Array.from(answerBox.querySelectorAll("[data-map-flight-hops] li")).map(readable)).toEqual([
    "Orgrimmar, Durotar to Ratchet, The Barrens · about 1 min 40 s · 1 silver 10 copper",
    "Ratchet, The Barrens to Crossroads, The Barrens · about 2 min 40 s · 1 silver 10 copper",
  ]);
  // The map draws the hops and fits them to the view.
  expect(leaflet.props.route).toEqual([[[500, 100], [900, 900]], [[900, 900], [1500, 800]]]);
  expect(leaflet.props.request?.box).toEqual({ x: 500, y: 100, width: 1000, height: 800 });
  await act(async () => { vi.advanceTimersByTime(300); });
  const q = new URLSearchParams(window.location.search);
  expect([q.get("from"), q.get("to")]).toEqual(["f1", "f2"]);

  // Swapped: the one-way flight from Ratchet to the Crossroads cannot be flown back, so the way back is the direct flight.
  await click(button("Swap"));
  expect($("[data-map-flight-total]").textContent).toContain("about 6 min 40 s");
  expect($("[data-map-flight-total]").textContent).toContain("a direct flight");
  expect(leaflet.props.route).toEqual([[[1500, 800], [500, 100]]]);

  // Nothing joins two masters when the only flight runs the other way.
  await pick("From", "f1");
  await pick("To", "f4");
  expect($("[data-map-flight-answer]").textContent).toContain("No chain of flights joins these two.");
  expect(leaflet.props.route).toBeNull();

  await click(button("Clear"));
  expect($("[data-map-flight-answer]").textContent).toBe("");
  await act(async () => { vi.advanceTimersByTime(300); });
  expect(new URLSearchParams(window.location.search).has("from")).toBe(false);
});

test("a link with from and to opens on that flight once the pins answer; an answer without times says so", async () => {
  fetcher = answer({ ok: true, ...pinSet, flightMasters: timedMasters, flightLines: timedLines });
  vi.stubGlobal("fetch", fetcher);
  await mount({ items: { ...seedItems, flightMasters: timedMasters }, url: { ...DEFAULT_URL_STATE, from: "f1", to: "f3" } });
  expect(Array.from(container.querySelectorAll<HTMLSelectElement>("[data-map-flight] select")).map((s) => s.value)).toEqual(["f1", "f3"]);
  expect($("[data-map-flight-total]").textContent).toContain("about 1 min 40 s");
  expect(leaflet.props.request?.box).toEqual({ x: 500, y: 100, width: 400, height: 800 });

  // The pins route's answer from before the lines carried a time: lines, but no way to time a flight.
  await unmount();
  fetcher = answer({ ok: true, ...pinSet });
  vi.stubGlobal("fetch", fetcher);
  await mount({ url: { ...DEFAULT_URL_STATE, from: "f1", to: "f2" } });
  expect($("[data-map-flight-answer]").textContent).toContain("The flight times did not load.");
  expect(leaflet.props.route).toBeNull();
});

test("going to a zone adds a history entry; Back returns to the whole continent", async () => {
  window.history.replaceState(null, "", "/map/kalimdor");
  const before = window.history.length;
  await mount();
  await click(button("List"));
  const durotar = Array.from(container.querySelectorAll("[aria-labelledby=map-list-zones] a")).find((a) => a.textContent === "Durotar")!;
  await click(durotar);
  expect(window.history.length).toBe(before + 1);
  expect(window.location.search).toBe("?zone=1411");
  expect($("[data-map-zone]").textContent).toContain("Durotar");
  expect(leaflet.props.request?.box).toMatchObject({ x: 0, y: 0, width: 1000, height: 1000 });

  await act(async () => {
    window.history.replaceState(window.history.state, "", "/map/kalimdor");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(container.querySelector("[data-map-zone]")).toBeNull();
  expect(leaflet.props.request?.box).toEqual(base);

  // And Forward to the zone again.
  await act(async () => {
    window.history.replaceState(window.history.state, "", "/map/kalimdor?zone=1413");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect($("[data-map-zone]").textContent).toContain("The Barrens");
  // "All of Kalimdor" is a new entry too.
  const length = window.history.length;
  await click(button("All of Kalimdor"));
  expect(window.history.length).toBe(length + 1);
  expect(window.location.search).toBe("");
});

test("the card: Copy link for the pin, and Open page by kind", async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  const vendor = { id: "vendor-9-1411", kind: "vendor" as const, npcId: 9, name: "Trader", mapId: 1411, zoneName: "Durotar", x: 300, y: 300, zoneX: 30, zoneY: 30, reporters: 3, heldBack: false };
  fetcher = answer({ ok: true, ...pinSet, pins: [vendor] });
  vi.stubGlobal("fetch", fetcher);
  await mount();
  const pick = async (id: string) => { await act(async () => leaflet.props.onSelect(id)); return $("[data-map-card]"); };

  let card = await pick("vendor-9-1411");
  expect(card.querySelector('a[href="/database/vendors/9"]')!.textContent).toBe("Open vendor page");
  await click(button("Copy link", card));
  expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}/map/kalimdor?pin=vendor-9-1411`);
  expect(card.textContent).toContain(`Copied: ${window.location.origin}/map/kalimdor?pin=vendor-9-1411`);

  // An entrance opens the page of the zone that holds it; a flight master has no page.
  card = await pick("ex");
  expect(card.querySelector('a[href="/database/zones/1411-durotar"]')!.textContent).toBe("Open zone page");
  card = await pick("f1");
  expect(Array.from(card.querySelectorAll("a")).map((a) => a.textContent)).toEqual([]);
  expect(button("Copy link", card)).toBeDefined();
});

test("a pin link to a point past what the page carried opens on it once the pins load", async () => {
  const far = { id: "npc-5-1413", kind: "npc" as const, npcId: 5, name: "Far Guard", mapId: 1413, zoneName: "The Barrens", x: 1500, y: 1500, zoneX: 50, zoneY: 75, reporters: 3, heldBack: false };
  fetcher = answer({ ok: true, ...pinSet, pins: [far] });
  vi.stubGlobal("fetch", fetcher);
  await mount({ view: { at: null, zoom: null, pin: "npc-5-1413" } });
  expect(leaflet.props.request?.box).toEqual(spotBox(1500, 1500));
  expect($("[data-map-card]").textContent).toContain("Far Guard");
  expect($("[data-map-card]").querySelector('a[href="/database/npcs/5"]')).not.toBeNull();
});

test("the legend's marks are the map's: the game's icon where the upload has one, the glyph elsewhere, and the map gets the same icons", async () => {
  const poi = { dungeon: "https://assets.example.test/b/poi/Dungeon.webp", flight: "https://assets.example.test/b/poi/TaxiNode_Neutral.webp" };
  await mount({ poi });
  const row = (name: string) => [...container.querySelectorAll("label")].find((l) => l.textContent?.includes(name))!;
  expect(row("Dungeon entrances").querySelector("img[data-swatch-icon]")?.getAttribute("src")).toBe(poi.dungeon);
  expect(row("Flight masters").querySelector("img[data-swatch-icon]")?.getAttribute("src")).toBe(poi.flight);
  // Raids have no piece in this upload: the glyph stays, and so does the pin's.
  expect(row("Raid entrances").querySelector("img")).toBeNull();
  expect(row("Raid entrances").querySelector("svg")).not.toBeNull();
  // The zones' mark is a drawn map, never a bare square that reads as a second checkbox beside the real one.
  expect(row("Zones").querySelector("svg rect")).toBeNull();
  expect(row("Zones").querySelector("svg path")).not.toBeNull();
  expect(leaflet.props.icons).toEqual(poi);
  await act(async () => root.unmount());
  await mount();
  expect(container.querySelector("img[data-swatch-icon]")).toBeNull();
  expect(leaflet.props.icons).toEqual({});
});

test("reduced motion: the sheet slides only when motion is welcome, and the global rule stops the rest", () => {
  const css = readFileSync(source("components/map/world-map.css"), "utf8").replace(/\r\n/g, "\n");
  const motionBlock = css.slice(css.indexOf("@media (max-width: 767.98px) and (prefers-reduced-motion: no-preference)"));
  // Every transition on the sheet lives inside the no-preference block.
  const sheetRules = css.split("\n").filter((l) => /transition:/.test(l) && /var\(--dur-(sheet|panel)\)/.test(l));
  expect(sheetRules.length).toBeGreaterThan(0);
  for (const rule of sheetRules) expect(motionBlock).toContain(rule);
  const globals = readFileSync(source("app/globals.css"), "utf8");
  expect(globals).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\*, ::before, ::after \{\s*animation: none !important;\s*transition: none !important;/);
  // Leaflet's own zoom and the fit to a chosen place skip their animation too.
  const leafletSource = readFileSync(source("components/map/LeafletMap.tsx"), "utf8");
  expect(leafletSource).toContain("zoomAnimation: !reducedMotion()");
  expect(leafletSource).toContain("animate: !reducedMotion()");
});

test("the frame never shows Leaflet's grey: the panel colour beats it, and the continent's picture bounds a zoom that fills the frame", () => {
  const css = readFileSync(source("components/map/world-map.css"), "utf8");
  // Leaflet's stylesheet loads later with the same one-class weight, so the panel colour needs the second class.
  expect(css).toMatch(/\.wm-map\.leaflet-container \{\s*background: rgb\(var\(--panel\)\);/);
  const leafletSource = readFileSync(source("components/map/LeafletMap.tsx"), "utf8");
  expect(leafletSource).toContain("p.art?.continent");
  expect(leafletSource).toContain("m.getBoundsZoom(limit, Boolean(picture))");
});

test("a spot's card copies a link in the zone's own coordinates and links the zone's pages", async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  await mount({ herbZones: [1411] });
  await act(async () => leaflet.props.onPoint(250, 400));
  const card = $("[data-map-card]");
  expect(card.querySelector('a[href="/database/zones/1411-durotar"]')!.textContent).toBe("Open zone page");
  expect(card.querySelector('a[href="/tools/professions/herbalism/gathering"]')!.textContent).toBe("Herbalism gathering");
  await click(button("Copy link", card));
  expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}/map?zone=1411&x=25&y=40`);
  // The Barrens has no herb spot 3 installs placed, so no gathering link.
  await act(async () => leaflet.props.onPoint(1500, 400));
  expect($("[data-map-card]").querySelector('a[href="/tools/professions/herbalism/gathering"]')).toBeNull();
});

test("a zone in focus links its zone page, and the gathering guide where players placed herb spots", async () => {
  await mount({ herbZones: [1411] });
  await act(async () => leaflet.props.onZone(1411));
  const links = $("[data-map-zone-links]");
  expect(Array.from(links.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
    ["Zone page", "/database/zones/1411-durotar"], ["Herbalism gathering", "/tools/professions/herbalism/gathering"],
  ]);
  await act(async () => leaflet.props.onZone(1413));
  expect(container.querySelector("[data-map-zone-links]")).toBeNull();
});

test("the side switch shows one side's flights, keeps neutral ones, and goes into the address", async () => {
  const sided = {
    ...pinSet,
    flightMasters: [
      { ...items.flightMasters[0]!, faction: "horde" as const },
      { ...items.flightMasters[1]!, faction: "both" as const },
      { id: "f3", name: "Outpost, Durotar", x: 200, y: 200, heldBack: false, faction: "alliance" as const },
    ],
    flightLines: [{ ...items.flightLines[0]!, faction: "horde" as const }],
  };
  fetcher = answer({ ok: true, ...sided });
  vi.stubGlobal("fetch", fetcher);
  vi.useFakeTimers();
  await mount();
  const names = () => leaflet.props.items.flightMasters.map((f) => f.id);
  expect(names()).toEqual(["f1", "f2", "f3"]);
  await click(button("Alliance"));
  expect(names()).toEqual(["f2", "f3"]);
  expect(leaflet.props.items.flightLines).toEqual([]);
  await act(async () => vi.advanceTimersByTime(300));
  expect(new URLSearchParams(window.location.search).get("side")).toBe("alliance");
  await click(button("Horde"));
  expect(names()).toEqual(["f1", "f2"]);
  expect(leaflet.props.items.flightLines.map((l) => l.id)).toEqual(["l1"]);
  await click(button("Both sides"));
  await act(async () => vi.advanceTimersByTime(300));
  expect(new URLSearchParams(window.location.search).has("side")).toBe(false);
});

test("without sides in the files there is no side switch", async () => {
  await mount();
  expect(container.querySelector("[data-map-side]")).toBeNull();
});

const cellBody = {
  ok: true, step: 2, stored: true,
  mobs: {
    all: [
      { mapId: 1411, i: 5, j: 2, count: 12, installs: 3, top: [{ id: 7, name: "Scorpid Worker", count: 8 }, { id: 9, name: null, count: 4 }] },
      { mapId: 1413, i: 0, j: 0, count: 3, installs: 2, top: [] },
    ],
    "6-10": [{ mapId: 1411, i: 5, j: 2, count: 9, installs: 3, top: [{ id: 7, name: "Scorpid Worker", count: 8 }] }],
  },
  gathers: { herb: [{ mapId: 1413, i: 10, j: 10, count: 4, installs: 2, top: [{ id: 100, name: "Peacebloom", count: 4 }] }], ore: [], fishing: [] },
};
/** The pins route and the cells route, each with its own answer. */
const routes = (cells: unknown = cellBody) => vi.fn(async (url: string) => ({ ok: true, json: async () => (url.includes("/cells") ? cells : { ok: true, ...pinSet }) }));
const selectOf = (label: string) => Array.from(container.querySelectorAll("[data-map-layers] label")).find((l) => l.textContent?.startsWith(label))!.querySelector("select")!;
const choose = (sel: HTMLSelectElement, value: string) => act(async () => {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
  setter.call(sel, value);
  sel.dispatchEvent(new Event("change", { bubbles: true }));
});
/** The cells route answers: the fetch, its body and the state it sets each take a turn. */
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });

test("choosing a layer fetches the squares once, draws them with a legend, filters mobs by level, and goes into the address", async () => {
  const fetcher = routes();
  vi.stubGlobal("fetch", fetcher);
  vi.useFakeTimers();
  await mount();
  // Nothing is fetched and nothing drawn until a layer is chosen; the chooser's words are plain.
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["/api/map/pins?continent=1"]);
  expect(leaflet.props.cells).toEqual([]);
  expect(Array.from(selectOf("Layer").options).map((o) => o.textContent)).toEqual(["Off", "Where mobs are", "Herbs", "Veins", "Fishing spots"]);
  expect(container.querySelector("[data-map-layers]")!.textContent).not.toMatch(/density|heat|aggregate/i);

  await choose(selectOf("Layer"), "mobs");
  await settle();
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["/api/map/pins?continent=1", "/api/map/cells?continent=1"]);
  // Durotar is 1000 yards square: a 2% cell is 20 yards; the cell (5, 2) starts at (100, 40).
  expect(leaflet.props.cells).toEqual([
    { id: "c1411-5-2", x: 100, y: 40, width: 20, height: 20, count: 12, step: 2, label: "12 sightings: Scorpid Worker, NPC 9" },
    { id: "c1413-0-0", x: 1000, y: 0, width: 20, height: 40, count: 3, step: 1, label: "3 sightings" },
  ]);
  const legend = () => Array.from(container.querySelectorAll("[data-cell-legend] li")).map((li) => li.textContent);
  expect(legend()).toEqual(["3–11 sightings", "12 or more sightings", "2 squares on this continent"]);
  expect(container.querySelectorAll("[data-cell-legend] .wm-cell-swatch.wm-cell-2")).toHaveLength(1);
  expect(Array.from(selectOf("Mob level").options).map((o) => o.textContent)).toEqual(["Any level", "Level 6–10"]);

  await choose(selectOf("Mob level"), "6-10");
  expect(leaflet.props.cells!.map((c) => [c.id, c.count])).toEqual([["c1411-5-2", 9]]);
  await act(async () => vi.advanceTimersByTime(300));
  const q = () => new URLSearchParams(window.location.search);
  expect(q().get("layer")).toBe("mobs");
  expect(q().get("band")).toBe("6-10");

  // A gathering layer: its own squares, no level select, no second fetch.
  await choose(selectOf("Layer"), "herbs");
  expect(leaflet.props.cells!.map((c) => c.label)).toEqual(["4 sightings: Peacebloom"]);
  expect(container.querySelector("[data-map-layers]")!.textContent).not.toContain("Mob level");
  await act(async () => vi.advanceTimersByTime(300));
  expect(q().get("layer")).toBe("herbs");
  expect(q().has("band")).toBe(false);
  expect(fetcher).toHaveBeenCalledTimes(2);

  // A layer with nothing says so; Off clears the squares and the address.
  await choose(selectOf("Layer"), "veins");
  expect(leaflet.props.cells).toEqual([]);
  expect(container.querySelector("[data-layer-note]")!.textContent).toContain("No square has 3 sightings");
  await choose(selectOf("Layer"), "");
  expect(leaflet.props.cells).toEqual([]);
  expect(container.querySelector("[data-cell-legend]")).toBeNull();
  await act(async () => vi.advanceTimersByTime(300));
  expect(q().has("layer")).toBe(false);
});

test("a link with a layer opens on it, and a failed fetch is said and tried again on the next choice", async () => {
  const failing = vi.fn(async (url: string) => (url.includes("/cells") ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => ({ ok: true, ...pinSet }) }));
  vi.stubGlobal("fetch", failing);
  await mount({ url: { ...DEFAULT_URL_STATE, layer: "mobs", band: "6-10" } });
  await settle();
  expect(failing.mock.calls.map(([url]) => url)).toContain("/api/map/cells?continent=1");
  expect(container.querySelector("[data-layer-note]")!.textContent).toContain("did not load");
  expect(selectOf("Mob level").value).toBe("6-10");
  vi.stubGlobal("fetch", routes());
  await choose(selectOf("Layer"), "herbs");
  await settle();
  expect(leaflet.props.cells!.map((c) => c.label)).toEqual(["4 sightings: Peacebloom"]);
  expect(container.querySelector("[data-layer-note]")).toBeNull();
});
