import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { classContextParams } from "./class-context";
import { SHARE_KEYS } from "./crafting-profit";
import { PROFESSION_PARAMS, PROFESSION_PATH, PROFESSION_REFERENCE_PARAMS, professionSearch } from "./profession-params";
import { RECIPE_LIST_PARAMS } from "./recipe-list";

test("professionSearch keeps the names the pages read, with every value, and drops the rest", () => {
  const kept = professionSearch({ view: "reference", q: "boots", realm: ["a", "b"], zz: "1", utm_source: "x", skill: undefined, class: "mage" });
  expect(kept).toEqual({ view: "reference", q: "boots", realm: ["a", "b"], skill: undefined, class: "mage" });
  expect(professionSearch(undefined)).toEqual({});
  expect(Object.keys(professionSearch({ junk: "1", _rsc: "x" }))).toEqual([]);
});

test("the table covers what the pages' own links and shares write", () => {
  for (const name of SHARE_KEYS) expect(PROFESSION_PARAMS.has(name), name).toBe(true);
  for (const name of RECIPE_LIST_PARAMS) expect(PROFESSION_PARAMS.has(name), name).toBe(true);
  for (const name of PROFESSION_REFERENCE_PARAMS) expect(PROFESSION_PARAMS.has(name), name).toBe(true);
  const context = classContextParams({ classSlug: "mage", level: 60, role: "damage" } as never).map(([name]) => name);
  expect(context.length).toBeGreaterThan(0);
  for (const name of context) expect(PROFESSION_PARAMS.has(name), name).toBe(true);
  expect(PROFESSION_PATH.test("/tools/professions")).toBe(true);
  expect(PROFESSION_PATH.test("/tools/professions/leatherworking")).toBe(true);
  expect(PROFESSION_PATH.test("/tools/professionsx")).toBe(false);
});

/** Every file under the professions tool, with the pages' own sources only (not tests). */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

test("a parameter a profession page source reads by name is in the table", () => {
  // `one(search, "name")`, `search.name`, `searchParams.name`, `requested.name` and `.get("name")` on a URLSearchParams.
  const read = new Set<string>();
  const method = new Set(["delete", "set", "has", "get", "getAll", "append", "entries", "keys", "values", "toString", "size", "forEach", "sort"]);
  for (const file of sources("src/app/tools/professions")) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/\b(?:search|searchParams|requested)\.([a-z][a-z_]*)\b/g)) if (!method.has(m[1])) read.add(m[1]);
    for (const m of text.matchAll(/\bone\((?:search|searchParams|requested)(?:, ?|\.)?"?([a-z_]+)"?\)/g)) read.add(m[1]);
    for (const m of text.matchAll(/\b(?:searchParams|search|url\.searchParams)\.(?:get|has)\("([a-z_]+)"\)/g)) read.add(m[1]);
  }
  expect(read.size).toBeGreaterThan(10);
  for (const name of read) expect(PROFESSION_PARAMS.has(name), `${name} is read by a profession page but missing from PROFESSION_PARAMS`).toBe(true);
});
