import { expect, test } from "vitest";
import { gearNumbers } from "@kb/armory/gear";
import { armoryCharacter, PROVEN } from "./armory.fixture";
import { gearNumbersNote, numberNotes, trustedNumbers, withFileLevels } from "./armory-file-levels";
import { ALL_SHOWN, shownCharacter, shownWithFileLevels } from "./character-armory";

// A row the crawler stored after Blizzard stopped sending item levels (2026-11-24/25): every item without one, and so
// no ranked item level and no Gear Score.
const noLevels = () => armoryCharacter({
  itemLevel: null, gearScore: null, equippedItemLevel: null, averageItemLevel: null,
  equipment: [
    { slot: "HEAD", itemId: 16846, name: "Giantstalker's Helmet", level: null, quality: "EPIC", inventoryType: "HEAD" },
    { slot: "MAIN_HAND", itemId: 17069, name: "Striker's Mark", level: null, quality: "RARE", inventoryType: "RANGEDRIGHT" },
    { slot: "CHEST", itemId: 99999, name: "Not In The Files", level: null, quality: "RARE", inventoryType: "CHEST" },
  ],
});
const files = new Map([[16846, 66], [17069, 69]]);

test("an item with no stored level takes the game files' level, and the numbers are computed as the crawler would from them", () => {
  const view = withFileLevels(noLevels(), (id) => files.get(id) ?? null);
  expect(view.character.equipment.map((i) => i.level)).toEqual([66, 69, null]);
  expect([...view.fromFiles]).toEqual(["HEAD", "MAIN_HAND"]);
  // The crawler's own formula over the same levels, where every slot is known (an empty slot counts 0)...
  const expected = gearNumbers([
    { slot: { type: "HEAD" }, item: { id: 16846 }, name: "", level: { value: 66 }, quality: { type: "EPIC" }, inventory_type: { type: "HEAD" } },
    { slot: { type: "MAIN_HAND" }, item: { id: 17069 }, name: "", level: { value: 69 }, quality: { type: "RARE" }, inventory_type: { type: "RANGEDRIGHT" } },
  ]);
  expect(expected.item_level).toBe(7);
  expect(withFileLevels({ ...noLevels(), equipment: noLevels().equipment.slice(0, 2) }, (id) => files.get(id) ?? null).character)
    .toMatchObject({ itemLevel: expected.item_level, gearScore: expected.gear_score });
  // ...but the chest the files do not know is left out, not counted 0: (66 + 69) / 16 known slots.
  expect(view.character.itemLevel).toBe(8);
  expect(view.computed).toEqual({ itemLevel: true, gearScore: true, slots: 16, withheld: false, unchecked: false });
  // Blizzard's own numbers are never computed.
  expect(view.character.averageItemLevel).toBeNull();
  expect(view.character.equippedItemLevel).toBeNull();
});

test("a stored level wins, and a stored number the levels agree with; nothing found leaves the character as stored", () => {
  const stored = armoryCharacter(PROVEN);
  const kept = withFileLevels(stored, () => 1);
  expect(kept.character).toBe(stored);
  expect(kept.fromFiles.size).toBe(0);
  expect(kept.computed).toMatchObject({ itemLevel: false, gearScore: false, withheld: false });

  // One item kept by the crawler, one without: the slot takes the files' level, the stored numbers agree and stay.
  const partly = armoryCharacter({ itemLevel: 7, gearScore: 8, equipment: [{ ...armoryCharacter().equipment[0]! }, { ...armoryCharacter().equipment[1]!, level: null }] });
  const view = withFileLevels(partly, (id) => files.get(id) ?? null);
  expect(view.character.equipment.map((i) => i.level)).toEqual([66, 69]);
  expect([...view.fromFiles]).toEqual(["MAIN_HAND"]);
  expect([view.character.itemLevel, view.character.gearScore]).toEqual([7, 8]);
  expect(view.trusted).toBe(partly);
  expect(view.computed).toMatchObject({ itemLevel: false, gearScore: false, withheld: false });

  // The files know none of the items (or give 0): nothing is filled and nothing computed.
  const none = withFileLevels(noLevels(), (id) => (id === 16846 ? 0 : null));
  expect(none.character.itemLevel).toBeNull();
  expect(none.fromFiles.size).toBe(0);
});

