// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { REALM_MEMORY_KEY, rememberedChoice } from "../auctions/RealmMemory";
import { GuideMarketControls, useGuideMarket } from "./leveling-guide-market";

const houses = { "Forever PvE": ["Horde"], "Forever PvP": ["Alliance", "Horde"] };
const ids = [11];
const endpoint = (input: string) => new URL(input, "https://everloot.test").searchParams;
const response = (body: unknown) => ({ ok: true, json: async () => body });
const quote = (cost: number) => response({ ok: true, items: [[11, cost, cost]] });

function Controls({ realm = "", house = "" }: { realm?: string; house?: string }) {
  const market = useGuideMarket(ids, { realm, house });
  return <><GuideMarketControls state={market} factionIcons={{ alliance: "/alliance.webp" }} /><output>{market.market?.quotes.get(11)?.[2] ?? "Unpriced"}</output></>;
}

async function withPicker(run: (context: {
  host: HTMLElement;
  render: (key: string, realm?: string, house?: string) => Promise<void>;
  changeRealm: (value: string) => Promise<void>;
  factionButton: (label: string) => HTMLButtonElement;
  chooseFaction: (label: string) => Promise<void>;
}) => Promise<void>) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.localStorage.clear();
  const host = document.createElement("div");
  const root = createRoot(host);
  const factionButton = (label: string) => [...host.querySelectorAll("fieldset button")].find(
    (button): button is HTMLButtonElement => button instanceof HTMLButtonElement && Boolean(button.textContent?.startsWith(label)),
  )!;
  try {
    await run({
      host,
      render: async (key, realm, house) => { await act(async () => root.render(<Controls key={key} realm={realm} house={house} />)); },
      factionButton,
      chooseFaction: async label => { await act(async () => factionButton(label).click()); },
      changeRealm: async value => {
        const picker = host.querySelector("select")!;
        await act(async () => {
          picker.value = value;
          picker.dispatchEvent(new Event("change", { bubbles: true }));
        });
      },
    });
  } finally {
    await act(async () => root.unmount());
    window.localStorage.clear();
    vi.unstubAllGlobals();
  }
}

test("discovers houses on open, remembers the chosen house and gives a shared URL precedence", async () => {
  const fetcher = vi.fn(async (input: string) => {
    const house = endpoint(input).get("house");
    return house ? quote(house === "Horde" ? 70 : 30) : response({ houses });
  });
  await withPicker(async ({ host, render, changeRealm, factionButton }) => {
    vi.stubGlobal("fetch", fetcher);
    await render("new");
    expect(host.querySelectorAll("select")).toHaveLength(1);
    expect(fetcher.mock.calls.map(([url]) => endpoint(url).get("house"))).toEqual([null]);
    expect(factionButton("All factions").getAttribute("aria-pressed")).toBe("true");

    await changeRealm("Forever PvE");
    expect(host.querySelector("output")?.textContent).toBe("70");
    await render("next-guide");
    expect(host.querySelector("select")?.value).toBe("Forever PvE");
    expect(host.querySelector("output")?.textContent).toBe("70");

    await render("from-link", "forever-pvp", "alliance");
    expect(host.querySelector("select")?.value).toBe("Forever PvP");
    expect(factionButton("Alliance").getAttribute("aria-pressed")).toBe("true");
    expect(factionButton("Alliance").querySelector("img")?.getAttribute("src")).toBe("/alliance.webp");
    expect(host.querySelector("output")?.textContent).toBe("30");
    await render("new-visit");
    expect(host.querySelector("select")?.value).toBe("Forever PvE");
    expect(host.querySelector("output")?.textContent).toBe("70");
  });
});

test("waits for a faction choice and ignores results from a cleared or superseded selection", async () => {
  const pending = new Map<string, { signal: AbortSignal | null | undefined; complete: (data: ReturnType<typeof quote>) => void }>();
  const fetcher = vi.fn(async (input: string, init?: RequestInit) => {
    const house = endpoint(input).get("house");
    if (!house) return response({ houses });
    return new Promise<ReturnType<typeof quote>>(complete => pending.set(house, { signal: init?.signal, complete }));
  });
  await withPicker(async ({ host, render, changeRealm, chooseFaction }) => {
    vi.stubGlobal("fetch", fetcher);
    await render("new");
    await changeRealm("Forever PvP");
    expect(pending.size).toBe(0);
    await chooseFaction("Alliance");
    await chooseFaction("Horde");
    expect(pending.get("Alliance")?.signal?.aborted).toBe(true);
    await act(async () => pending.get("Alliance")?.complete(quote(30)));
    expect(host.querySelector("output")?.textContent).toBe("Unpriced");

    await changeRealm("");
    expect(pending.get("Horde")?.signal?.aborted).toBe(true);
    await act(async () => pending.get("Horde")?.complete(quote(70)));
    expect(host.querySelector("output")?.textContent).toBe("Unpriced");
    await render("reopened");
    expect(host.querySelector("select")?.value).toBe("");
    expect(host.querySelectorAll("select")).toHaveLength(1);
  });
});

