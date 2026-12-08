// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import LevelingGuide from "./leveling-guide";
import type { ProfessionGuideRecipe } from "@/lib/profession-guide-data";

const recipes: ProfessionGuideRecipe[] = [{
  id: 10, name: "Practice Potion", reagents: [{ itemId: 11, count: 2 }],
  windows: [{ fromSkill: 1, toSkill: 3, points: 1, chance: 1, evidence: "observed" }],
  prices: { materials: null }, trainingCopper: 15, output: { itemId: 13, minimum: 1, maximum: 1 },
  source: { kind: "trainer", npcIds: [12], provider: "everloot" },
}];

test("optimizes the shopping cost across recipes and leaves inaccessible patterns out", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ houses: {} }) })));
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    const base = recipes[0]!;
    const window = (fromSkill: number) => [{ fromSkill, toSkill: fromSkill + 1, points: 1, chance: 1, evidence: "verified" as const }];
    await act(async () => root.render(<LevelingGuide profession="Leatherworking" from={1} to={3}
      items={{ 1: { name: "Raw hide" }, 2: { name: "Cured hide" }, 3: { name: "Leather" } }}
      vendor={{ 1: 6, 2: 10, 3: 5 }}
      recipes={[
        { ...base, name: "Armor kit", reagents: [{ itemId: 3, count: 1 }], windows: window(1) },
        { ...base, id: 20, name: "Cure hide", reagents: [{ itemId: 1, count: 1 }], windows: window(1),
          output: { itemId: 2, minimum: 1, maximum: 1 } },
        { ...base, id: 30, name: "Shoulders", reagents: [{ itemId: 2, count: 1 }], windows: window(2) },
        { ...base, id: 40, name: "Centaur armor kit", reagents: [], windows: window(2),
          source: { kind: "teaching-item", teachingItemIds: [252833], npcIds: [253139], offers: [] } },
      ]} />));
    expect(host.querySelector('ol')?.textContent).toContain("Cure hide");
    expect(host.querySelector('ol')?.textContent).toContain("Shoulders");
    expect(host.querySelector('ol')?.textContent).not.toContain("Centaur armor kit");
    const shopping = host.querySelector("#shopping-list");
    expect(shopping?.textContent).toContain("Raw hide");
    expect(shopping?.textContent).not.toContain("Cured hide");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

test("plans a character route with training and a bag-adjusted shopping list", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ houses: {} }) })));
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<LevelingGuide profession="Alchemy" recipes={recipes} items={{ 11: { name: "Peacebloom" } }}
      from={1} to={3} vendor={{ 11: 5 }} rankStops={[{ cap: 2, spellId: 1, nextSpellId: 2, nextRank: "Journeyman",
        nextCap: 75, source: { kind: "trainer", npcIds: [12], minimumSkill: 1, build: "1.60.1.71139", asOf: "2026-11-28" } }]} />));
    const edit = async (label: string, value: string) => act(async () => {
      const field = host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await edit("Trained skill cap", "2");
    await edit("Owned material quantity", "3");
    const add = [...host.querySelectorAll("button")].find(button => button.textContent === "Set owned quantity")!;
    await act(async () => add.click());
    const route = host.querySelector('[aria-label="Character leveling route"]')!;
    expect(route.closest("details")).toBeNull();
    expect(host.querySelector("#shopping-list")).toBeNull();
    expect(route.textContent).toContain("Train Journeyman");
    expect(route.textContent).toContain("1 × Peacebloom");
    expect(route.textContent).toContain("Estimated purchases 5c");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

test("a missing rank source stops the shopping list at the cap even when a recipe spans it", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ houses: {} }) })));
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<LevelingGuide profession="Alchemy" recipes={recipes} items={{ 11: { name: "Peacebloom" } }}
      from={1} to={3} vendor={{ 11: 5 }} rankStops={[{ cap: 2, spellId: 1, nextSpellId: 2, nextRank: "Journeyman", nextCap: 75 }]} />));
    const shopping = host.querySelector("#shopping-list");
    expect(shopping?.textContent).toContain("Materials through skill 2");
    expect(shopping?.textContent).toContain("2 × Peacebloom");
    expect(shopping?.textContent).not.toContain("4 × Peacebloom");
    expect(host.querySelector('[aria-labelledby="profession-next-step"]')?.textContent).toContain("to reach skill 2");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

