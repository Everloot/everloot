import { expect, test } from "vitest";
import type { BodyBlock } from "./lore";
import { foldBody } from "./lore-parts";

const p = (words: number, start = "Word"): BodyBlock => ({ type: "p", text: `${start} ${"word ".repeat(words - start.split(" ").length)}`.trim() });
const ul = (...items: string[]): BodyBlock => ({ type: "ul", items });

test("a short article is shown whole", () => {
  const blocks = [p(500), ul("a", "b"), p(300)];
  expect(foldBody(blocks)).toEqual({ intro: blocks, parts: [] });
});

test("a long article loses, repeats and reorders nothing, and every part has its own id and words", () => {
  const blocks = Array.from({ length: 120 }, (_, i) => (i % 5 === 4 ? ul(`item ${i}`, "x ".repeat(40)) : p(100, `Paragraph ${i}`)));
  const { intro, parts } = foldBody(blocks);
  expect([...intro, ...parts.flatMap((part) => part.blocks)]).toEqual(blocks);
  expect(parts.length).toBeGreaterThan(1);
  expect(parts.length).toBeLessThanOrEqual(12);
  expect(new Set(parts.map((part) => part.id)).size).toBe(parts.length);
  expect(new Set(parts.map((part) => part.label)).size).toBe(parts.length);
  expect(parts.every((part) => part.blocks[0]!.type === "p" && part.label.length <= 49)).toBe(true);
});

test("an opening quote set as a list is followed by real text before anything closes", () => {
  const { intro } = foldBody([ul("A quote."), p(200, "The Alliance"), ...Array.from({ length: 10 }, () => p(150))]);
  expect(intro).toHaveLength(2);
});

test("a list stays with the paragraph before it, and a short tail joins the last part", () => {
  const { parts } = foldBody([p(200), p(520, "One"), ul("belongs to one"), p(520, "Two"), p(20, "Tail")]);
  expect(parts.map((part) => part.label.split(" ")[0])).toEqual(["One", "Two"]);
  expect(parts[0]!.blocks).toHaveLength(2);
  expect(parts[1]!.blocks).toHaveLength(2);
});

test("a long text that is one paragraph has nothing to close", () => {
  expect(foldBody([p(2000)]).parts).toEqual([]);
});

test("a page of lists from top to bottom still closes into parts, with every block kept in order", () => {
  const blocks = Array.from({ length: 40 }, (_, i) => ul("Classes", `Entry ${i}`, "x ".repeat(200)));
  const { intro, parts } = foldBody(blocks);
  expect([...intro, ...parts.flatMap((part) => part.blocks)]).toEqual(blocks);
  expect(intro).toHaveLength(1);
  expect(parts.length).toBeGreaterThan(1);
  expect(parts.length).toBeLessThanOrEqual(12);
  // A list's label goes on past a short first item.
  expect(parts[0]!.label).toMatch(/^Classes · Entry 1\b/);
});

test("parts that open with the same words carry their number", () => {
  const { parts } = foldBody([p(200), p(520, "The Maw"), p(520, "The Maw"), p(520, "Another opening")].map((b, i) => (b.type === "p" && i === 3 ? { ...b, text: `Other ${b.text}` } : b)));
  expect(parts).toHaveLength(3);
  expect(parts[0]!.label).toMatch(/^The Maw .*… \(part 1\)$/);
  expect(parts[1]!.label).toMatch(/^The Maw .*… \(part 2\)$/);
  expect(parts[2]!.label).not.toContain("(part");
});