// A level 60 in a full set the game files mostly do not know (QA r6, a Dungeon Set 1 hunter): every ranked slot worn,
// only 3 with a level. Counting the other 14 as 0 gave a ranked item level of 3.
const SLOTS = ["HEAD", "NECK", "SHOULDER", "BACK", "CHEST", "WRIST", "HANDS", "WAIST", "LEGS", "FEET", "FINGER_1", "FINGER_2", "TRINKET_1", "TRINKET_2", "MAIN_HAND", "OFF_HAND", "RANGED"];
const fullKit = () => armoryCharacter({
  itemLevel: null, gearScore: null, equippedItemLevel: null, averageItemLevel: null,
  equipment: SLOTS.map((slot, i) => ({ slot, itemId: 1000 + i, name: slot, level: null, quality: "RARE", inventoryType: slot })),
});

test("numbers are withheld while fewer than 12 of the 17 slots have a known level, never counting unknown slots as 0", () => {
  const three = withFileLevels(fullKit(), (id) => (id < 1003 ? 60 : null));
  expect(three.fromFiles.size).toBe(3);
  expect([three.character.itemLevel, three.character.gearScore]).toEqual([null, null]);
  expect(three.computed).toEqual({ itemLevel: false, gearScore: false, slots: 3, withheld: true, unchecked: false });
  // Nothing known at all, and nothing from the files: still withheld, and said so.
  expect(withFileLevels(fullKit(), () => null).computed).toEqual({ itemLevel: false, gearScore: false, slots: 0, withheld: true, unchecked: false });
});

test("with 12 or more known slots the numbers average the known slots only", () => {
  // 15 slots at level 60 from the files, 2 unknown: 60, not 60 * 15 / 17 = 52.
  const view = withFileLevels(fullKit(), (id) => (id < 1015 ? 60 : null));
  expect([view.character.itemLevel, view.character.gearScore]).toEqual([60, 60]);
  expect(view.computed).toEqual({ itemLevel: true, gearScore: true, slots: 15, withheld: false, unchecked: false });
});

// Issue #2184: a full kit whose stored read has a level for two items only (a ring of 63, a trinket of 62), so the
// crawler stored floor(125 / 17) = 7 and floor((25 * 63 + 33 * 62) / 512) = 7.
const LEVELS: Record<string, number> = { FINGER_1: 63, TRINKET_1: 62 };
const partial = (over = {}) => ({ ...fullKit(), itemLevel: 7, gearScore: 7, averageItemLevel: 63,
  equipment: fullKit().equipment.map((i) => ({ ...i, level: LEVELS[i.slot] ?? null })), ...over });

test("a stored total under the least the worn gear can give goes, each number on its own", () => {
  const view = withFileLevels(partial(), () => 62);
  expect([view.character.itemLevel, view.character.gearScore]).toEqual([62, 62]);
  expect(view.computed).toEqual({ itemLevel: true, gearScore: true, slots: 17, withheld: false, unchecked: false });
  // Computed or not, nothing may repeat the stored one: no rank, no API value.
  expect(view.trusted).toMatchObject({ itemLevel: null, gearScore: null });
  // Nothing new from the files: 63 + 62 and fifteen items of at least 1 are 140 / 17 = 8, so 7 is wrong, and too few are
  // known for another. The Gear Score's least is 7 too: nothing proves it wrong, so it stays, and is said to be unchecked.
  for (const averageItemLevel of [63, null]) {
    const few = withFileLevels(partial({ averageItemLevel }), () => null);
    expect([few.character.itemLevel, few.character.gearScore]).toEqual([null, 7]);
    expect(few.trusted).toMatchObject({ itemLevel: null, gearScore: 7 });
    expect(few.computed).toEqual({ itemLevel: false, gearScore: false, slots: 2, withheld: true, unchecked: true });
    expect(numberNotes(few.character, few.computed)).toEqual({ made: null,
      withheld: expect.stringContaining("known for 2 of 17 slots: Ranked item level needs at least 12"),
      unchecked: expect.stringMatching(/^Gear Score is from an earlier armory read and could not be checked/), files: null });
  }
});

