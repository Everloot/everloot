// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MARKET_PRICE_FIELDS_FULL } from "@everloot/protocol";
import InventoryValue from "./InventoryValue";
import { moneyText } from "@/test/money";

const realm = "CAMWOW US1 Realm 4 PVP";
const attribution = {
  licence: "CC BY-SA 4.0", licenceUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  credit: "Everloot contributors", source: "https://everloot.app/tools/auctions", terms: "https://everloot.app/terms",
};
const day = "2026-11-27";
const dataAsOf = `${day}T15:00:00.000Z`;
/** A quote of this age today: its date and its age agree, as they do in an answer made just now. */
const row = (id: number, min: number, ageDays: number) => [id, null, min, min, 1, new Date(Date.now() - ageDays * 86_400_000).toISOString().slice(0, 10), 3, ageDays ? null : dataAsOf, ageDays, null];

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T16:00:00Z`) }); });
afterEach(() => { vi.useRealTimers(); });

test("submits unique IDs to the selected house in batches and values current quotes only", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const fetcher = vi.fn(async (url: string) => {
    const query = new URL(url, "https://everloot.app").searchParams;
    if (!query.has("items")) return Response.json({ ok: true, dataAsOf, realms: [realm], houses: { [realm]: ["Horde", "Neutral"] }, attribution });
    if (query.get("items")!.startsWith("101,")) return new Response(null, { status: 429 });
    return Response.json({ ok: true, realm, house: "Horde", dataAsOf, rule: "Players' scans", fields: MARKET_PRICE_FIELDS_FULL, attribution, items: [row(1, 105, 0), row(2, 900, 4)] });
  });
  vi.stubGlobal("fetch", fetcher);
  const initialUrl = window.location.href;
  const writeStorage = vi.spyOn(Storage.prototype, "setItem");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const choose = (id: string, value: string) => act(async () => {
    const field = host.querySelector<HTMLSelectElement>(`#${id}`)!;
    field.value = value;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const addInventory = (value: string) => act(async () => {
    const field = host.querySelector("textarea")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const valueInventory = () => act(async () => { host.querySelector<HTMLButtonElement>('button[type="submit"]')!.click(); });
  try {
    await act(async () => root.render(<InventoryValue />));
    // The page opens on the first listed market and asks it for the example's two prices. It has none, so no example.
    expect(host.querySelector<HTMLSelectElement>("#inventory-realm")!.value).toBe(realm);
    expect(host.querySelector<HTMLSelectElement>("#inventory-house")!.value).toBe("Horde");
    expect(host.querySelector("[data-example]")).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
    fetcher.mockClear();
    await addInventory("do not send this text");
    await valueInventory();
    expect(fetcher).not.toHaveBeenCalled();
    expect(moneyText(host)).toContain("Line 1");

    await addInventory(`EVERLOOT-INVENTORY-1\n${Array.from({ length: 103 }, (_, i) => `${i + 1} 11`).join("\n")}\n1 6`);
    await valueInventory();
    expect(fetcher).toHaveBeenCalledTimes(2);
    for (let index = 0; index < 2; index++) {
      const request = new URL(fetcher.mock.calls[index][0], "https://everloot.app");
      expect(request.pathname).toBe("/api/market/prices");
      expect([...request.searchParams.keys()].sort()).toEqual(["fields", "house", "items", "realm"]);
      expect(request.searchParams.get("house")).toBe("Horde");
      expect(request.searchParams.get("realm")).toBe(realm);
      expect(request.searchParams.get("fields")).toBe("full");
      expect(request.searchParams.get("items")?.split(",")).toEqual(Array.from({ length: index === 0 ? 100 : 3 }, (_, i) => String(i + (index === 0 ? 1 : 101))));
    }
    expect(moneyText(host)).toContain("Known subtotal");
    expect(moneyText(host)).toContain("17s 85c");
    expect(moneyText(host)).toContain("1 of 103 item types");
    expect(moneyText(host)).toContain("Nov 23, 2026");
    expect(moneyText(host)).toContain("Quote too old");
    expect(moneyText(host)).toContain("No public quote");
    expect(moneyText(host)).toContain("Quote request unavailable");

    await choose("inventory-house", "Neutral");
    expect(moneyText(host)).not.toContain("17s 85c");
    expect(fetcher).toHaveBeenCalledTimes(2);
    await valueInventory();
    expect(moneyText(host)).toContain("No current quotes");
    expect(moneyText(host)).not.toContain("17s 85c");
    expect(window.location.href).toBe(initialUrl);
    expect(writeStorage).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    writeStorage.mockRestore();
    vi.unstubAllGlobals();
  }
});

