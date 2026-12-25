// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

import { RealmHousePicker, realmHouseHref } from "./RealmHousePicker";
import RealmMemory, { REALM_MEMORY_KEY, rememberedChoice, rememberedHref } from "./RealmMemory";

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  localStorage.clear();
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

const saved = (value: unknown) => JSON.stringify(value);
const houses = ["alliance", "horde", "neutral"];

test("a remembered realm is used only when the page lists it, and its house only where the page offers it", () => {
  expect(rememberedChoice(saved({ realm: "forever", name: "Forever", house: "horde" }), ["forever"], houses)).toEqual({ realm: "forever", name: "Forever", house: "horde" });
  expect(rememberedChoice(saved({ realm: "forever", name: "Forever", house: "neutral" }), ["forever"], ["alliance", "horde"])).toEqual({ realm: "forever", name: "Forever", house: null });
  expect(rememberedChoice(saved({ realm: "gone", name: "Gone", house: "horde" }), ["forever"], houses)).toBeNull();
  for (const raw of [null, "", "{", saved(null), saved({ realm: 1, name: "x" }), saved({ realm: "forever" })]) expect(rememberedChoice(raw, ["forever"], houses), String(raw)).toBeNull();
});

test("the redirect keeps the page's parameters and anchor, and never replaces a house the link names", () => {
  const choice = { realm: "forever", name: "Forever", house: "horde" };
  expect(rememberedHref("https://everloot.app/tools/professions/alchemy?sort=-net#ahledger-margins", choice))
    .toBe("https://everloot.app/tools/professions/alchemy?sort=-net&realm=forever&house=horde#ahledger-margins");
  expect(rememberedHref("https://everloot.app/tools/bags?house=alliance", choice)).toBe("https://everloot.app/tools/bags?house=alliance&realm=forever");
  expect(rememberedHref("https://everloot.app/tools/bags", { ...choice, house: null })).toBe("https://everloot.app/tools/bags?realm=forever");
});

const two = [{ slug: "forever", name: "Forever" }, { slug: "other", name: "Other" }];
type Picker = Parameters<typeof RealmHousePicker>[0];
/** The picker as a page draws it: Disenchanting's `?realm=` links by default, the Auction House's paths in one case. */
async function draw(realm: string | null, house: Picker["house"], more: Partial<Picker> = {}) {
  await act(async () => root.render(<RealmHousePicker realms={two} realm={realm} house={house}
    href={(r, h) => realmHouseHref("/tools/disenchanting", { sort: "name" }, r, h)} remember="save" {...more} />));
}
/** Clicks one link without leaving the page. */
async function click(link: Element | null | undefined, event = new MouseEvent("click", { bubbles: true, cancelable: true })) {
  expect(link).toBeTruthy();
  const stay = (e: Event) => e.preventDefault();
  container.addEventListener(event.type, stay);
  await act(async () => { link!.dispatchEvent(event); });
  container.removeEventListener(event.type, stay);
}
const realmLink = (name: string) => [...container.querySelectorAll('[data-filter="realm"] a')].find((a) => a.textContent!.startsWith(name));
const houseTab = (name: string) => [...container.querySelectorAll('nav[aria-label="Auction house"] a')].find((a) => a.textContent!.startsWith(name));
const memory = () => JSON.parse(localStorage.getItem(REALM_MEMORY_KEY) ?? "null");

test("opening a direct link shows its realm and leaves the memory alone, on every kind of page", async () => {
  for (const remember of ["redirect", "link", "save"] as const) {
    localStorage.clear();
    await draw("other", "Alliance", { remember, linkBase: "/tools/auctions" });
    expect(realmLink("Other")?.textContent, remember).toContain("(selected)");
    expect(memory(), remember).toBeNull();
    localStorage.setItem(REALM_MEMORY_KEY, saved({ realm: "forever", name: "Forever", house: "horde" }));
    await draw("other", "Horde", { remember, linkBase: "/tools/auctions" });
    expect(memory(), remember).toEqual({ realm: "forever", name: "Forever", house: "horde" });
  }
});