test("one unknown item is enough doubt to leave a stored number alone, until its level is known", () => {
  const equipment = fullKit().equipment.map((i) => ({ ...i, level: i.slot === "HEAD" ? null : 60 }));
  const stored = { ...fullKit(), itemLevel: 56, gearScore: 54, equipment };
  // Sixteen items of 60 and a head of at least 1 are 961 / 17 = 56: a head of 1 would make 56 right.
  const view = withFileLevels(stored, () => null);
  expect(view.trusted).toBe(stored);
  expect(view.character).toBe(stored);
  expect(view.computed).toEqual({ itemLevel: false, gearScore: false, slots: 16, withheld: false, unchecked: true });
  expect(withFileLevels({ ...stored, itemLevel: 55 }, () => null).character.itemLevel).toBe(60);
  expect(withFileLevels(stored, () => 60).character).toMatchObject({ itemLevel: 60, gearScore: 60 });
});

test("a two-hander fills the off hand in the stored total and in the new one", () => {
  const worn = fullKit().equipment.filter((i) => i.slot !== "OFF_HAND")
    .map((i) => (i.slot === "MAIN_HAND" ? { ...i, level: 60, inventoryType: "TWOHWEAPON" } : i));
  // floor((60 + 60) / 17) = 7
  const view = withFileLevels({ ...fullKit(), itemLevel: 7, gearScore: 5, equipment: worn }, () => 60);
  expect([view.character.itemLevel, view.character.gearScore]).toEqual([60, 60]);
  expect(view.computed.slots).toBe(17);
});

test("a truly low number stays when every worn item has a stored level", () => {
  // Level 1 gear in five slots, and Blizzard's number far above it.
  const low = { ...fullKit(), itemLevel: 1, gearScore: 1, averageItemLevel: 40,
    equipment: fullKit().equipment.slice(0, 5).map((i) => ({ ...i, level: 5 })) };
  expect(trustedNumbers(low)).toBe(low);
  expect(withFileLevels(low, () => 60).character).toBe(low);
  // An unranked shirt without a level changes nothing.
  const shirt = { ...low, equipment: [...low.equipment, { slot: "SHIRT", itemId: 1, name: "Shirt", level: null, quality: "COMMON", inventoryType: "BODY" }] };
  expect(trustedNumbers(shirt)).toBe(shirt);
});

test("a right low number kept from an earlier read stays by the gear worn now, whatever an older Blizzard number says", () => {
  // Six worn items of level 6: floor(36 / 17) = 2 was right. A reread brought no levels; Blizzard's 22 is older.
  const light = { ...fullKit(), itemLevel: 2, gearScore: 2, averageItemLevel: 22, equipment: fullKit().equipment.slice(0, 6) };
  const view = withFileLevels(light, () => 6);
  expect(view.trusted).toBe(light);
  expect([view.character.itemLevel, view.character.gearScore]).toEqual([2, 2]);
  expect(view.computed).toEqual({ itemLevel: false, gearScore: false, slots: 17, withheld: false, unchecked: false });
  // The files know five of the six, or none: nothing proves 2 wrong, so it stays with its rank, said to be unchecked.
  for (const [known, slots] of [[1005, 16], [0, 11]] as const) {
    const part = withFileLevels(light, (id) => (id < known ? 6 : null));
    expect(part.trusted).toBe(light);
    expect([part.character.itemLevel, part.character.gearScore]).toEqual([2, 2]);
    expect(part.computed).toEqual({ itemLevel: false, gearScore: false, slots, withheld: false, unchecked: true });
  }
});

test("a wrong total kept by a read with no levels goes once the files know the gear, and stays unchecked until then", () => {
  // One known head of 63 in a full kit was stored as floor(63 / 17) = 3 and Gear Score 5; then every level went.
  const kept = { ...fullKit(), itemLevel: 3, gearScore: 5 };
  const known = withFileLevels(kept, () => 63);
  expect([known.character.itemLevel, known.character.gearScore]).toEqual([63, 63]);
  expect(known.trusted).toMatchObject({ itemLevel: null, gearScore: null });
  const none = withFileLevels(kept, () => null);
  // Seventeen items of level 1 to 3 would make it right: Blizzard's own number may be from other gear, so it proves nothing.
  expect(none.character).toBe(kept);
  expect(none.trusted).toBe(kept);
  expect(none.computed).toEqual({ itemLevel: false, gearScore: false, slots: 0, withheld: false, unchecked: true });
});

