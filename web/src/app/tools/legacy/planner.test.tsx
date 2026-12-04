// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import legacyPerks from "@/data/game-data/legacy-perks.json";
import type { LegacyPerkCatalog } from "@kb/legacy-perks/catalog";
import LegacyPlanner from "./LegacyPlanner";
import { encodePlan, type Purchase } from "./plan";
import { loadPerkArt } from "./perk-art";
import { memoryStore } from "@/lib/game-assets.fixture";

// Same serializable catalog passed into the client component by the server; page.test validates the actual JSON.
const LEGACY_PERKS = legacyPerks as LegacyPerkCatalog;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.history.replaceState(null, "", "/tools/legacy");
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  Reflect.deleteProperty(navigator, "clipboard");
  vi.unstubAllGlobals();
});

const render = () => act(async () => root.render(<LegacyPlanner catalog={LEGACY_PERKS} />));
const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((element) =>
  (element.getAttribute("aria-label") ?? element.textContent?.trim()) === label)!;
const click = (label: string) => act(async () => button(label).click());
const focus = (label: string) => act(async () => button(label).focus());
const press = (key: string) => act(async () => {
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
});

test("edits ranks, explains stored blockers, and restores a saved plan after reset", async () => {
  await render();
  await click("Dedicated Study");
  expect(button("Add rank to Dedicated Study").disabled).toBe(true);
  expect(text()).toContain("Requires Bartering.");
  await click("Bartering");
  expect(button("Add rank to Bartering").disabled).toBe(false);
  expect(text()).toContain("May need 5 points in this tree first (unconfirmed). You have 0.");
  await click("Add rank to Bartering");
  expect(text()).toContain("May need 5 points in this tree first (unconfirmed). You had 0 before the first rank.");
  await click("Dedicated Study");
  await click("Add rank to Dedicated Study");
  await click("Bartering");
  expect(button("Remove rank from Bartering").disabled).toBe(true);
  expect(text()).toContain("2 ranks planned");
  const budget = container.querySelector('[role="meter"]')!;
  expect(budget.getAttribute("aria-valuenow")).toBe("2");
  expect(budget.getAttribute("aria-valuemax")).toBe("16");
  await click("Save on this device");
  await click("Reset plan");
  expect(text()).toContain("2 ranks planned");
  expect(text()).toContain("Reset clears every planned rank.");
  // Each step removes the pressed button, so focus is moved on purpose.
  expect(document.activeElement).toBe(button("Keep plan"));
  await click("Keep plan");
  expect(text()).toContain("2 ranks planned");
  expect(text()).toContain("Plan kept.");
  expect(document.activeElement).toBe(button("Reset plan"));
  // A rank edit while armed disarms the reset: the warning named a different plan.
  await click("Reset plan");
  await click("Dedicated Study");
  await click("Remove rank from Dedicated Study");
  expect(text()).toContain("1 rank planned");
  expect(button("Confirm reset")).toBeUndefined();
  await click("Add rank to Dedicated Study");
  await click("Reset plan");
  await click("Confirm reset");
  expect(text()).toContain("0 ranks planned");
  expect(text()).toContain("Plan reset.");
  expect(document.activeElement).toBe(button("Load saved plan"));
  await click("Load saved plan");
  expect(text()).toContain("2 ranks planned");
  expect(text()).toContain("Loaded the saved plan.");
});

test("arrow keys move the single tile tab stop within each tree", async () => {
  await render();
  const grids = [...container.querySelectorAll("[data-legacy-grid]")];
  const tabStops = () => grids.map((grid) => grid.querySelectorAll("button[tabindex='0']").length);
  expect(tabStops()).toEqual([1, 1, 1]);
  await focus("Master Chef");
  await press("ArrowDown");
  expect(document.activeElement).toBe(button("Bartering"));
  expect(button("Bartering").getAttribute("aria-pressed")).toBe("true");
  await press("ArrowRight");
  expect(document.activeElement).toBe(button("Dedicated Study"));
  await press("ArrowLeft");
  await press("ArrowUp");
  expect(document.activeElement).toBe(button("Master Chef"));
  await press("ArrowUp");
  expect(document.activeElement).toBe(button("Master Chef"));
  expect(tabStops()).toEqual([1, 1, 1]);
  const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(tab);
  expect(tab.defaultPrevented).toBe(false);
});