/** The page with these answers, and the few things a reader does on it. */
async function opened(answer: (url: URL) => Response | Promise<Response>, run: (page: {
  host: HTMLElement; asked: string[]; signals: (AbortSignal | undefined)[];
  type: (id: string, value: string) => Promise<void>; choose: (id: string, value: string) => Promise<void>;
  press: (id: string, key: string) => Promise<void>; click: (label: string) => Promise<void>;
}) => Promise<void>) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const asked: string[] = [];
  const signals: (AbortSignal | undefined)[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    asked.push(url);
    signals.push(init?.signal ?? undefined);
    return answer(new URL(url, "https://everloot.app"));
  }));
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const fire = (id: string, value: string, event: string) => act(async () => {
    const field = host.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`#${id}`)!;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
    field.dispatchEvent(new Event(event, { bubbles: true }));
  });
  try {
    await act(async () => root.render(<InventoryValue />));
    await run({
      host, asked, signals,
      type: (id, value) => fire(id, value, "input"),
      choose: (id, value) => fire(id, value, "change"),
      press: (id, key) => act(async () => { host.querySelector(`#${id}`)!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); }),
      click: (label) => act(async () => { [...host.querySelectorAll("button")].find((b) => b.textContent === label)!.click(); }),
    });
  } finally {
    await act(async () => root.unmount());
    host.remove();
    window.localStorage.clear();
    vi.unstubAllGlobals();
  }
}

const other = "Forever US1 PvE";
const market = (url: URL) => {
  const query = url.searchParams;
  if (!query.has("items")) return Response.json({ ok: true, dataAsOf, realms: [realm, other], houses: { [realm]: ["Horde", "Neutral"], [other]: ["Alliance", "Horde"] }, attribution });
  const ids = query.get("items")!.split(",").map(Number);
  return Response.json({ ok: true, realm: query.get("realm"), house: query.get("house"), dataAsOf, rule: "Players' scans", fields: MARKET_PRICE_FIELDS_FULL, attribution,
    items: ids.map((id) => row(id, query.get("house") === "Neutral" ? 200 : 100, 0)) });
};
const suggestion = (id: number, label: string) => ({ type: "item", id, label, href: `/database/items/${id}`, quality: 1 });

test("opens on a labelled example at the chosen market's own prices, which leaves once a list is started", async () => {
  await opened(market, async ({ host, choose, type, asked }) => {
    const example = () => host.querySelector("[data-example]");
    expect(example()!.textContent).toContain("Example: 20 Linen Cloth and 12 Silk Cloth");
    expect(moneyText(example()!)).toContain("Estimated total32s2 of 2 item types");
    // An example is not an answer to announce.
    expect(example()!.querySelector('[role="status"]')).toBeNull();
    await choose("inventory-house", "Neutral");
    expect(moneyText(example()!)).toContain("Estimated total64s2 of 2 item types");
    expect(example()!.textContent).toContain("Blackwater");
    const before = asked.length;
    await type("inventory-list", "2589 1");
    expect(example()).toBeNull();
    await type("inventory-list", "");
    expect(example()).not.toBeNull();
    expect(asked).toHaveLength(before);
  });
});

test("an example whose prices are missing or old is not shown", async () => {
  await opened((url) => url.searchParams.has("items")
    ? Response.json({ ok: true, realm: url.searchParams.get("realm"), house: url.searchParams.get("house"), dataAsOf, rule: "Players' scans", fields: MARKET_PRICE_FIELDS_FULL, attribution, items: [row(2589, 100, 0), row(4306, 100, 4)] })
    : market(url), async ({ host }) => {
    expect(host.querySelector("[data-example]")).toBeNull();
    expect(host.querySelector("#inventory-list")).not.toBeNull();
  });
});