test("uses the linked character's rank and cap and shows their own shopping list", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ houses: {} }) })));
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<LevelingGuide profession="Alchemy" from={2} to={3} recipes={recipes}
      items={{ 11: { name: "Peacebloom" } }} vendor={{ 11: 5 }}
      character={{ name: "Bramble", skill: 2, cap: 75, level: 40, asOf: "2026-11-29", standings: {}, completedQuests: [] }} />));
    expect(host.textContent).toContain("Bramble");
    const personal = host.querySelector('[aria-label="Character leveling route"]');
    expect(personal?.textContent).toContain("Craft 1 × Practice Potion");
    expect(personal?.textContent).toContain("2 × Peacebloom");
    expect(host.querySelector("#shopping-list")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

test("updates the route and shareable URL as skill changes while keeping the last valid plan during editing", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const fetcher = vi.fn(async () => ({ ok: true, json: async () => ({ houses: {} }) }));
  vi.stubGlobal("fetch", fetcher);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  window.history.replaceState(null, "", "/tools/professions/alchemy?class=mage#prof-path");
  try {
    await act(async () => root.render(<LevelingGuide profession="Alchemy" recipes={recipes}
      items={{ 11: { name: "Peacebloom", icon: "/peacebloom.webp" }, 13: { name: "Practice Potion", icon: "/practice-potion.webp" } }} from={1} to={3} />));
    const material = host.querySelector<HTMLAnchorElement>('#shopping-list a[href="/database/items/11"]')!;
    expect(material.querySelector("img")?.getAttribute("src")).toBe("/peacebloom.webp");
    expect(material.dataset.itemPreview).toBe("Peacebloom");
    expect(host.textContent).toContain("Practice Potion");
    expect(host.textContent).toContain("4 × Peacebloom");
    expect(host.textContent).toContain("Copy shopping list");
    expect(host.textContent).not.toContain("Copy for Everloot");
    expect(host.textContent).not.toContain("Plan route");
    expect(host.querySelector('a[href="/database/npcs/12"]')).toBeNull();
    const details = [...host.querySelectorAll("details")].find(node => node.querySelector("summary")?.textContent?.startsWith("Recipe details"))!;
    expect(details.querySelector("summary")?.textContent).toContain("Trainer");
    expect(details.closest("li")?.querySelector("img")?.getAttribute("src")).toBe("/practice-potion.webp");
    await act(async () => { details.open = true; details.dispatchEvent(new Event("toggle")); });
    expect(host.querySelector('a[href="/database/npcs/12"]')).not.toBeNull();
    expect(details.querySelector('a[href="/database/items/13"] img')?.getAttribute("src")).toBe("/practice-potion.webp");
    expect(details.querySelector('a[href="/database/items/11"] img')?.getAttribute("src")).toBe("/peacebloom.webp");
    const input = (selector: string) => host.querySelector<HTMLInputElement>(selector)!;
    const goal = input('input[name="to"]');
    const start = input('input[name="from"]');
    const currentSlider = input('[aria-label="Current skill slider"]');
    const targetSlider = input('[aria-label="Target skill slider"]');
    const edit = async (field: HTMLInputElement, value: string) => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await edit(goal, "");
    expect(host.textContent).toContain("Skill 1–3");
    expect(host.textContent).toContain("Enter whole skills");
    await edit(goal, "5");
    expect(targetSlider.value).toBe("5");
    expect(host.textContent).toContain("3–5");
    expect(host.textContent).toContain("Recipe evidence missing");
    expect(window.location.search).toBe("?class=mage&from=1&to=5");
    expect(window.location.hash).toBe("#prof-path");
    await edit(currentSlider, "6");
    expect(start.value).toBe("4");
    expect(host.textContent).toContain("Skill 4–5");
    await edit(goal, "");
    await edit(targetSlider, "25");
    expect(goal.value).toBe("25");
    expect(host.textContent).toContain("Skill 4–25");
    await edit(targetSlider, "1");
    expect(targetSlider.value).toBe("5");
    expect(goal.value).toBe("5");
    expect(window.location.search).toBe("?class=mage&from=4&to=5");
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
  }
});

test("switches faction prices, labels stale quotes, and copies the current material list", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const fetcher = vi.fn(async (input: string) => {
    const query = new URL(input, "https://test.invalid").searchParams;
    if (!query.has("house")) return { ok: true, json: async () => ({ houses: { "Forever PvP": ["Alliance", "Horde"] } }) };
    const alliance = query.get("house") === "Alliance";
    return { ok: true, json: async () => ({ ok: true, items: [[11, 100, alliance ? 30 : 70, 100, 12, "2026-11-24", 3, null, alliance ? 3 : 1, null]] }) };
  });
  vi.stubGlobal("fetch", fetcher);
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const host = document.createElement("div");
  const root = createRoot(host);
  const button = (label: string) => [...host.querySelectorAll("button")].find(node =>
    node.textContent === label || node.querySelector("[data-copy-labels] > span")?.textContent === label)!;
  const change = async (label: string, value: string) => {
    const input = [...host.querySelectorAll("label")].find(node => node.textContent?.startsWith(label))!.querySelector("select")!;
    await act(async () => {
      input.value = value;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };
  try {
    await act(async () => root.render(<LevelingGuide profession="Alchemy" recipes={recipes} items={{ 11: { name: "Peacebloom" } }} from={1} to={3} />));
    expect(host.textContent).not.toContain("Load auction prices");
    await change("Realm", "Forever PvP");
    await act(async () => button("Alliance").click());
    expect(host.textContent).toContain("1s 20c");
    expect(host.textContent).toContain("2026-11-24, stale");
    await act(async () => button("Horde").click());
    expect(host.textContent).toContain("2s 80c");
    expect(host.textContent).not.toContain("1s 20c");
    expect(fetcher.mock.calls.filter(([input]) => input.includes("items=11"))).toHaveLength(2);
    await act(async () => button("Copy shopping list").click());
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("4 × Peacebloom · 2s 80c"));
  } finally {
    await act(async () => root.unmount());
    window.localStorage.clear();
    window.history.replaceState(null, "", "/");
    Reflect.deleteProperty(navigator, "clipboard");
    vi.unstubAllGlobals();
  }
});

