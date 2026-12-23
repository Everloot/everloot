import { expect, test } from "vitest";
import { copyTitle, isLatinName, namedFirst, pageName, unnamed, unnamedWords } from "./unnamed";

test("something without a name reads as words, with its id as a detail", () => {
  expect(unnamed("npc", 5295)).toBe("Unnamed creature (ID 5295)");
  expect(unnamed("encounter", 7)).toBe("Unnamed boss (ID 7)");
  expect(unnamedWords("itemSet")).toBe("Unnamed item set");
});

test("rows with a name come first, each half in the order it came, and the list it was given is untouched", () => {
  const rows = [{ id: 1 }, { id: 2, name: "B" }, { id: 3 }, { id: 4, name: "A" }];
  expect(namedFirst(rows, (r) => Boolean(r.name)).map((r) => r.id)).toEqual([2, 4, 1, 3]);
  expect(rows.map((r) => r.id)).toEqual([1, 2, 3, 4]);
});

test("copied text says an id once, whether or not the thing has a name", () => {
  expect(copyTitle("Rabbit", "npc", 721)).toBe("Rabbit (npc 721)");
  expect(copyTitle(unnamed("item", 117), "item", 117)).toBe("Unnamed item (ID 117)");
});

test.each(["Kel'Thuzad", "Zul\u02bcGurub", "Jötunheim Élite", "Potion x5 [Rank 2]", "+15 / 3%"])("%s is a name the English pages can show", (name) => {
  expect(isLatinName(name)).toBe(true);
});
test.each(["\u041c\u0435\u0447", "\u5251", "Sword \u041c\u0435\u0447"])("%s, from a client in another language, is not", (name) => {
  expect(isLatinName(name)).toBe(false);
});

test("a stored or API label that is only the id reads as no name; any other name stays", () => {
  expect(pageName("item", 117, "Item 117")).toBe("Unnamed item (ID 117)");
  expect(pageName("spell", 7, "Spell 7")).toBe("Unnamed spell (ID 7)");
  expect(pageName("item", 117, "Item 118")).toBe("Item 118");
  expect(pageName("item", 117, "Tough Jerky")).toBe("Tough Jerky");
});