test("with every worn level known, only a stored total that agrees with them is kept and ranked", () => {
  // Ten of seventeen known at 62 was stored as floor(620 / 17) = 36, then kept by a read with no levels.
  const kept = { ...fullKit(), itemLevel: 36, gearScore: 40, averageItemLevel: 62 };
  const view = withFileLevels(kept, () => 62);
  expect([view.character.itemLevel, view.character.gearScore]).toEqual([62, 62]);
  expect(view.computed).toEqual({ itemLevel: true, gearScore: true, slots: 17, withheld: false, unchecked: false });
  expect(view.trusted).toMatchObject({ itemLevel: null, gearScore: null });
  // One off, or only the Gear Score off, is a conflict too; the same numbers are not.
  expect(withFileLevels({ ...kept, itemLevel: 61, gearScore: 62 }, () => 62).trusted.itemLevel).toBeNull();
  expect(withFileLevels({ ...kept, itemLevel: 62, gearScore: 61 }, () => 62).trusted.gearScore).toBeNull();
  const same = { ...kept, itemLevel: 62, gearScore: 62 };
  expect(withFileLevels(same, () => 62).trusted).toBe(same);
});

test("with 12 to 16 slots known a stored number goes only when it is under the least they allow", () => {
  // Twelve items of 62 and five of at least 1 are 749 / 17 = 44.
  const twelve = (n: number) => withFileLevels({ ...fullKit(), itemLevel: n, gearScore: 62 }, (id) => (id < 1012 ? 62 : null));
  for (const n of [44, 45, 62, 70]) {
    expect([twelve(n).character.itemLevel, twelve(n).trusted.itemLevel], String(n)).toEqual([n, n]);
    expect(twelve(n).computed).toMatchObject({ itemLevel: false, slots: 12, unchecked: true });
  }
  expect([twelve(43).character.itemLevel, twelve(43).trusted.itemLevel]).toEqual([62, null]);
  // The Gear Score beside it is its own question.
  expect(twelve(43).trusted.gearScore).toBe(62);
});

test("Blizzard's own item level never keeps or removes a number", () => {
  const worn = fullKit().equipment.map((i, k) => ({ ...i, level: k < 3 ? 60 : null }));
  // Three items of 60 and fourteen of at least 1: 194 / 17 = 11.
  for (const averageItemLevel of [null, 5, 22, 62]) for (const equippedItemLevel of [null, 62]) {
    const at = (itemLevel: number) => trustedNumbers({ ...fullKit(), averageItemLevel, equippedItemLevel, itemLevel, gearScore: 61, equipment: worn }).itemLevel;
    expect([at(10), at(11), at(30), at(62)]).toEqual([null, 11, 30, 62]);
  }
});

// Every mix of known, partly known and unknown levels with right and wrong numbers, over a full kit and a light one.
test("a number is set aside exactly when no level the unknown items could have gives it", () => {
  for (const size of [1, 6, 17]) for (const level of [1, 6, 63]) for (const known of [0, 1, 5, 11, 12, 16, 17]) {
    const equipment = fullKit().equipment.slice(0, size);
    const k = Math.min(known, size), least = Math.floor((k * level + (size - k)) / 17), exact = k === size;
    for (const n of [0, 1, 2, 3, 7, 22, 36, 62, 63, 70]) {
      const stored = { ...fullKit(), itemLevel: n, gearScore: null, equipment };
      const view = withFileLevels(stored, (id) => (id < 1000 + k ? level : null));
      const label = `${size} worn, ${k} known at ${level}, stored ${n}`;
      const wrong = exact ? n !== least : n < least;
      expect(view.trusted.itemLevel, label).toBe(wrong ? null : n);
      expect(view.computed.unchecked, label).toBe(!wrong && !exact);
      if (!wrong) expect(view.character.itemLevel, label).toBe(n);
      // A number shown in its place comes from 12 known slots or more and is never under the least.
      else if (17 - (size - k) >= 12) expect(view.character.itemLevel, label).toBeGreaterThanOrEqual(least);
      else expect(view.character.itemLevel, label).toBeNull();
    }
  }
});

test("a light kit whose worn items have no known level keeps its stored number and gets none computed", () => {
  const light = { ...fullKit(), itemLevel: 5, equipment: fullKit().equipment.slice(0, 5) };
  const view = withFileLevels(light, () => null);
  expect([view.character.itemLevel, view.character.gearScore]).toEqual([5, null]);
  expect(view.computed).toEqual({ itemLevel: false, gearScore: false, slots: 12, withheld: false, unchecked: true });
});