test("shows a continuous recipe once while preserving its skill bands, output and shopping total", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ houses: {} })));
  const host = document.createElement("div");
  const root = createRoot(host);
  const potion: ProfessionGuideRecipe = { ...recipes[0]!, windows: [
    { fromSkill: 1, toSkill: 3, points: 1, chance: 1, evidence: "observed" },
    { fromSkill: 3, toSkill: 5, points: 1, chance: 0.5, evidence: "modeled" },
  ] };
  try {
    await act(async () => root.render(<LevelingGuide profession="Alchemy" recipes={[potion]} from={1} to={5}
      items={{ 11: { name: "Peacebloom" }, 13: { name: "Practice Potion", icon: "/potion.webp" } }} vendor={{ 11: 10 }} />));
    const craftLinks = host.querySelectorAll('a[href="/database/spells/10"]');
    expect(craftLinks).toHaveLength(1);
    const row = craftLinks[0]!.closest("li")!;
    expect(row.textContent).toContain("1–5");
    expect(row.textContent).toContain("6 × Practice Potion");
    expect(row.textContent).toContain("1s 20c");
    expect(row.querySelector('a[href="/database/items/13"] img')?.getAttribute("src")).toBe("/potion.webp");
    expect(host.querySelector("#shopping-list")?.textContent).toContain("12 × Peacebloom");
    const details = row.querySelector("details")!;
    await act(async () => { details.open = true; details.dispatchEvent(new Event("toggle")); });
    expect(details.textContent).toContain("Skill 1–3 · 2 crafts");
    expect(details.textContent).toContain("Skill 3–5 · 4 crafts");
    expect(details.textContent).toContain("Produces 1 × Practice Potion per craft.");
  } finally {
    await act(async () => root.unmount());
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
  }
});

test("copies TradeSkillMaster and Auctionator import strings from the shopping list and says so", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ houses: {} })));
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const host = document.createElement("div");
  const root = createRoot(host);
  const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("#shopping-list button")].find(node =>
    node.querySelector("[data-copy-labels] > span")?.textContent === label)!;
  const status = () => [...host.querySelectorAll('#shopping-list [role="status"]')].map(node => node.textContent).join(" ");
  try {
    await act(async () => root.render(<LevelingGuide profession="Alchemy" recipes={recipes} items={{ 11: { name: "Peacebloom" } }}
      from={1} to={3} vendor={{ 11: 5 }} />));
    expect(host.querySelector("#shopping-list")?.textContent).toContain("Export to an auction addon");
    expect(host.textContent).toContain("choose Import Group, paste and confirm");
    await act(async () => button("Copy for TradeSkillMaster").click());
    expect(writeText).toHaveBeenLastCalledWith("i:11");
    expect(status()).toContain("Copied for TradeSkillMaster: 1 item, no quantities.");
    await act(async () => button("Copy for Auctionator").click());
    expect(writeText).toHaveBeenLastCalledWith('Alchemy 1-3^"Peacebloom";;;;;;;;;;;#;;4');
    expect(status()).toContain("Copied for Auctionator: 1 item with quantities.");
  } finally {
    await act(async () => root.unmount());
    window.history.replaceState(null, "", "/");
    Reflect.deleteProperty(navigator, "clipboard");
    vi.unstubAllGlobals();
  }
});

test("leaves a material with no known name out of the Auctionator string", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ houses: {} })));
  const host = document.createElement("div");
  const root = createRoot(host);
  const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("#shopping-list button")].find(node =>
    node.querySelector("[data-copy-labels] > span")?.textContent === label)!;
  try {
    await act(async () => root.render(<LevelingGuide profession="Alchemy" recipes={recipes} items={{}} from={1} to={3} vendor={{ 11: 5 }} />));
    expect(button("Copy for TradeSkillMaster").disabled).toBe(false);
    expect(button("Copy for Auctionator").disabled).toBe(true);
    expect(host.querySelector("#shopping-list")?.textContent).toContain("No items to export.");
  } finally {
    await act(async () => root.unmount());
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
  }
});
