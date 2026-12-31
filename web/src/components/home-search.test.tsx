// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, prefetch() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import HomeSearch from "./HomeSearch";

let container: HTMLDivElement;
let root: Root;
const width = (wide: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const show = (players: boolean, guilds: boolean) => act(async () => root.render(<HomeSearch players={players} guilds={guilds} />));
const words = () => container.querySelector("input[name=q]")!.getAttribute("placeholder");
const chips = () => [...container.querySelectorAll("ul[aria-label=Examples] a")].map((a) => [a.textContent, a.getAttribute("href")]);

test("the box and its buttons name players and guilds first, in fewer words on a phone", async () => {
  width(true);
  await show(true, true);
  expect(words()).toBe("Search a player, guild, item or quest");
  expect(chips()).toEqual([
    ["Find a player", "/players"], ["Find a guild", "/rankings#guilds"],
    ["Look up an item", "/database/items"], ["Find a quest", "/database/quests"], ["Ask the AI", "/chat"],
  ]);
  width(false);
  await act(async () => root.unmount());
  root = createRoot(container);
  await show(true, true);
  expect(words()).toBe("Player, guild, item or quest");
});

test.each([
  [true, false, "Search a player, item or quest", "Find a player"],
  [false, true, "Search a guild, item or quest", "Find a guild"],
  [false, false, "Search an item or quest", "Look up an item"],
])("a kind without its pages is not named (players %s, guilds %s)", async (players, guilds, text, first) => {
  width(true);
  await show(players, guilds);
  expect(words()).toBe(text);
  expect(chips()[0][0]).toBe(first);
  expect(chips()).toHaveLength(3 + Number(players) + Number(guilds));
});