test("a linked character's page shows the armory page's own numbers and levels, and nothing of them with the gear off", () => {
  const kept = { ...fullKit(), itemLevel: 3, gearScore: 5 };
  const view = shownWithFileLevels(kept, ALL_SHOWN, () => 63);
  expect(view.character).toMatchObject({ itemLevel: 63, gearScore: 63 });
  expect(view.character.equipment.every((i) => i.level === 63)).toBe(true);
  expect(view.computed).toEqual(withFileLevels(kept, () => 63).computed);
  const off = shownWithFileLevels(kept, { ...ALL_SHOWN, gear: false }, () => 63);
  expect(off.character).toMatchObject({ itemLevel: null, gearScore: null, equipment: [] });
  expect(off.computed).toBeUndefined();
  expect(off.fromFiles.size).toBe(0);
  // Without file levels (an API) nothing is computed: a number the stored levels prove wrong is left out, another stays.
  expect(shownCharacter(kept, ALL_SHOWN)).toMatchObject({ itemLevel: 3, gearScore: 5 });
  const proven = { ...kept, equipment: kept.equipment.map((i, k) => ({ ...i, level: k < 2 ? 63 : null })) };
  expect(shownCharacter(proven, ALL_SHOWN)).toMatchObject({ itemLevel: null, gearScore: null });
  const light = { ...kept, itemLevel: 2, gearScore: 2, averageItemLevel: 22, equipment: kept.equipment.slice(0, 6) };
  expect(shownWithFileLevels(light, ALL_SHOWN, () => 6)).toMatchObject({ character: { itemLevel: 2, gearScore: 2 }, computed: { itemLevel: false } });
});

test("a level a refresh took from the game files is still shown as theirs, and no API value repeats it", () => {
  const equipment = fullKit().equipment.map((i, k) => (k < 2 ? { ...i, level: 60, levelFromFiles: true as const } : { ...i, level: 60 }));
  const stored = { ...fullKit(), itemLevel: 60, gearScore: 60, equipment };
  const view = withFileLevels(stored, () => 1);
  expect(view.character).toBe(stored);
  expect([...view.fromFiles]).toEqual(["HEAD", "NECK"]);
  expect(view.computed).toMatchObject({ itemLevel: false, gearScore: false, unchecked: false, stored: 2 });
  expect(numberNotes(view.character, view.computed)).toEqual({ made: null, withheld: null, unchecked: null,
    files: "Ranked item level and Gear Score count the game files' item level for 2 worn items, as Blizzard's armory no longer sends it." });
  // The numbers are Everloot's own and stay; the two levels go, with the mark, and the answer says what the numbers count.
  const api = trustedNumbers(stored);
  expect([api.itemLevel, api.gearScore]).toEqual([60, 60]);
  expect(api.equipment.map((i) => i.level)).toEqual(SLOTS.map((_, k) => (k < 2 ? null : 60)));
  expect(JSON.stringify(api)).not.toContain("levelFromFiles");
  expect(gearNumbersNote(stored, ["gearScore"])).toBe("gearScore is worked out by Everloot, not sent by Blizzard. It counts item levels from the game files, which are left out here.");
  expect(gearNumbersNote(stored, ["itemLevel", "gearScore"])).toContain("itemLevel and gearScore are worked out");
  expect(gearNumbersNote({ ...stored, gearScore: null }, ["gearScore"])).toBeNull();
  expect(gearNumbersNote({ ...stored, equipment: equipment.map((i) => ({ ...i, levelFromFiles: undefined })) }, ["gearScore"])).toBeNull();
  // A stored number that could not be checked only may count them; a shirt counts for neither.
  const unsure = { ...stored, equipment: equipment.map((i, k) => (k === 5 ? { ...i, level: null } : i)) };
  expect(numberNotes(unsure, withFileLevels(unsure, () => null).computed).files).toContain("may count");
  const shirt = { ...stored, equipment: [...fullKit().equipment.map((i) => ({ ...i, level: 60 })), { slot: "SHIRT", itemId: 1, name: "Shirt", level: 1, levelFromFiles: true as const, quality: "COMMON", inventoryType: "BODY" }] };
  expect(gearNumbersNote(shirt, ["gearScore"])).toBeNull();
  expect(trustedNumbers(shirt).equipment.at(-1)!.level).toBeNull();
});
