import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { armoryCharacter } from "@/lib/armory.fixture";
import { ALL_SHOWN } from "@/lib/character-armory";
import type { ItemTip } from "@/lib/game-assets";
import { ArmoryPart } from "./armory-part";

const SLOTS = ["HEAD", "NECK", "SHOULDER", "BACK", "CHEST", "WRIST", "HANDS", "WAIST", "LEGS", "FEET", "FINGER_1", "FINGER_2", "TRINKET_1", "TRINKET_2", "MAIN_HAND", "OFF_HAND", "RANGED"];
// A full kit read with no item level, beside a total an earlier read stored from one known item (#2184).
const character = armoryCharacter({
  itemLevel: 3, gearScore: 5, equippedItemLevel: null, averageItemLevel: null,
  equipment: SLOTS.map((slot, i) => ({ slot, itemId: 1000 + i, name: slot, level: null, quality: "RARE", inventoryType: slot })),
});
const tips = (known: number) => new Map(SLOTS.slice(0, known).map((slot, i) => [1000 + i, { id: 1000 + i, name: slot, quality: 3, level: 63, icon: null, why: [], lines: [], stats: [], effects: [] } as unknown as ItemTip]));
const text = (known: number, gear = true) => renderToStaticMarkup(<ArmoryPart armory={{ character, shown: { ...ALL_SHOWN, gear } }} tips={tips(known)} />).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("the character page shows the same item level and Gear Score as the armory page, and says where they come from", () => {
  expect(text(17)).toMatch(/Item level 63 Gear Score 63/);
  expect(text(17)).toContain("computed from 17 of 17 slots");
});

test("too few known levels: no number, and the page says so; nothing of it with the gear switched off", () => {
  expect(text(3)).not.toMatch(/Item level \d/);
  expect(text(3)).toContain("Item levels are known for 3 of 17 slots");
  expect(text(17, false)).not.toMatch(/Gear Score|item level/i);
});
