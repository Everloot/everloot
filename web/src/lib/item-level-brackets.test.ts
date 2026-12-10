import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { LEVEL_BRACKETS } from "../app/database/list-parts";
import { databaseKeyQuery, itemListMove } from "./database-cache-key";
import { ITEM_LEVEL_BRACKETS, REQ_LEVEL_BRACKETS, itemRangeFate } from "./item-level-brackets";
import { ITEM_LEVEL_BRACKETS as ITEMS_ITEM_LEVEL_BRACKETS } from "./items";

const key = (path: string, q: string) => databaseKeyQuery(path, new URLSearchParams(q));
const LIST = "/database/items/armor/cloth";

test("the req brackets are the Req. level menu's, and items.ts gives the same item level brackets", () => {
  expect(REQ_LEVEL_BRACKETS).toEqual(LEVEL_BRACKETS);
  expect(ITEMS_ITEM_LEVEL_BRACKETS).toBe(ITEM_LEVEL_BRACKETS);
});

test("a bracket is kept; any other range goes to the bracket holding its lower end, or nowhere", () => {
  for (const b of ITEM_LEVEL_BRACKETS) expect(itemRangeFate("ilvl", b)).toBe("keep");
  for (const b of REQ_LEVEL_BRACKETS) expect(itemRangeFate("req", b)).toBe("keep");
  expect(itemRangeFate("ilvl", { min: 13, max: 27 })).toEqual({ min: 11, max: 20 });
  expect(itemRangeFate("ilvl", { min: 500, max: 600 })).toEqual({ min: 81, max: 999 });
  expect(itemRangeFate("req", { min: 7, max: 7 })).toEqual({ min: 1, max: 10 });
  expect(itemRangeFate("req", { min: 61, max: 70 })).toBe("none");
  // The class context's own "level N or lower" link is a menu link too, for that context only.
  expect(itemRangeFate("req", { min: 1, max: 37 }, 37)).toBe("keep");
  expect(itemRangeFate("req", { min: 1, max: 37 }, 40)).toEqual({ min: 1, max: 10 });
  expect(itemRangeFate("ilvl", { min: 1, max: 37 }, 37)).toEqual({ min: 1, max: 10 });
});

test("an off-bracket range never mints a key: the key refuses it and the move names the bracket URL", () => {
  expect(key(LIST, "ilvl=13-27")).toBe("invalid");
  expect(key(LIST, "ilvl=11-20")).toEqual([["ilvl", "11-20"]]);
  expect(itemListMove(LIST, new URLSearchParams("ilvl=13-27&slot=head&utm_source=x"))).toBe(`${LIST}?slot=head&ilvl=11-20`);
  expect(itemListMove(LIST, new URLSearchParams("ilvl=13-27&req=99"))).toBe("none");
  expect(itemListMove(LIST, new URLSearchParams("ilvl=11-20"))).toBeNull();
  expect(itemListMove("/database/npcs", new URLSearchParams("level=13-27"))).toBeNull();
  // A bounded number of keys: every range from 1 to 999 lands on one of the brackets.
  const keys = new Set<string>();
  for (let min = 1; min <= 120; min++) {
    for (const max of [min, min + 3, 999]) {
      const q = `ilvl=${min}-${max}`;
      const move = itemListMove(LIST, new URLSearchParams(q));
      const final = move === null ? q : new URL(move as string, "https://x").searchParams.toString();
      keys.add(JSON.stringify(key(LIST, final)));
    }
  }
  expect(keys.size).toBe(ITEM_LEVEL_BRACKETS.length);
});

test("an unknown value keys the same as no value, and comma lists are deduplicated and put in one order", () => {
  expect(key(LIST, "quality=shiny")).toEqual(key(LIST, ""));
  expect(key(LIST, "ilvl=abc")).toEqual(key(LIST, ""));
  expect(key(LIST, "slot=nowhere&quality=epic")).toEqual(key(LIST, "quality=epic"));
  expect(key(LIST, "quality=epic,rare,epic")).toEqual(key(LIST, "quality=rare,epic"));
  expect(key(LIST, "quality=epic,,rare")).toEqual(key(LIST, "quality=rare,epic"));
});

/** Every file under a folder, recursively. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

test("the item list pages read no cookie and no request header, so a shared copy is the same for everyone", () => {
  const root = join(__dirname, "../app/database/items");
  const sources = filesUnder(root).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  expect(sources.length).toBeGreaterThan(0);
  for (const file of [...sources, join(__dirname, "../app/database/list-parts.tsx"), join(__dirname, "items.ts")]) {
    const text = readFileSync(file, "utf8");
    expect(text, file).not.toMatch(/\bcookies\s*\(/);
    expect(text, file).not.toMatch(/\bheaders\s*\(\s*\)/);
    expect(text, file).not.toMatch(/from\s+["']next\/headers["']/);
  }
});