test("filters the realm list by faction and shows which factions lack prices", async () => {
  const fetcher = vi.fn(async (input: string) =>
    endpoint(input).has("items") ? quote(50) : response({ houses: { ...houses, "Neutral Realm": ["Neutral"] } }));
  await withPicker(async ({ host, render, changeRealm, chooseFaction, factionButton }) => {
    vi.stubGlobal("fetch", fetcher);
    const options = () => [...host.querySelectorAll("select option")].map(option => (option as HTMLOptionElement).value);
    await render("new");
    await chooseFaction("Horde");
    expect(options()).toEqual(["", "Forever PvE", "Forever PvP"]);
    expect(host.querySelector("output")?.textContent).toBe("Unpriced");
    await render("next-guide");
    expect(factionButton("Horde").getAttribute("aria-pressed")).toBe("true");
    expect(options()).toEqual(["", "Forever PvE", "Forever PvP"]);
    await changeRealm("Forever PvE");
    expect(host.querySelector("output")?.textContent).toBe("50");
    await chooseFaction("Alliance");
    expect(options()).toEqual(["", "Forever PvP"]);
    expect(host.querySelector("select")?.value).toBe("");
    await changeRealm("Forever PvP");
    expect(endpoint(fetcher.mock.lastCall![0]).get("house")).toBe("Alliance");
    await chooseFaction("Neutral");
    expect(host.querySelector("select")?.value).toBe("");
    await changeRealm("Neutral Realm");
    expect(endpoint(fetcher.mock.lastCall![0]).get("house")).toBe("Neutral");
    await chooseFaction("All factions");
    expect(options()).toEqual(["", "Forever PvE", "Forever PvP", "Neutral Realm"]);

    vi.stubGlobal("fetch", vi.fn(async () => response({ houses: { "Forever PvE": ["Horde"] } })));
    await render("horde-only");
    expect(factionButton("Alliance").disabled).toBe(true);
    expect(factionButton("Alliance").textContent).toContain("No prices");
    expect(factionButton("Horde").disabled).toBe(false);
  });
});

test("a house never picks a realm for the player, even when one realm has that house", async () => {
  const fetcher = vi.fn(async (input: string) => endpoint(input).has("items") ? quote(50) : response({ houses }));
  await withPicker(async ({ host, render, chooseFaction, changeRealm, factionButton }) => {
    vi.stubGlobal("fetch", fetcher);
    const priced = () => fetcher.mock.calls.filter(([url]) => endpoint(url).has("items")).length;
    // Nothing picked, one realm with an Alliance house: it waits in the list.
    await render("plain");
    await chooseFaction("Alliance");
    expect(factionButton("Alliance").getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector("select")?.value).toBe("");
    expect(host.querySelector("output")?.textContent).toBe("Unpriced");
    expect([priced(), window.localStorage.getItem(REALM_MEMORY_KEY)]).toEqual([0, null]);
    // A linked realm without that house is not swapped for the one that has it.
    await render("linked", "forever-pve", "horde");
    const before = priced();
    await chooseFaction("Alliance");
    expect(host.querySelector("select")?.value).toBe("");
    expect([priced(), window.localStorage.getItem(REALM_MEMORY_KEY)]).toEqual([before, null]);
    await changeRealm("Forever PvP");
    expect(JSON.parse(window.localStorage.getItem(REALM_MEMORY_KEY)!)).toEqual({ realm: "forever-pvp", name: "Forever PvP", house: "alliance" });
  });
});

const OLD_SLOT = "everloot.profession-guide.market.v1";
const shared = (realm: string, name: string, house: string | null) =>
  window.localStorage.setItem(REALM_MEMORY_KEY, JSON.stringify({ realm, name, house }));
const catalogOr = (body: object) => vi.fn(async (input: string) =>
  endpoint(input).has("items") ? quote(endpoint(input).get("house") === "Horde" ? 70 : 30) : response(body));