test("a realm the player picks is saved with the house shown, and replaces an older one", async () => {
  await draw(null, null);
  await click(realmLink("Forever"));
  expect(memory()).toEqual({ realm: "forever", name: "Forever", house: null });
  await draw("forever", "Horde");
  await click(realmLink("Other"));
  expect(memory()).toEqual({ realm: "other", name: "Other", house: "horde" });
  // Picking the realm a link opened makes it the player's own; its address is also the current house's tab.
  localStorage.setItem(REALM_MEMORY_KEY, saved({ realm: "other", name: "Other", house: null }));
  await draw("forever", "Horde");
  await click(realmLink("Forever"));
  expect(memory()).toEqual({ realm: "forever", name: "Forever", house: "horde" });
});

test("the Auction House's own addresses save the same way, and a middle click is a pick but a right click is not", async () => {
  const href: Picker["href"] = (r, h) => `/tools/auctions${r ? `/${r}` : ""}${h ? `?house=${h.toLowerCase()}` : ""}`;
  await draw("forever", "Horde", { href, allRealms: true, allHouses: true });
  await click(realmLink("Other"), new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 2 }));
  expect(memory()).toBeNull();
  await click(realmLink("Other"), new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }));
  expect(memory()).toEqual({ realm: "other", name: "Other", house: "horde" });
  await draw("other", "Horde", { href, allRealms: true, allHouses: true });
  await click(houseTab("All"));
  expect(memory()).toEqual({ realm: "other", name: "Other", house: null });
  await click(realmLink("All realms"));
  expect(memory()).toEqual({ realm: "other", name: "Other", house: null });
});

test("a house the player picks is saved for their own realm, and never brings another realm with it", async () => {
  localStorage.setItem(REALM_MEMORY_KEY, saved({ realm: "forever", name: "Forever", house: null }));
  await draw("forever", null);
  await click(houseTab("Alliance"));
  expect(memory()).toEqual({ realm: "forever", name: "Forever", house: "alliance" });
  // On a linked realm, on one the page chose itself, and with no realm: the realm was not picked.
  for (const more of [{}, { picked: false }]) {
    await draw("other", null, more);
    await click(houseTab("Horde"));
    expect(memory()).toEqual({ realm: "forever", name: "Forever", house: "alliance" });
  }
  localStorage.clear();
  for (const realm of ["other", null]) {
    await draw(realm, null);
    await click(houseTab("Horde"));
    expect(memory()).toBeNull();
  }
});

test("the all-realms list offers a link to the remembered realm; a page with its own realm or a save-only page offers nothing", async () => {
  localStorage.setItem(REALM_MEMORY_KEY, saved({ realm: "forever", name: "Forever", house: "horde" }));
  await act(async () => root.render(<RealmMemory realm={null} known={["forever"]} houses={houses} mode="link" linkBase="/tools/auctions" />));
  expect(container.querySelector("[data-realm-memory] a")?.getAttribute("href")).toBe("/tools/auctions/forever?house=horde");
  expect(container.textContent).toBe("Your last realm: Forever");
  await act(async () => root.render(<RealmMemory realm={null} known={["forever"]} houses={houses} mode="save" />));
  expect(container.innerHTML).toBe("");
});

test("the remembered realm is named as the site names it: a CAMWOW realm by its short name, never the recorded code", async () => {
  // As /tools/bags?realm=camwow-us1-realm-4-pvp stores it: the realm's recorded name.
  localStorage.setItem(REALM_MEMORY_KEY, saved({ realm: "camwow-us1-realm-4-pvp", name: "CAMWOW US1 Realm 4 PvP", house: "horde" }));
  await act(async () => root.render(<RealmMemory realm={null} known={["camwow-us1-realm-4-pvp"]} houses={houses} mode="link" linkBase="/tools/auctions" />));
  expect(container.textContent).toBe("Your last realm: Realm 4 PvP");
  expect(container.innerHTML).not.toContain("CAMWOW");
  // What is stored stays as it was: the pages' links and the key depend on it.
  expect(JSON.parse(localStorage.getItem(REALM_MEMORY_KEY)!).name).toBe("CAMWOW US1 Realm 4 PvP");
});

test("storage the browser refuses leaves the page as it is", async () => {
  const blocked = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("SecurityError"); });
  try {
    await act(async () => root.render(<RealmMemory realm={null} known={["forever"]} houses={houses} mode="link" linkBase="/tools/auctions" />));
    expect(container.innerHTML).toBe("");
  } finally { blocked.mockRestore(); }
});