test("opens on the market this browser last chose, and never writes it", async () => {
  window.localStorage.setItem("everloot.market.realm.v1", JSON.stringify({ realm: "forever-us1-pve", name: other, house: "horde" }));
  const write = vi.spyOn(Storage.prototype, "setItem");
  await opened(market, async ({ host, choose }) => {
    const value = (id: string) => host.querySelector<HTMLSelectElement>(`#${id}`)!.value;
    expect([value("inventory-realm"), value("inventory-house")]).toEqual([other, "Horde"]);
    expect(host.textContent).not.toContain("The first market on the list is chosen");
    // The next realm keeps the house when it has it.
    await choose("inventory-realm", realm);
    expect(value("inventory-house")).toBe("Horde");
    expect(write).not.toHaveBeenCalled();
  });
  write.mockRestore();
});

test("a remembered realm without its auction house says so, and is not called the first market", async () => {
  // Remembered on the second realm, with a house that has no public prices there, or with no house at all.
  for (const house of ["neutral", null]) {
    window.localStorage.setItem("everloot.market.realm.v1", JSON.stringify({ realm: "forever-us1-pve", name: other, house }));
    await opened(market, async ({ host }) => {
      expect(host.querySelector<HTMLSelectElement>("#inventory-realm")!.value).toBe(other);
      expect(host.querySelector<HTMLSelectElement>("#inventory-house")!.value).toBe("Alliance");
      expect(host.textContent).not.toContain("The first market on the list is chosen");
      expect(host.textContent).toContain("Your last realm is chosen, with the first auction house listed for it.");
    });
  }
  await opened(market, async ({ host }) => expect(host.textContent).toContain("The first market on the list is chosen. Change it to yours."));
});

const priced = (items: unknown[][]) => (url: URL) => url.searchParams.has("items")
  ? Response.json({ ok: true, realm: url.searchParams.get("realm"), house: url.searchParams.get("house"), dataAsOf, rule: "Players' scans", fields: MARKET_PRICE_FIELDS_FULL, attribution, items })
  : market(url);

test("a cached answer from before midnight does not bring back an example that is now too old", async () => {
  vi.setSystemTime(new Date("2026-11-25T23:58:00Z"));
  let answer = priced([row(2589, 100, 2), row(4306, 100, 2)]);
  await opened((url) => answer(url), async ({ host, type, asked }) => {
    const example = () => host.querySelector("[data-example]");
    expect(example()).not.toBeNull();
    await type("inventory-list", "2589 1");
    vi.setSystemTime(new Date("2026-11-26T00:02:00Z"));
    const before = asked.length;
    await type("inventory-list", "");
    // Asked again, and the same answer came back still calling its quotes two days old.
    expect(asked).toHaveLength(before + 1);
    expect(example()).toBeNull();
    // A fresh scan brings it back the next day.
    await type("inventory-list", "2589 1");
    vi.setSystemTime(new Date("2026-11-27T00:10:00Z"));
    answer = priced([row(2589, 100, 0), row(4306, 100, 0)]);
    await type("inventory-list", "");
    expect(example()).not.toBeNull();
  });
});

test("an example and an estimate left open drop quotes that pass the age limit at midnight UTC", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: new Date("2026-11-25T23:58:00Z") });
  await opened(priced([row(2589, 100, 2), row(4306, 100, 2)]), async ({ host }) => {
    expect(host.querySelector("[data-example]")).not.toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(4 * 60_000); });
    expect(host.querySelector("[data-example]")).toBeNull();
  });
  vi.setSystemTime(new Date("2026-11-25T23:58:00Z"));
  await opened(priced([row(2589, 100, 2)]), async ({ host, type, click }) => {
    await type("inventory-list", "2589 1");
    await click("Value inventory");
    expect(host.textContent).toContain("Estimated total");
    await act(async () => { await vi.advanceTimersByTimeAsync(4 * 60_000); });
    expect(host.textContent).toContain("No current quotes");
    expect(host.textContent).toContain("Quote too old");
  });
});