test("opens on the realm the market pages remember, and hands its own choice back to them", async () => {
  await withPicker(async ({ host, render, changeRealm, chooseFaction, factionButton }) => {
    vi.stubGlobal("fetch", catalogOr({ houses }));
    shared("forever-pvp", "Forever PvP", "alliance");
    // The guide's own old choice gives way to the shared one.
    window.localStorage.setItem(OLD_SLOT, JSON.stringify({ realm: "Forever PvE", house: "" }));
    await render("remembered");
    expect(host.querySelector("select")?.value).toBe("Forever PvP");
    expect(factionButton("Alliance").getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector("output")?.textContent).toBe("30");

    await chooseFaction("Horde");
    const saved = window.localStorage.getItem(REALM_MEMORY_KEY);
    expect(JSON.parse(saved!)).toEqual({ realm: "forever-pvp", name: "Forever PvP", house: "horde" });
    expect(rememberedChoice(saved, ["forever-pvp"], ["alliance", "horde"])).toEqual({ realm: "forever-pvp", name: "Forever PvP", house: "horde" });
    // A realm with one house is saved with it, though the player never named it.
    await chooseFaction("All factions");
    await changeRealm("Forever PvE");
    expect(JSON.parse(window.localStorage.getItem(REALM_MEMORY_KEY)!)).toEqual({ realm: "forever-pve", name: "Forever PvE", house: "horde" });
  });
});

test("still opens a choice saved by the guide before it shared the market pages' memory", async () => {
  await withPicker(async ({ host, render }) => {
    vi.stubGlobal("fetch", catalogOr({ houses }));
    window.localStorage.setItem(OLD_SLOT, JSON.stringify({ realm: "Forever PvP", house: "horde" }));
    await render("old");
    expect(host.querySelector("select")?.value).toBe("Forever PvP");
    expect(host.querySelector("output")?.textContent).toBe("70");
    // Opening a page saves nothing: only a choice made here does.
    expect(window.localStorage.getItem(REALM_MEMORY_KEY)).toBeNull();
    // A shared choice that is no longer listed gives way to it.
    shared("gone", "Gone", "alliance");
    await render("shared-gone");
    expect(host.querySelector("select")?.value).toBe("Forever PvP");
  });
});

test("ignores a remembered realm or house that is no longer listed, and never swaps in another", async () => {
  await withPicker(async ({ host, render }) => {
    const fetcher = catalogOr({ houses });
    vi.stubGlobal("fetch", fetcher);
    for (const [key, realm, name, house] of [["realm", "gone", "Gone", "horde"], ["house", "forever-pve", "Forever PvE", "alliance"]] as const) {
      shared(realm, name, house);
      await render(key);
      expect(host.querySelector("select")?.value).toBe("");
      expect(host.querySelector("select option")?.textContent).toBe("Choose a realm");
      expect(host.querySelector("output")?.textContent).toBe("Unpriced");
    }
    window.localStorage.setItem(REALM_MEMORY_KEY, "{broken");
    await render("broken");
    expect(host.querySelector("select")?.value).toBe("");
    expect(fetcher.mock.calls.filter(([url]) => endpoint(url).has("items"))).toEqual([]);
  });
});

test("a link beats the remembered choice, value by value, and leaves it alone", async () => {
  await withPicker(async ({ host, render, factionButton }) => {
    vi.stubGlobal("fetch", catalogOr({ houses }));
    shared("forever-pvp", "Forever PvP", "alliance");
    // A linked realm with two houses asks for one; the remembered house is not borrowed.
    await render("realm-only", "forever-pvp");
    expect(factionButton("Alliance").getAttribute("aria-pressed")).toBe("false");
    expect(host.querySelector("output")?.textContent).toBe("Unpriced");
    expect(host.textContent).toContain("Choose a faction to use auction prices.");
    // A linked house keeps the remembered realm where that realm has it.
    await render("house-only", "", "horde");
    expect(host.querySelector("select")?.value).toBe("Forever PvP");
    expect(host.querySelector("output")?.textContent).toBe("70");
    shared("forever-pve", "Forever PvE", "horde");
    await render("other-house", "", "alliance");
    expect(host.querySelector("select")?.value).toBe("");
    expect(factionButton("Alliance").getAttribute("aria-pressed")).toBe("true");
    expect(JSON.parse(window.localStorage.getItem(REALM_MEMORY_KEY)!)).toEqual({ realm: "forever-pve", name: "Forever PvE", house: "horde" });
  });
});

