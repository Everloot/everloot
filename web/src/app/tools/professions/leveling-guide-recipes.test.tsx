// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import type { ProfessionGuideRecipe } from "@/lib/profession-guide-data";
import { moneyText } from "@/test/money";
import LevelingGuide, { type GuideCharacter } from "./leveling-guide";

const trained: ProfessionGuideRecipe = {
  id: 1, name: "Mana Potion", reagents: [{ itemId: 11, count: 1 }],
  windows: [{ fromSkill: 1, toSkill: 21, points: 1, chance: 1, evidence: "observed" }],
  prices: { materials: null }, trainingCopper: 0, output: null, source: { kind: "trainer", npcIds: [5], provider: "everloot" },
};
const sold: ProfessionGuideRecipe = {
  ...trained, id: 2, name: "Elixir of Defense", reagents: [{ itemId: 12, count: 1 }], trainingCopper: null,
  source: { kind: "teaching-item", teachingItemIds: [50], npcIds: [], offers: [] }, tradableItems: [{ itemId: 50 }],
};
const items = { 11: { name: "Peacebloom" }, 12: { name: "Silverleaf" }, 50: { name: "Recipe: Elixir of Defense" } };

type Listing = { copper: number; listed?: number; age?: number };
type Setup = { trained?: ProfessionGuideRecipe; character?: GuideCharacter; recipe?: Listing; realm?: string; house?: string; sold?: ProfessionGuideRecipe; failRecipes?: boolean; hold?: Promise<void> };
let done: (() => Promise<void>) | undefined;
afterEach(async () => { await done?.(); done = undefined; vi.unstubAllGlobals(); });

async function show({ recipe, realm = "Forever PvP", house = "Horde", sold: pattern = sold, trained: own = trained, character, failRecipes = false, hold }: Setup = {}) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.localStorage.clear();
  window.history.replaceState(null, "", "/tools/professions/alchemy");
  const rows: Record<number, Listing | undefined> = { 11: { copper: 100 }, 12: { copper: 10 }, 50: recipe };
  const fetcher = vi.fn(async (input: string) => {
    if (!input.includes("items=")) return Response.json({ houses: { "Forever PvP": ["Alliance", "Horde"] } });
    const wanted = new URL(input, "https://everloot.test").searchParams.get("items")!.split(",").map(Number);
    if (wanted.includes(50)) await hold;
    if (failRecipes && wanted.includes(50)) return Response.json({ ok: false }, { status: 503 });
    return Response.json({ ok: true, items: wanted.flatMap(id => {
      const row = rows[id];
      return row ? [[id, row.copper, row.copper, row.copper, row.listed ?? 48, "2026-12-25", 3, null, row.age ?? 0, null]] : [];
    }) });
  });
  vi.stubGlobal("fetch", fetcher);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<LevelingGuide profession="Alchemy" recipes={pattern.trainingCopper === null ? [own] : [own, pattern]}
    auctionRecipes={pattern.trainingCopper === null ? [pattern] : []} character={character}
    items={items} from={1} to={21} initialRealm={realm} initialHouse={house} />));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  done = async () => { await act(async () => root.unmount()); host.remove(); };
  const button = (name: string) => [...host.querySelectorAll("button")].find(node => (node.getAttribute("aria-label") ?? node.textContent)?.startsWith(name));
  const asked = fetcher.mock.calls.flatMap(([url]) => new URL(url, "https://everloot.test").searchParams.get("items")?.split(",") ?? []);
  const summary = () => moneyText(host.querySelector("#shopping-list")!);
  return { host, button, asked, summary, route: () => moneyText(host.querySelector("ol")!) };
}

test("a listed recipe that pays for itself joins the route, with its price, listings and age", async () => {
  const ui = await show({ recipe: { copper: 500 } });
  expect(ui.route()).toContain("Elixir of Defense");
  expect(ui.route()).not.toContain("Mana Potion");
  expect(ui.route()).toContain("Buy this recipe at the auction house");
  expect(ui.route()).toContain("Recipe: Elixir of Defense");
  expect(ui.route()).toMatch(/5s.*48 listed/);
  expect(ui.route()).not.toContain("few listed");
  expect(ui.summary().split("Recipe: Elixir of Defense")).toHaveLength(2);
  // 20 crafts at 10c, and the recipe once.
  expect(ui.summary()).toContain("Estimated purchases, recipes included 7s");
});

test("says when few are listed, and one click plans without the recipe and back", async () => {
  const ui = await show({ recipe: { copper: 500, listed: 2 } });
  expect(ui.route()).toContain("few listed (2)");
  await act(async () => ui.button("Plan without this recipe")!.click());
  expect(ui.route()).toContain("Mana Potion");
  expect(ui.route()).not.toContain("Elixir of Defense");
  expect(ui.summary()).toContain("Estimated purchases 20s");
});

test("an expensive recipe changes nothing", async () => {
  const ui = await show({ recipe: { copper: 5000 } });
  expect(ui.route()).toContain("Mana Potion");
  expect(ui.host.textContent).not.toContain("Buy this recipe at the auction house");
  expect(ui.host.textContent).not.toContain("Could be cheaper");
});

test.each([["nothing is listed", undefined], ["the listing is out of date", { copper: 500, age: 3 }]])("when %s, the route stays and the recipe is named without a price", async (_, recipe) => {
  const ui = await show({ recipe });
  expect(ui.route()).toContain("Mana Potion");
  const hints = moneyText(ui.host.querySelector('[aria-labelledby="recipe-hints"]')!);
  expect(hints).toContain("Could be cheaper if you find this recipe");
  expect(hints).toContain("Recipe: Elixir of Defense");
  expect(hints).toContain("about 18s less in materials, before the price of the recipe");
  expect(hints).not.toContain("5s");
});