test("tile rank shortcuts obey prerequisites and announce singular and plural rank limits", async () => {
  await render();
  const description = (name: string) => button(name).getAttribute("aria-describedby")!
    .split(" ").map((id) => document.getElementById(id)?.textContent).join(" ");
  expect(description("Dedicated Study")).toBe("0 of 1 rank");
  expect(description("Master Chef")).toBe("0 of 5 ranks");
  await focus("Dedicated Study");
  await press("+");
  expect(text()).toContain("0 ranks planned");
  await press("ArrowLeft");
  await press("=");
  await press("ArrowRight");
  await press("+");
  await press("+");
  expect(description("Dedicated Study")).toBe("1 of 1 rank");
  expect(text()).toContain("2 ranks planned");
  await press("ArrowLeft");
  await press("-");
  expect(text()).toContain("Remove dependent ranks first.");
  expect(text()).toContain("2 ranks planned");
  await press("ArrowRight");
  await press("-");
  await press("ArrowLeft");
  await press("-");
  expect(text()).toContain("0 ranks planned");
});

test("opens a share link in purchase order and exposes a manual link when clipboard access fails", async () => {
  const find = (name: string): Purchase => {
    const node = LEGACY_PERKS.trees.flatMap((tree) => tree.nodes).find((perk) => perk.entries[0]?.name === name)!;
    return [node.id, node.entries[0]!.id];
  };
  const code = encodePlan(LEGACY_PERKS.build.buildId, [find("Bartering"), find("Dedicated Study"), find("Well Rested")]);
  window.history.replaceState(null, "", `/tools/legacy#everloot-cookie-rejected&legacy=${code}&everloot-analytics-rejected`);
  await render();
  expect(text()).toContain("3 ranks planned");
  expect(text()).toContain("Loaded the linked plan.");

  const copyLabel = container.querySelector<HTMLElement>("button [data-copy-labels] span:not([aria-hidden])")!;
  expect(copyLabel.textContent).toBe("Copy link");
  await act(async () => copyLabel.closest("button")!.click());
  const link = container.querySelector<HTMLInputElement>('input[aria-label="Plan link"]')!;
  expect(new URL(link.value).hash).toBe(`#legacy=${code}`);

  await click("Reset plan");
  await click("Confirm reset");
  expect(window.location.hash).toBe("#everloot-cookie-rejected&everloot-analytics-rejected");
  expect(text()).toContain("0 ranks planned");
  await act(async () => {
    window.history.replaceState(null, "", "/tools/legacy#legacy=invalid");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(text()).toContain("This linked Legacy plan is damaged or uses an unsupported format.");
  expect(text()).toContain("0 ranks planned");
});

test("uses spell art when it is available for the selected perk", async () => {
  const entry = LEGACY_PERKS.trees[0]!.nodes.find((node) => node.id === 110289)!.entries[0]!;
  const art = {
    [entry.id]: {
      name: entry.name!,
      text: "Example effect supplied by the spell store.",
      icon: "https://example.test/icon.webp",
      partial: false,
      label: LEGACY_PERKS.label,
    },
  };
  await act(async () => root.render(<LegacyPlanner catalog={LEGACY_PERKS} art={art} />));
  expect(button(entry.name!).querySelector("img")?.getAttribute("src")).toBe(art[entry.id].icon);
  expect(text()).toContain(art[entry.id].text);
});

test("reads effects by definition and spell from the private store and omits missing text", async () => {
  const node = LEGACY_PERKS.trees[0]!.nodes.find((node) => node.entries[0]?.maxRanks === 2)!;
  const entry = node.entries[0]!;
  const build = LEGACY_PERKS.build;
  const prefix = `${build.product}-${build.buildId}-${build.buildConfig.slice(0, 8)}`;
  const store = memoryStore({
    [`${prefix}/legacy-perk-effects.json`]: {
      schema: "everloot.legacy-perk-effects/1",
      build,
      spells: {
        [entry.definitionId]: {
          spellId: entry.spellId,
          description: { text: "Example stored effect.", unresolved: [] },
          ranks: [
            { text: "Example rank one effect.", unresolved: [] },
            { text: "Example rank two effect.", unresolved: [] },
          ],
        },
      },
    },
  });
  const { catalog, art } = await loadPerkArt(LEGACY_PERKS, store);
  expect(art[entry.id]?.text).toBe("Example stored effect.");
  await act(async () => root.render(<LegacyPlanner catalog={catalog} art={art} />));
  expect(text()).not.toContain("Example rank");
  await click(entry.name!);
  expect(text()).toContain("Example rank one effect.");
  await click(`Add rank to ${entry.name}`);
  await click(`Add rank to ${entry.name}`);
  expect(text()).toContain("Example rank two effect.");
  await click("Master Chef");
  expect(text()).not.toContain("Example rank");
  expect(text()).not.toContain("Some values are unresolved.");
});