test("a house picked on a linked realm shows its prices and leaves the player's own realm saved", async () => {
  await withPicker(async ({ host, render, chooseFaction, changeRealm }) => {
    vi.stubGlobal("fetch", catalogOr({ houses }));
    const memory = () => JSON.parse(window.localStorage.getItem(REALM_MEMORY_KEY) ?? "null");
    const own = { realm: "forever-pve", name: "Forever PvE", house: "horde" };
    shared(own.realm, own.name, own.house);
    await render("linked", "forever-pvp");
    await chooseFaction("Horde");
    expect(host.querySelector("select")?.value).toBe("Forever PvP");
    expect(host.querySelector("output")?.textContent).toBe("70");
    expect(memory()).toEqual(own);
    // A house the linked realm lacks empties the realm on this page only.
    await render("linked-pve", "forever-pve", "horde");
    shared("forever-pvp", "Forever PvP", "horde");
    await chooseFaction("Alliance");
    expect(host.querySelector("select")?.value).toBe("");
    expect(memory()?.realm).toBe("forever-pvp");
    // The player's own realm keeps their house, and a realm they pick replaces the memory.
    await render("plain");
    await chooseFaction("Alliance");
    expect(memory()).toEqual({ realm: "forever-pvp", name: "Forever PvP", house: "alliance" });
    await chooseFaction("All factions");
    await changeRealm("Forever PvE");
    expect(memory()?.realm).toBe("forever-pve");
    // With nothing saved, a linked realm is still not the player's pick.
    window.localStorage.clear();
    await render("first-visit-link", "forever-pvp");
    await chooseFaction("Alliance");
    expect(memory()).toBeNull();
  });
});

const saved = (key: string) => JSON.parse(window.localStorage.getItem(key) ?? "null");

test("a house the player's own realm lacks leaves that realm saved until they pick another", async () => {
  const pve = { realm: "forever-pve", name: "Forever PvE", house: "horde" };
  for (const from of ["picked", "shared", "old"]) {
    await withPicker(async ({ host, render, chooseFaction, changeRealm }) => {
      vi.stubGlobal("fetch", catalogOr({ houses }));
      if (from === "shared") shared(pve.realm, pve.name, pve.house);
      if (from === "old") window.localStorage.setItem(OLD_SLOT, JSON.stringify({ realm: "Forever PvE", house: "Horde" }));
      await render("first");
      if (from === "picked") await changeRealm("Forever PvE");
      await chooseFaction("Alliance");
      expect(host.querySelector("select")?.value, from).toBe("");
      // Trying more houses before a realm does not lose it either.
      await chooseFaction("All factions");
      await chooseFaction("Alliance");
      await render("back");
      expect(host.querySelector("select")?.value, from).toBe("Forever PvE");
      expect(host.querySelector("output")?.textContent, from).toBe("70");
      await chooseFaction("Alliance");
      await changeRealm("Forever PvP");
      expect(saved(REALM_MEMORY_KEY), from).toEqual({ realm: "forever-pvp", name: "Forever PvP", house: "alliance" });
    });
  }
});

test("the guide's old choice never replaces the shared one", async () => {
  await withPicker(async ({ host, render, chooseFaction, changeRealm }) => {
    vi.stubGlobal("fetch", catalogOr({ houses }));
    const pve = { realm: "forever-pve", name: "Forever PvE", house: "horde" };
    window.localStorage.setItem(OLD_SLOT, JSON.stringify({ realm: "Forever PvP", house: "Horde" }));
    shared(pve.realm, pve.name, pve.house);
    // PvP is on screen because the link says so, whatever the old choice was.
    await render("linked", "forever-pvp", "horde");
    await chooseFaction("Alliance");
    expect(host.querySelector("output")?.textContent).toBe("30");
    expect(saved(REALM_MEMORY_KEY)).toEqual(pve);
    // Taking the linked realm back leaves the saved one too.
    await changeRealm("");
    expect(saved(REALM_MEMORY_KEY)).toEqual(pve);

    // While the shared realm has no prices the old one opens, and a house picked on it is kept there.
    shared("gone", "Gone", "alliance");
    await render("fallback");
    expect(host.querySelector("select")?.value).toBe("Forever PvP");
    await chooseFaction("Alliance");
    expect(saved(REALM_MEMORY_KEY)?.realm).toBe("gone");
    await render("fallback-again");
    expect(host.querySelector("output")?.textContent).toBe("30");

    // With no shared choice, a house picked on it carries over to the market pages.
    window.localStorage.removeItem(REALM_MEMORY_KEY);
    await render("old-only");
    await chooseFaction("Horde");
    expect(saved(REALM_MEMORY_KEY)).toEqual({ realm: "forever-pvp", name: "Forever PvP", house: "horde" });
    expect(saved(OLD_SLOT)).toBeNull();
    // Taking the player's own realm back forgets it.
    await changeRealm("");
    expect(saved(REALM_MEMORY_KEY)).toBeNull();
  });
});
