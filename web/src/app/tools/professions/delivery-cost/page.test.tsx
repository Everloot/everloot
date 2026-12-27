// @vitest-environment jsdom
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emptyMarket, foldMarket } from "@kb/market";

const market = vi.hoisted(() => ({ loadMarket: vi.fn() }));
vi.mock("@/lib/upload-store", () => ({ uploadStore: market }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
// Names come from the private names file under the item name rule; these stand in for it.
const names = vi.hoisted(() => ({ loadShownNames: vi.fn() }));
vi.mock("@/lib/shown-item-names", () => names);
const fileNames: [number, string, "files" | "wiki"][] = [
  [248690, "Waylaid Crate: Earthly Expert Herbs", "files"], [248682, "Waylaid Crate: Apprentice Herbs", "files"],
  [3357, "Liferoot", "wiki"], [3818, "Fadeleaf", "wiki"], [3821, "Goldthorn", "wiki"], [3358, "Khadgar's Whisker", "wiki"],
  [2447, "Peacebloom", "wiki"], [2450, "Briarthorn", "wiki"],
];

// The names the site's search matches; null when they can't be read.
let searchNames: Map<number, string> | null = null;
vi.mock("@/lib/shown-search-names", () => ({
  loadSearchShown: async () => {
    if (!searchNames) throw new Error("names unreachable");
    return { names: { items: searchNames, npcs: new Map(), objects: new Map(), quests: new Map() }, showsTip: () => true };
  },
}));

import { CLIENT_CRATES } from "@/data/game-data/client-crates";
import DeliveryCostPage from "./page";
import { moneyHtml } from "@/test/money";
import { lostOnPhone } from "@/test/phone-facts";

const now = new Date("2026-12-09T04:00:00Z");
const scans = (house: string, item: number, copper: number, days: number) => {
  const capturedAt = new Date(now.getTime() - days * 86_400_000).toISOString();
  return ["install-a", "install-b", "install-c"].map((installId) => ({
    kind: "auction_snapshot", realm: "Forever PvP", house, installId,
    capturedAt, eventId: `${installId}-${house}-${days}`, scanId: `${installId}-${house}-${days}`,
    part: 1, parts: 1, items: [[item, 5, 20, copper, copper]],
  }));
};

beforeEach(() => {
  searchNames = new Map([...fileNames.map(([id, name]) => [id, name] as const), [50001, "Rough Stone"], [50002, "Rough Stone"], [50003, "Solid Stone"]]);
  vi.setSystemTime(now);
  market.loadMarket.mockReset().mockResolvedValue({
    state: foldMarket(emptyMarket(), [
      ...scans("Alliance", 3358, 200, 0),
      ...scans("Horde", 3358, 397, 0),
      ...scans("Horde", 3821, 427, 5),
    ], now),
  });
  names.loadShownNames.mockReset().mockResolvedValue({
    agreed: new Map(),
    matched: { names: new Map(fileNames.map(([id, name, source]) => [id, { name, source, color: "", wikiPage: null }])) },
  });
});
afterEach(() => vi.useRealTimers());

const render = async (query: Record<string, string> = {}) =>
  moneyHtml(renderToStaticMarkup(await DeliveryCostPage({ searchParams: Promise.resolve(query) })));
const row = (html: string, label: string) =>
  html.match(new RegExp(`<tr[^>]*>(?:(?!</tr>).)*?${label}(?:(?!</tr>).)*</tr>`, "s"))?.[0] ?? "";

test("two realms with the same short name are two different choices", async () => {
  market.loadMarket.mockResolvedValue({
    state: foldMarket(emptyMarket(), ["CAMWOW US1 Realm 4 PvP", "CAMWOW EU1 Realm 4 PvP", "CAMWOW US1 Realm 7 PvE"]
      .flatMap((realm) => scans("Horde", 3358, 200, 0).map((s) => ({ ...s, realm }))), now),
  });
  const html = await render();
  expect(html).toContain('<option value="camwow-us1-realm-4-pvp">Realm 4 PvP (US1)</option>');
  expect(html).toContain('<option value="camwow-eu1-realm-4-pvp">Realm 4 PvP (EU1)</option>');
  expect(html).toContain('<option value="camwow-us1-realm-7-pve">Realm 7 PvE</option>');
});

test("the empty tool asks for delivery inputs without displaying a guessed cost", async () => {
  const html = await render();
  expect(html).toContain("Delivery cost");
  expect(html).toContain("Calculate costs");
  expect(html).not.toContain("Estimated totals");
});

const parsed = (html: string) => new DOMParser().parseFromString(html, "text/html");

/** What the browser sends when the drawn form is submitted, less the untouched blanks under "Add more bundles". */
function formValues(html: string): Record<string, string> {
  const form = parsed(html).querySelector("form")!;
  return Object.fromEntries([...form.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input[name], select[name]")]
    .filter((field) => field.value || !field.closest("details details")).map((field) => [field.name, field.value]));
}

/** The form as it stands once a crate is picked in it and it is sent, before any price is typed. */
async function crateExample(selection: Record<string, string> = {}, crate = "Earthly Expert Herbs") {
  const document = parsed(await render(selection));
  const option = [...document.querySelectorAll<HTMLOptionElement>("select[name=crate] option")].find((o) => o.textContent!.startsWith(crate));
  expect(option).toBeDefined();
  const example = formValues(await render({ ...selection, calculate: "1", crate: option!.value }));
  delete example.calculate;
  return example;
}
const blanks = { entry: "", payout: "", favor: "" };

test("the crate list comes from the client build and matches the herb crate read from fill spell 1247434", () => {
  expect(CLIENT_CRATES.build.version).toBe("1.60.1.71619");
  expect(CLIENT_CRATES.crates["248690"]).toEqual({ spell: 1247434, bundles: [[3357, 20], [3818, 10], [3821, 10], [3358, 10]] });
  expect(CLIENT_CRATES.crates["248682"]).toEqual({ spell: 1247426, bundles: [[2447, 20], [765, 20], [2449, 10], [785, 10], [2450, 10]] });
  expect(Object.keys(CLIENT_CRATES.crates)).toHaveLength(29);
});

test("every crate is offered and a crate with five choices fills five bundle rows", async () => {
  const html = await render();
  for (const id of Object.keys(CLIENT_CRATES.crates)) expect(html).toContain(`<option value="${id}">`);
  const example = await crateExample({ realm: "forever-pvp", house: "horde" }, "Apprentice Herbs");
  expect(example).toEqual({
    realm: "forever-pvp", house: "horde", crate: "248682", filled: "248682", entryItem: "248682", ...blanks,
    item1: "2447", quantity1: "20", unit1: "", item2: "765", quantity2: "20", unit2: "", item3: "2449", quantity3: "10", unit3: "",
    item4: "785", quantity4: "10", unit4: "", item5: "2450", quantity5: "10", unit5: "",
  });
  const filled = await render(example);
  expect(filled).toMatch(/name="item5"[^>]*value="2450"/);
  expect(filled).toMatch(/Bundle 5 · <span title="Name from the Warcraft Wiki">Briarthorn<\/span>/);
  expect(parsed(filled).body.textContent).toContain("Each bundle is one way to fill Apprentice Herbs");
  const result = await render({ ...example, calculate: "1", entry: "0", unit5: "30" });
  expect(row(result, "Briarthorn")).toContain("3s");
});

test("a crate without a shown name is listed by its item id", async () => {
  names.loadShownNames.mockResolvedValueOnce({ agreed: new Map(), matched: null });
  const html = await render();
  expect(html).toContain('<option value="248683">Item 248683</option>');
  expect(html).not.toContain("Earthly Expert Herbs");
});

test("the crate example keeps the selected market and opens four editable alternatives with blank prices and rewards", async () => {
  const selection = { realm: "forever-pvp", house: "horde" };
  const example = await crateExample(selection);
  expect(example).toEqual({
    ...selection, crate: "248690", filled: "248690", entryItem: "248690", ...blanks,
    item1: "3357", quantity1: "20", unit1: "", item2: "3818", quantity2: "10", unit2: "", item3: "3821", quantity3: "10", unit3: "", item4: "3358", quantity4: "10", unit4: "",
  });
  const html = await render(example);
  expect(html).toMatch(/name="entryItem"[^>]*value="248690"/);
  expect(html).toMatch(/name="quantity1"[^>]*value="20"/);
  for (const material of ["Liferoot", "Fadeleaf", "Goldthorn", "Khadgar&#x27;s Whisker"]) expect(html).toContain(material);
  for (const field of ["entry", "payout", "favor", "unit1", "unit2", "unit3", "unit4"]) {
    expect(html).toMatch(new RegExp(`name="${field}"[^>]*value=""`));
  }
  expect(html).not.toContain("Estimated totals");
});

test("one crate bundle and one entry cost are charged while rewards stay unknown", async () => {
  const example = await crateExample({ realm: "forever-pvp", house: "horde" });
  const html = await render({ ...example, calculate: "1", entry: "100", unit1: "50", unit2: "0", unit3: "25", unit4: "20" });
  const cheapest = row(html, "Fadeleaf");
  expect(cheapest).toContain("1s");
  expect(cheapest).toContain("Your price");
  expect(cheapest).toContain("Lowest complete cost");
  // Cost after reward and Net per Favor, each in its column and on the phone line.
  expect(cheapest.match(/Unknown/g)).toHaveLength(4);
  expect(row(html, "Liferoot")).toContain("11s");
});

test("each Unknown says what it needs, and the two reward fields say what they are for", async () => {
  const example = await crateExample({ realm: "forever-pvp", house: "alliance" });
  const blank = await render(example);
  expect(blank).toMatch(/<input(?=[^>]* name="payout")[^>]* aria-describedby="payout-hint"/);
  expect(blank).toContain('id="payout-hint"');
  expect(blank).toMatch(/<input(?=[^>]* name="favor")[^>]* aria-describedby="favor-hint"/);
  // No material price, so nothing after it can be worked out.
  const noPrice = row(await render({ ...example, calculate: "1", entry: "0" }), "Goldthorn");
  expect(noPrice).toContain("Needs the material price");
  expect(noPrice).toContain("Needs the total cost");
  expect(row(await render({ ...example, calculate: "1", unit3: "25" }), "Goldthorn")).toContain("Needs the crate or writ price");
  const priced = { ...example, calculate: "1", entry: "0", unit3: "25" };
  expect(row(await render(priced), "Goldthorn")).toContain("Needs the coin reward");
  expect(row(await render({ ...priced, payout: "750" }), "Goldthorn")).toContain("Needs the Favor earned");
  expect(row(await render({ ...priced, payout: "750", favor: "15" }), "Goldthorn")).not.toContain("Unknown");
});

test("the crate example keeps unavailable bundles unknown in the selected house", async () => {
  const example = await crateExample({ realm: "forever-pvp", house: "alliance" });
  const html = await render({ ...example, calculate: "1", entry: "0" });
  expect(row(html, "Whisker")).toContain("20s");
  expect(row(html, "Goldthorn")).toContain("No market value");
  expect(row(html, "Goldthorn")).toContain("Unknown");
  expect(html).not.toContain("Lowest complete cost");
});

test("each bundle is an alternative and the sealed item price is included once", async () => {
  const html = await render({
    calculate: "1", entry: "100", payout: "750", favor: "15",
    item1: "3357", quantity1: "20", unit1: "258", item2: "3358", quantity2: "10", unit2: "397",
  });
  const first = row(html, "Bundle 1");
  const second = row(html, "Bundle 2");
  expect(first).toContain("52s 60c");
  expect(second).toContain("40s 70c");
  expect(second).toContain("33s 20c");
  expect(second).toContain("2s 21c");
  expect(second).toContain("Lowest complete cost");
});

test("a missing input stays unknown and prevents a cheapest claim", async () => {
  const html = await render({ calculate: "1", entry: "0", quantity1: "10", unit1: "0", item2: "3821", quantity2: "10" });
  expect(row(html, "Bundle 1")).toContain("0c");
  expect(row(html, "Bundle 2")).toContain("Unknown");
  expect(html).not.toContain("Lowest complete cost");
});

test("manual prices can estimate a writ without market data or Favor", async () => {
  market.loadMarket.mockRejectedValueOnce(new Error("market unavailable"));
  const html = await render({ calculate: "1", entry: "100", payout: "750", favor: "0", quantity1: "1", unit1: "400" });
  expect(row(html, "Bundle 1")).toContain("5s");
  expect(row(html, "Bundle 1")).toContain("-2s 50c");
});

test("a fresh price uses the chosen house and stale or other-house prices do not complete a bundle", async () => {
  const selection = { calculate: "1", entry: "0", item1: "3358", quantity1: "10", item2: "3821", quantity2: "10", realm: "forever-pvp" };
  const horde = await render({ ...selection, house: "horde" });
  expect(row(horde, "Bundle 1")).toContain("39s 70c");
  expect(row(horde, "Bundle 1")).toContain("Dec 9, 2026");
  expect(row(horde, "Bundle 2")).toContain("Stale market quote");
  expect(row(horde, "Bundle 2")).toContain("Unknown");
  const alliance = await render({ ...selection, house: "alliance" });
  expect(row(alliance, "Bundle 1")).toContain("20s");
  expect(row(alliance, "Bundle 2")).toContain("No market value");
  const noHouse = await render(selection);
  expect(row(noHouse, "Bundle 1")).toContain("Unknown");
});

test("bad copper input never falls back to a market quote", async () => {
  const html = await render({ calculate: "1", entry: "0", item1: "3358", quantity1: "10", unit1: "-12", realm: "forever-pvp", house: "horde" });
  expect(html).toContain('role="alert"');
  expect(html).not.toContain("39s 70c");
});

test("a price with text far behind it is refused whole, not cut to the part that reads", async () => {
  const html = await render({ calculate: "1", entry: "0", item1: "3358", quantity1: "10", unit1: `1g${" ".repeat(38)}x`, realm: "forever-pvp", house: "horde" });
  expect(html).toContain('role="alert"');
  expect(html).not.toContain("Your price");
  expect(html).not.toContain("39s 70c");
});

test("a price typed as gold, silver and copper counts the same as its plain copper", async () => {
  const query = { calculate: "1", item1: "3357", quantity1: "2", item2: "3358", quantity2: "10" };
  const typed = await render({ ...query, entry: "1g 27s", payout: "1G", unit1: "3s 5c", unit2: "50c" });
  const plain = await render({ ...query, entry: "12700", payout: "10000", unit1: "305", unit2: "50" });
  // 1g 27s and two at 3s 5c.
  expect(row(typed, "Bundle 1")).toContain("1g 33s 10c");
  expect(row(typed, "Bundle 1")).toContain("33s 10c");
  for (const label of ["Bundle 1", "Bundle 2"]) expect(row(typed, label)).toBe(row(plain, label));
  // What was typed stays in the field.
  expect(typed).toMatch(/name="entry"[^>]*value="1g 27s"/);
});

test("a price field has no length limit, which would drop the end of a price without a word", async () => {
  const html = await render({ calculate: "1", entry: `1g${" ".repeat(18)}27s 2c`, quantity1: "1", unit1: "0" });
  for (const name of ["entry", "payout", "unit1"]) expect(html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))![0]).not.toMatch(/maxlength/i);
  expect(row(html, "Bundle 1")).toContain("1g 27s 2c");
});

test("the whole row of the cheapest bundle is marked, and no other", async () => {
  const html = await render({ calculate: "1", entry: "0", quantity1: "1", unit1: "2s", quantity2: "1", unit2: "1s" });
  expect(row(html, "Bundle 2")).toMatch(/^<tr[^>]*bg-accent/);
  expect(row(html, "Bundle 1")).not.toMatch(/^<tr[^>]*bg-accent/);
});

const page = async (query: Record<string, string> = {}) => parsed(await render(query));
/** The bundles in plain sight once the section is open, not the blank ones under "Add more bundles". */
const shownBundles = (document: Document) => document.querySelectorAll("form fieldset").length - document.querySelectorAll("form details details fieldset").length;
const adjust = (document: Document) => document.querySelector("form details")!;

test("the form starts with the market, the crate and the button; one blank bundle waits in a closed section", async () => {
  const document = await page();
  expect(adjust(document).hasAttribute("open")).toBe(false);
  expect(shownBundles(document)).toBe(1);
  expect([...document.querySelectorAll("form button")].map((b) => b.textContent)).toEqual(["Calculate costs"]);
  // The rest wait in a section of their own, which opens without any script.
  const more = document.querySelector("form details details")!;
  expect(more.querySelector("summary")!.textContent).toContain("Add more bundles");
  expect(more.querySelectorAll("fieldset").length).toBeGreaterThanOrEqual(3);
});

test("crates are in name order, the picked one stays picked, and a name from the game files says it is unconfirmed", async () => {
  const labels = (document: Document) => [...document.querySelectorAll("select[name=crate] option")].slice(1).map((o) => o.textContent!);
  const document = await page({ crate: "248690" });
  expect(labels(document)).toEqual([...labels(document)].sort((a, b) => a.localeCompare(b, "en", { numeric: true })));
  expect(document.querySelector("select[name=crate] option[selected]")!.textContent).toBe("Earthly Expert Herbs (unconfirmed)");
});

test("picking a crate and a market is enough: the answer comes in one go", async () => {
  const document = await page({ calculate: "1", crate: "248690", realm: "forever-pvp", house: "horde", entry: "0" });
  expect(document.querySelectorAll("#delivery-result tbody tr")).toHaveLength(4);
  expect(document.querySelector("#delivery-result")!.textContent).toContain("Earthly Expert Herbs");
  expect(document.querySelector("#delivery-result tbody tr:nth-child(4)")!.textContent).toContain("39s 70c");
});

test("a price typed with the first crate counts, and changing the crate drops it and says so", async () => {
  const typed = { calculate: "1", realm: "forever-pvp", house: "horde", entry: "3s", payout: "9s", favor: "15" };
  const firstCrate = await page({ ...typed, crate: "248690" });
  expect(firstCrate.querySelector<HTMLInputElement>("input[name=entry]")!.value).toBe("3s");
  expect(firstCrate.body.textContent).not.toContain("was cleared");
  const sent = formValues(firstCrate.documentElement.outerHTML);
  const next = await page({ ...sent, unit1: "7s", crate: "248682" });
  expect(formValues(next.documentElement.outerHTML)).toEqual({
    calculate: "1", realm: "forever-pvp", house: "horde", crate: "248682", filled: "248682", entryItem: "248682", ...blanks,
    item1: "2447", quantity1: "20", unit1: "", item2: "765", quantity2: "20", unit2: "", item3: "2449", quantity3: "10", unit3: "",
    item4: "785", quantity4: "10", unit4: "", item5: "2450", quantity5: "10", unit5: "",
  });
  expect(next.querySelector("form [role=status]:not([hidden])")!.textContent).toBe("What you entered for Earthly Expert Herbs was cleared: crate or writ price, material prices, coin reward and Favor.");
  // Nothing typed, nothing to say.
  const quiet = await page({ ...sent, ...blanks, crate: "248682" });
  expect(quiet.querySelector("form [role=status]:not([hidden])")).toBeNull();
  // Back to entering by hand: the crate's materials go too.
  const byHand = await page({ ...sent, crate: "" });
  expect(shownBundles(byHand)).toBe(1);
  expect(byHand.querySelector<HTMLInputElement>("input[name=item1]")!.value).toBe("");
});

test("an edited quantity stays, and a link from before the crate list still opens its crate", async () => {
  const sent = await crateExample();
  expect(formValues(await render({ ...sent, quantity1: "7" })).quantity1).toBe("7");
  const old = await page({ entryItem: "248690", item1: "3357", quantity1: "20", item2: "3818", quantity2: "10" });
  expect(old.querySelector<HTMLOptionElement>("select[name=crate] option[selected]")!.value).toBe("248690");
  expect(shownBundles(old)).toBe(2);
});

test("the section opens when the answer still needs a price from it", async () => {
  const query = { calculate: "1", crate: "248690", realm: "forever-pvp", house: "horde" };
  const missing = await page(query);
  expect(adjust(missing).hasAttribute("open")).toBe(true);
  expect(missing.querySelector("#delivery-result")!.textContent).toContain("Some prices are missing.");
  expect(adjust(await page({ calculate: "1" })).hasAttribute("open")).toBe(true);
  const complete = await page({ ...query, filled: "248690", entry: "0", ...Object.fromEntries(CLIENT_CRATES.crates["248690"].bundles.flatMap(([item, n], i) => [[`item${i + 1}`, String(item)], [`quantity${i + 1}`, String(n)]])), unit1: "1c", unit2: "1c", unit3: "1c", unit4: "1c" });
  expect(complete.querySelector("#delivery-result")!.textContent).not.toContain("Some prices are missing.");
});

test("a phone shows every figure under its bundle", async () => {
  const document = await page({ calculate: "1", crate: "248690", realm: "forever-pvp", house: "horde", entry: "0", payout: "9s", favor: "15" });
  expect(lostOnPhone(document.querySelector("#delivery-result table")!)).toEqual([]);
});

/** Sends the drawn form again with these fields changed, as a browser without any script would. */
const send = async (document: Document, changes: Record<string, string>) => page({ ...formValues(document.documentElement.outerHTML), ...changes });
const value = (document: Document, name: string) => document.querySelector<HTMLInputElement>(`form input[name=${name}]`)!.value;
const pickedCrate = (document: Document) => document.querySelector<HTMLSelectElement>("select[name=crate]")!.value;
const notice = (document: Document) => document.querySelector("form [role=status]:not([hidden])")?.textContent ?? null;

test("a crate picked over a priced writ drops the writ's prices and says so", async () => {
  const writ = await send(await page(), { entry: "3s", payout: "9s", favor: "15", item1: "3357", quantity1: "2", unit1: "7s" });
  expect(writ.querySelector("#delivery-result tbody tr")!.textContent).toContain("Your price");
  const crate = await send(writ, { crate: "248690" });
  for (const name of ["entry", "payout", "favor", "unit1"]) expect(value(crate, name)).toBe("");
  expect(value(crate, "item1")).toBe("3357");
  expect(value(crate, "quantity1")).toBe("20");
  expect(notice(crate)).toBe("What you entered by hand was cleared: crate or writ price, material prices, coin reward, Favor, materials and quantities.");
  // Sent once more, the crate stands and there is nothing left to say.
  expect(notice(await send(crate, {}))).toBeNull();
});

test("a crate's edited quantities and added bundles are never dropped without a word", async () => {
  const crate = await send(await page(), { crate: "248690" });
  const edited = await send(crate, { quantity1: "37" });
  expect(value(edited, "quantity1")).toBe("37");
  expect(notice(edited)).toBeNull();
  const next = await send(edited, { crate: "248682" });
  expect(value(next, "quantity1")).toBe("20");
  expect(notice(next)).toBe("What you entered for Earthly Expert Herbs was cleared: quantities.");
  const added = await send(await send(crate, { item5: "5000", quantity5: "3" }), { crate: "" });
  expect(value(added, "item1")).toBe("");
  expect(notice(added)).toBe("What you entered for Earthly Expert Herbs was cleared: materials and quantities.");
  // The crate's own bundles are not something the visitor entered.
  expect(notice(await send(crate, { crate: "248682" }))).toBeNull();
  expect(notice(await send(crate, { crate: "" }))).toBeNull();
});

test("an old link that only names a crate had nothing entered, so changing the crate says nothing was cleared", async () => {
  const next = await send(await page({ entryItem: "248690" }), { crate: "248682" });
  expect(pickedCrate(next)).toBe("248682");
  expect(notice(next)).toBeNull();
  const priced = await send(await page({ entryItem: "248690" }), { unit1: "7s", crate: "248682" });
  expect(notice(priced)).toBe("What you entered for Earthly Expert Herbs was cleared: material prices.");
});

test("on an empty form a crate and its price go in together; materials typed with it are named as cleared", async () => {
  const priced = await send(await page(), { crate: "248690", entry: "3s", payout: "9s", favor: "15" });
  expect(["entry", "payout", "favor"].map((name) => value(priced, name))).toEqual(["3s", "9s", "15"]);
  expect(notice(priced)).toBeNull();
  const both = await send(await page(), { crate: "248690", entry: "3s", quantity1: "2", unit1: "7s" });
  expect(value(both, "entry")).toBe("3s");
  expect(value(both, "unit1")).toBe("");
  expect(notice(both)).toBe("What you entered by hand was cleared: material prices and quantities.");
});

test("choosing to enter materials by hand holds, whatever item ID the writ field has", async () => {
  const byHand = await send(await page(), { crate: "", entryItem: "248690", quantity1: "1", unit1: "7s" });
  const again = await send(byHand, {});
  for (const document of [byHand, again]) {
    expect(pickedCrate(document)).toBe("");
    expect(value(document, "entryItem")).toBe("Waylaid Crate: Earthly Expert Herbs (248690)");
    expect(value(document, "unit1")).toBe("7s");
  }
});

test("a value the form cannot read comes back in an open section with what is wrong beside it", async () => {
  const start = await page();
  // The browser must not stop the form itself: it cannot point at a field in a closed section.
  expect(start.querySelector("form")!.hasAttribute("novalidate")).toBe(true);
  expect(start.querySelector("[aria-invalid]")).toBeNull();
  const sent = await send(start, { entry: "bad", payout: "9s", favor: "many", quantity1: "0", unit1: "x" });
  expect(adjust(sent).hasAttribute("open")).toBe(true);
  const marked = [...sent.querySelectorAll<HTMLInputElement>("form [aria-invalid=true]")];
  const wrong: Record<string, string> = {
    entry: "Not a price. Write it like 1g 27s 2c.", favor: "Enter a whole number.",
    quantity1: "Enter a quantity, 1 or more.", unit1: "Not a price. Write it like 1g 27s 2c.",
  };
  expect(Object.fromEntries(marked.map((field) => [field.name, sent.getElementById(field.getAttribute("aria-describedby")!.split(" ")[0])!.textContent]))).toEqual(wrong);
  for (const field of marked) expect(field.closest("details")).toBe(adjust(sent));
  expect(value(sent, "entry")).toBe("bad");
  expect(value(sent, "payout")).toBe("9s");
  // The page lands on the result, past the form: the first stops from there lead back to each wrong field.
  const result = sent.getElementById("delivery-result")!;
  expect(result.querySelector("[role=alert]")!.textContent).toContain("Nothing was calculated yet. Fix these fields");
  const links = [...result.querySelectorAll("a")];
  expect(links.map((a) => a.textContent)).toEqual(["Writ price", "Merchant’s Favor earned", "Bundle 1, quantity", "Bundle 1, price per unit"]);
  expect(links.map((a) => sent.getElementById(a.getAttribute("href")!.slice(1)))).toEqual(marked);
  expect((await send(sent, { entry: "3s", favor: "", quantity1: "1", unit1: "1s" })).querySelector("[aria-invalid]")).toBeNull();
});

const choicesIn = (document: Document) => [...document.querySelectorAll<HTMLButtonElement>("#delivery-result ul ul button")];
/** What the browser sends when a choice is pressed: the form as it stands, and the choice itself. */
const choose = (document: Document, choice: HTMLButtonElement, edits: Record<string, string> = {}) => {
  // The choices stand outside the form, so each names it: that is what makes it work without scripts.
  expect([choice.type, choice.getAttribute("form")]).toEqual(["submit", document.querySelector("form")!.id]);
  return send(document, { ...edits, [choice.name]: choice.value });
};

test("a material typed by name is found, priced and written back with its ID", async () => {
  const market = { realm: "forever-pvp", house: "horde" };
  const sent = await send(await page(), { ...market, item1: "khadgar's whisker", quantity1: "10", entry: "0" });
  expect(sent.querySelector("[aria-invalid]")).toBeNull();
  expect(value(sent, "item1")).toBe("Khadgar's Whisker (3358)");
  const row = sent.querySelector("#delivery-result tbody tr")!.textContent!;
  expect(row).toContain("Khadgar's Whisker");
  expect(row).toContain("39s 70c");
  // What the field shows is read the same way when it is sent again, and an ID gives the same answer.
  for (const item1 of ["Khadgar's Whisker (3358)", "3358"]) {
    const again = await send(sent, { item1 });
    expect(value(again, "item1")).toBe("Khadgar's Whisker (3358)");
    expect(again.querySelector("#delivery-result tbody tr")!.textContent).toBe(row);
  }
});

test("a name two items share is never guessed: each choice sends the form as it stands, later edits included", async () => {
  const sent = await send(await page(), { entry: "3s", payout: "9s", item1: "Rough Stone", quantity1: "2", unit1: "7s", item2: "solid", quantity2: "4" });
  expect(value(sent, "item1")).toBe("Rough Stone");
  expect(sent.querySelector("#delivery-result tbody")).toBeNull();
  const field = sent.querySelector("input[name=item1]")!;
  expect(field.getAttribute("aria-invalid")).toBe("true");
  expect(sent.getElementById(field.getAttribute("aria-describedby")!)!.textContent).toContain("More than one item could match");
  expect(adjust(sent).hasAttribute("open")).toBe(true);
  const choices = choicesIn(sent);
  expect(choices.map((c) => c.textContent)).toEqual(expect.arrayContaining(["Rough StoneItem 50001", "Rough StoneItem 50002"]));
  const second = choices.find((c) => c.textContent!.includes("50002"))!;
  const kept = ["entry", "payout", "quantity1", "unit1", "quantity2"];
  const next = await choose(sent, second);
  expect(value(next, "item1")).toBe("Rough Stone (50002)");
  expect(kept.map((name) => value(next, name))).toEqual(["3s", "9s", "2", "7s", "4"]);
  expect(notice(next)).toBeNull();
  // The page is still a form while the choices show: what is changed there goes along with the choice.
  const edited = await choose(sent, second, { entry: "11s", quantity1: "6" });
  expect(value(edited, "item1")).toBe("Rough Stone (50002)");
  expect(kept.map((name) => value(edited, name))).toEqual(["11s", "9s", "6", "7s", "4"]);
  // A crate picked at the same time is still a new delivery, and still says what went.
  const crate = await choose(sent, second, { crate: "248690" });
  expect(crate.querySelector<HTMLInputElement>("input[name=item1]")!.type).toBe("hidden");
  expect(notice(crate)).toContain("What you entered by hand was cleared");
});

test("one near match asks for a yes, not for a pick between several", async () => {
  const sent = await send(await page(), { item1: "Solid Sto (999)", quantity1: "1", unit1: "1s", entry: "0" });
  const [only, ...others] = choicesIn(sent);
  expect([only.textContent, others.length]).toEqual(["Solid StoneItem 50003", 0]);
  const field = sent.querySelector("input[name=item1]")!;
  expect(sent.getElementById(field.getAttribute("aria-describedby")!)!.textContent).toBe("One item could match. Confirm it in the list under the form.");
  expect(sent.getElementById("delivery-result")!.textContent).toContain("Is it this one?");
  expect(value(await choose(sent, only), "item1")).toBe("Solid Stone (50003)");
});

test("an ID with leading zeros still reads as that ID, with or without names", async () => {
  const saved = { calculate: "1", entryItem: "0050003", item1: "003357", quantity1: "1", unit1: "1s", entry: "0" };
  const named = await page(saved);
  expect([value(named, "entryItem"), value(named, "item1")]).toEqual(["Solid Stone (50003)", "Liferoot (3357)"]);
  searchNames = null;
  const unread = await page(saved);
  expect(unread.querySelector("[aria-invalid]")).toBeNull();
  expect(unread.querySelectorAll("#delivery-result tbody tr")).toHaveLength(1);
});

test("a name nothing matches, and names that can't be read, are told apart; an ID works either way", async () => {
  const nothing = await send(await page(), { item1: "zzqqy", quantity1: "1", unit1: "1s", entry: "0" });
  expect(nothing.querySelector("#delivery-result")!.textContent).toContain("No item found for “zzqqy”.");
  expect(value(nothing, "item1")).toBe("zzqqy");
  searchNames = null;
  const unread = await send(await page(), { item1: "Liferoot", quantity1: "1", unit1: "1s", entry: "0" });
  expect(unread.querySelector("#delivery-result")!.textContent).toContain("Item names could not be searched right now.");
  expect(unread.querySelector("#delivery-result")!.textContent).not.toContain("No item found");
  const byId = await send(unread, { item1: "3357" });
  expect(byId.querySelectorAll("#delivery-result tbody tr")).toHaveLength(1);
});

test("a writ is found by name, and picking a crate afterwards says the writ and its materials went", async () => {
  const writ = await send(await page(), { entryItem: "Solid Stone", item1: "Liferoot", quantity1: "1", unit1: "1s", entry: "2s" });
  expect(value(writ, "entryItem")).toBe("Solid Stone (50003)");
  const crate = await send(writ, { crate: "248690" });
  expect(notice(crate)).toBe("What you entered by hand was cleared: crate or writ price, material prices, writ, materials and quantities.");
  // A crate's own materials are not fields to fill in.
  expect(crate.querySelector<HTMLInputElement>("input[name=item1]")!.type).toBe("hidden");
});