test.each([["visibilitychange", () => document], ["focus", () => window], ["pageshow", () => window]] as const)(
  "coming back to a tab that slept through midnight checks the example again (%s)", async (event, target) => {
    vi.setSystemTime(new Date("2026-11-25T23:58:00Z"));
    await opened(priced([row(2589, 100, 2), row(4306, 100, 2)]), async ({ host }) => {
      expect(host.querySelector("[data-example]")).not.toBeNull();
      vi.setSystemTime(new Date("2026-11-26T09:00:00Z"));
      await act(async () => { target().dispatchEvent(new Event(event)); });
      expect(host.querySelector("[data-example]")).toBeNull();
    });
  });

test("an item is added by name with its quantity, and its name shows in the estimate", async () => {
  await opened((url) => url.pathname === "/search/suggest"
    ? Response.json({ results: [suggestion(2592, "Wool Cloth"), suggestion(2997, "Bolt of Woolen Cloth")] }) : market(url), async ({ host, type, press, click, asked }) => {
    const list = () => host.querySelector<HTMLTextAreaElement>("#inventory-list")!.value;
    await type("inventory-add-name", "wool cloth");
    await type("inventory-add-quantity", "7");
    await press("inventory-add-name", "Enter");
    expect(asked.at(-1)).toBe("/search/suggest?q=wool%20cloth&in=item");
    expect(list()).toBe("2592 7");
    expect(host.textContent).toContain("Added Wool Cloth × 7.");
    // Part of a name asks which one; the pick goes on its own line. An ID needs no search.
    await type("inventory-add-name", "wool");
    await click("Add to the list");
    expect(host.textContent).toContain("Pick the item:");
    await click("Bolt of Woolen Cloth");
    await type("inventory-add-name", "4306");
    const before = asked.length;
    await click("Add to the list");
    expect(asked).toHaveLength(before);
    expect(list()).toBe("2592 7\n2997 1\n4306 1");
    await click("Value inventory");
    const items = host.querySelector('[aria-label="Inventory items"]')!;
    expect([...items.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["Wool Cloth", "Bolt of Woolen Cloth", "Silk Cloth"]);
  });
});

test("a search that no longer applies, a bad quantity and a failed search add nothing", async () => {
  let settle: (r: Response) => void = () => {};
  let mode: "wait" | "fail" | "none" = "wait";
  await opened((url) => {
    if (url.pathname !== "/search/suggest") return market(url);
    if (mode === "fail") return new Response(null, { status: 503 });
    if (mode === "none") return Response.json({ results: [] });
    return new Promise<Response>((resolve) => { settle = resolve; });
  }, async ({ host, type, click, signals }) => {
    const list = () => host.querySelector<HTMLTextAreaElement>("#inventory-list")!.value;
    await type("inventory-add-name", "Wool Cloth");
    await click("Add to the list");
    await type("inventory-add-quantity", "9");
    expect(signals.at(-1)!.aborted).toBe(true);
    await act(async () => settle(Response.json({ results: [suggestion(2592, "Wool Cloth")] })));
    expect(list()).toBe("");
    // Valuing the list settles it: a search still on its way is dropped too.
    await type("inventory-list", "2589 1");
    await click("Add to the list");
    const search = signals.at(-1)!;
    await click("Value inventory");
    expect(search.aborted).toBe(true);
    await act(async () => settle(Response.json({ results: [suggestion(2592, "Wool Cloth")] })));
    expect(list()).toBe("2589 1");
    expect(host.textContent).toContain("Inventory estimate");
    for (const bad of ["0", "1.5", "x", "", "9999999999"]) {
      await type("inventory-add-quantity", bad);
      await click("Add to the list");
      expect(host.textContent).toContain("The quantity needs to be a whole number, 1 or more.");
    }
    await type("inventory-add-quantity", "1");
    mode = "fail";
    await click("Add to the list");
    expect(host.textContent).toContain("An item ID still works here.");
    mode = "none";
    await click("Add to the list");
    expect(host.textContent).toContain("No item found for “Wool Cloth”.");
    expect(list()).toBe("2589 1");
  });
});
