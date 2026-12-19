// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi, type Mock } from "vitest";
import DocumentBoundary from "./DocumentBoundary";
import OptionalScripts from "./OptionalScripts";
import { PREFIXES, SERVED } from "@/lib/build-versions";

// The served version's prefix (/beta before launch, none once Live is served) shows the same pages. Read from the
// routing table, so the switch at launch changes no test here.
const underServed = (...paths: string[]) => (PREFIXES[SERVED.id] ? paths.map((p) => `${PREFIXES[SERVED.id]}${p}`) : []);

let pathname: string | null = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
const reload = vi.fn();
vi.mock("@/lib/document-boundary", async (actual) => ({ ...(await actual<object>()), reloadDocument: () => reload() }));

let root: Root | null = null;
let mounted: Mock<() => void>;

/** A page whose effect would read storage, as chat does. */
function Page() {
  useEffect(() => { mounted(); }, []);
  return <p>page</p>;
}

beforeEach(() => {
  mounted = vi.fn();
  reload.mockClear();
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

/** The document was loaded at `loadedAt` (null: the browser has no navigation entry); the app now shows `now`. */
function at(loadedAt: string | null, now: string | null) {
  vi.spyOn(performance, "getEntriesByType").mockImplementation((type) => (type === "navigation" && loadedAt !== null ? [{ name: `http://localhost:3000${loadedAt}` } as PerformanceEntry] : []));
  if (now !== null) window.history.replaceState(null, "", now);
  pathname = now;
}

async function mount(node: React.ReactNode) {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(node));
  return host;
}

test("a move from a public page to chat reloads the page, and chat never mounts in the public page's document", async () => {
  at("/", "/chat");
  const host = await mount(<DocumentBoundary><Page /></DocumentBoundary>);
  expect(mounted).not.toHaveBeenCalled();
  expect(host.textContent).toBe("");
  expect(reload).toHaveBeenCalledTimes(1);
});

test("a move from the account page to a public page reloads too, without mounting the public page first", async () => {
  at("/account", "/database/items");
  await mount(<DocumentBoundary><Page /></DocumentBoundary>);
  expect(mounted).not.toHaveBeenCalled();
  expect(reload).toHaveBeenCalledTimes(1);
});

test("moves on one side of the line, and the served version's prefix, show the page without a reload", async () => {
  const moves: [string, string][] = [["/chat", "/settings"], ["/", "/wiki"], ...underServed("/chat").map((p): [string, string] => ["/chat", p])];
  for (const [loadedAt, now] of moves) {
    at(loadedAt, now);
    await mount(<DocumentBoundary><Page /></DocumentBoundary>);
    act(() => root?.unmount());
  }
  expect(mounted).toHaveBeenCalledTimes(moves.length);
  expect(reload).not.toHaveBeenCalled();
});

test("without a navigation entry, the page the document opened on shows without a reload", async () => {
  at(null, "/chat");
  await mount(<DocumentBoundary><Page /></DocumentBoundary>);
  expect(mounted).toHaveBeenCalledTimes(1);
  expect(reload).not.toHaveBeenCalled();
});

test("the boundary hydrates the server's markup as it is", async () => {
  at("/chat", "/chat");
  const host = document.body.appendChild(document.createElement("div"));
  host.innerHTML = renderToString(<DocumentBoundary><Page /></DocumentBoundary>);
  const onRecoverableError = vi.fn();
  await act(async () => { root = hydrateRoot(host, <DocumentBoundary><Page /></DocumentBoundary>, { onRecoverableError }); });
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(mounted).toHaveBeenCalledTimes(1);
});

test("ads and analytics load on public pages only", async () => {
  const shown = async (loadedAt: string, now: string | null) => {
    at(loadedAt, now);
    const host = await mount(<OptionalScripts><span>scripts</span></OptionalScripts>);
    const text = host.textContent;
    act(() => root?.unmount());
    return text === "scripts";
  };
  expect(await shown("/", "/")).toBe(true);
  expect(await shown("/", "/database/items")).toBe(true);
  for (const path of ["/chat", "/account", "/settings", ...underServed("/account")]) expect(await shown(path, path), path).toBe(false);
  // Not in a protected page's document on its way to a public page, nor when the path is unknown.
  expect(await shown("/chat", "/")).toBe(false);
  expect(await shown("/", null)).toBe(false);
});

test("Plans on this device loads no ads, analytics or consent banner, and a move to or from it reloads first", async () => {
  for (const path of ["/tools/builds", ...underServed("/tools/builds")]) {
    at(path, path);
    const host = await mount(<OptionalScripts><span>scripts</span></OptionalScripts>);
    expect(host.textContent, path).toBe("");
    act(() => root?.unmount());
  }
  // From the calculator to the plans, and from the plans back to a plan in the calculator: neither page mounts in
  // the other's document.
  for (const [loadedAt, now] of [["/tools/talents/mage", "/tools/builds"], ["/tools/builds", "/tools/talents/mage"]] as const) {
    at(loadedAt, now);
    await mount(<DocumentBoundary><Page /></DocumentBoundary>);
    act(() => root?.unmount());
  }
  expect(mounted).not.toHaveBeenCalled();
  expect(reload).toHaveBeenCalledTimes(2);
  // The scripts stay out of the plans' document on its way to the calculator, too.
  at("/tools/builds", "/tools/talents/mage");
  const host = await mount(<OptionalScripts><span>scripts</span></OptionalScripts>);
  expect(host.textContent).toBe("");
});

test("Alts on this device loads no ads, analytics or consent banner, and a move to or from a public page reloads first", async () => {
  for (const path of ["/tools/alts", ...underServed("/tools/alts")]) {
    at(path, path);
    const host = await mount(<OptionalScripts><span>scripts</span></OptionalScripts>);
    expect(host.textContent, path).toBe("");
    act(() => root?.unmount());
  }
  for (const [loadedAt, now] of [["/tools", "/tools/alts"], ["/tools/alts", "/tools/talents/mage"]] as const) {
    at(loadedAt, now);
    await mount(<DocumentBoundary><Page /></DocumentBoundary>);
    act(() => root?.unmount());
  }
  expect(mounted).not.toHaveBeenCalled();
  expect(reload).toHaveBeenCalledTimes(2);
  // Between the two device pages there is no line to cross.
  at("/tools/builds", "/tools/alts");
  await mount(<DocumentBoundary><Page /></DocumentBoundary>);
  expect(mounted).toHaveBeenCalledTimes(1);
  expect(reload).toHaveBeenCalledTimes(2);
});

test("the Blizzard auction page loads no ads or analytics, and a move to it from any page with ads reloads first", async () => {
  for (const path of ["/blizzard-auctions/2589", ...underServed("/blizzard-auctions/2589"), "/realm-auctions/2589", ...underServed("/realm-auctions/2589")]) {
    at(path, path);
    const host = await mount(<OptionalScripts><span>scripts</span></OptionalScripts>);
    expect(host.textContent, path).toBe("");
    act(() => root?.unmount());
  }
  // From the item page (AdSense loaded) to the Blizzard page, from a protected page to it, and back to the item page.
  const moves = [["/database/items/2589", "/blizzard-auctions/2589"], ["/", "/blizzard-auctions/2589"], ["/chat", "/blizzard-auctions/2589"], ["/blizzard-auctions/2589", "/database/items/2589"], ["/database/items/2589", "/realm-auctions/2589"], ["/realm-auctions/2589", "/database/items/2589"]] as const;
  for (const [loadedAt, now] of moves) {
    at(loadedAt, now);
    const host = await mount(<DocumentBoundary><Page /></DocumentBoundary>);
    expect(host.textContent, now).toBe("");
    act(() => root?.unmount());
  }
  expect(mounted).not.toHaveBeenCalled();
  expect(reload).toHaveBeenCalledTimes(moves.length);
  // Between two Blizzard pages there is no line to cross.
  at("/blizzard-auctions/2589", "/blizzard-auctions/954");
  await mount(<DocumentBoundary><Page /></DocumentBoundary>);
  expect(mounted).toHaveBeenCalledTimes(1);
  expect(reload).toHaveBeenCalledTimes(moves.length);
});

test("writing a guide loads no ads, analytics or consent banner beside the drafts, and a move to or from the guides reloads first", async () => {
  for (const path of ["/guides/write", ...underServed("/guides/write")]) {
    at(path, path);
    const host = await mount(<OptionalScripts><span>scripts</span></OptionalScripts>);
    expect(host.textContent, path).toBe("");
    act(() => root?.unmount());
  }
  // From the guides to the writer, and from a draft's preview to a published guide: neither mounts in the other's document.
  for (const [loadedAt, now] of [["/guides", "/guides/write"], ["/guides/write", "/guides/frost-leveling"]] as const) {
    at(loadedAt, now);
    await mount(<DocumentBoundary><Page /></DocumentBoundary>);
    act(() => root?.unmount());
  }
  expect(mounted).not.toHaveBeenCalled();
  expect(reload).toHaveBeenCalledTimes(2);
  // The scripts stay out of the writer's document on its way to a guide, too.
  at("/guides/write", "/guides/frost-leveling");
  const host = await mount(<OptionalScripts><span>scripts</span></OptionalScripts>);
  expect(host.textContent).toBe("");
  act(() => root?.unmount());
  // Settings, where a handle is chosen, is on the same side.
  at("/settings", "/guides/write");
  await mount(<DocumentBoundary><Page /></DocumentBoundary>);
  expect(mounted).toHaveBeenCalledTimes(1);
  expect(reload).toHaveBeenCalledTimes(2);
});