test("a failed recipe price request is said, and is not read as nothing listed", async () => {
  const ui = await show({ failRecipes: true });
  expect(ui.route()).toContain("Mana Potion");
  expect(ui.host.textContent).not.toContain("Could be cheaper");
  expect(ui.host.textContent).toContain("Some prices could not load. Retry prices");
});

test("the route is ready before the recipe prices are", async () => {
  let release = () => {};
  const ui = await show({ recipe: { copper: 500 }, hold: new Promise<void>(resolve => { release = resolve; }) });
  expect(ui.host.textContent).toContain("Checking recipes sold at the auction house…");
  expect(ui.summary()).toContain("Estimated purchases 20s");
  expect(ui.host.textContent).not.toContain("Could be cheaper");
  await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 0)); });
  expect(ui.host.textContent).not.toContain("Checking recipes");
  expect(ui.route()).toContain("Elixir of Defense");
});

test("without a realm the guide asks for no recipe prices and suggests none", async () => {
  const ui = await show({ recipe: { copper: 500 }, realm: "", house: "" });
  expect(ui.asked).toEqual([]);
  expect(ui.route()).toContain("Mana Potion");
  expect(ui.host.textContent).not.toContain("Could be cheaper");
});

test.each([
  ["a specialization", { itemId: 50, requiredAbility: 10656 }, "Dragonscale Leatherworking"],
  ["reputation", { itemId: 50, requiredStanding: { factionId: 529, standing: 6 } }, "Argent Dawn"],
])("a recipe that asks for %s stays out and keeps that on screen", async (_, item, words) => {
  const ui = await show({ recipe: { copper: 500 }, sold: { ...sold, tradableItems: [item] } });
  expect(ui.route()).toContain("Mana Potion");
  expect(ui.host.textContent).toContain(words);
  expect(ui.host.textContent).not.toContain("Buy this recipe at the auction house");
});

test.each([
  ["a specialization", { itemId: 50, requiredAbility: 10656 }, "Needs Dragonscale Leatherworking", undefined],
  ["reputation", { itemId: 50, requiredStanding: { factionId: 529, standing: 6 } }, "Honored with Argent Dawn", { copper: 500, age: 3 }],
])("the need for %s stays on screen when there is no current listing, with no price", async (_, item, words, recipe) => {
  const ui = await show({ recipe, sold: { ...sold, tradableItems: [item] } });
  const card = [...ui.host.querySelectorAll("details")].find(node => node.textContent?.startsWith("Patterns with extra requirements"))!;
  expect(moneyText(card)).toContain(`Recipe: Elixir of Defense · ${words}`);
  expect(moneyText(card)).not.toContain("Auction house");
  expect(moneyText(card)).not.toContain("5s");
});

test.each([
  ["costs more", trained.trainingCopper],
  ["cannot be compared, with an unknown trainer fee", null],
])("a listed recipe that covers a gap is named without a claim about the total when the route %s", async (_, trainingCopper) => {
  const ui = await show({ recipe: { copper: 5000 }, trained: { ...trained, trainingCopper, windows: [{ ...trained.windows[0]!, toSkill: 20 }] } });
  expect(ui.route()).toContain("Mana Potion");
  expect(ui.route()).not.toContain("Elixir of Defense");
  expect(ui.host.textContent).not.toContain("Could be cheaper");
  const named = moneyText(ui.host.querySelector('[aria-labelledby="gap-recipes"]')!);
  expect(named).toContain("Could cover more skill pointsNot in this route. Compare the price of the recipe before you buy it.");
  expect(named).not.toMatch(/total|cheaper|higher/i);
  expect(named).toMatch(/Recipe: Elixir of Defense · 50s · 48 listed · price from today · would cover about 1 more skill point$/);
});

test("a saving that also counts training is not called materials alone", async () => {
  const ui = await show({ trained: { ...trained, trainingCopper: 400 } });
  expect(moneyText(ui.host.querySelector('[aria-labelledby="recipe-hints"]')!)).toContain("about 22s less in materials and learning costs, before the price of the recipe");
});

test("a character's plan shows the auction purchase when a vendor asks more for the recipe", async () => {
  const character = { name: "Ember", skill: 1, cap: 75, level: 60, asOf: "2026-12-25", standings: {}, completedQuests: [] };
  const vendor: ProfessionGuideRecipe = { ...sold, trainingCopper: 800,
    source: { kind: "teaching-item", teachingItemIds: [50], npcIds: [7] } };
  const ui = await show({ recipe: { copper: 500, listed: 2, age: 1 }, sold: vendor, character });
  const text = moneyText(ui.host);
  expect(text).toMatch(/Buy this recipe at the auction house: Recipe: Elixir of Defense · 5s · few listed \(2\) · price 1 day old/);
  expect(ui.button("Plan without this recipe")).toBeDefined();
  await done!();
  // Out of date: the vendor's price counts, and no auction price hides in the total.
  const old = moneyText((await show({ recipe: { copper: 500, age: 3 }, sold: vendor, character })).host);
  expect(old).not.toContain("Buy this recipe at the auction house");
  expect(old).not.toContain("Estimated purchases 7s");
});

test("a recipe item that cannot be traded is never offered", async () => {
  const ui = await show({ recipe: { copper: 500 }, sold: { ...sold, tradableItems: undefined } });
  expect(ui.asked).not.toContain("50");
  expect(ui.host.textContent).not.toContain("Buy this recipe at the auction house");
  expect(ui.host.textContent).not.toContain("Could be cheaper");
});
