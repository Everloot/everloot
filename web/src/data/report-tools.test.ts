import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import tools from "./report-tools.json";

/**
 * report-tools.json is written by scripts/report-tools.py from docs/ADDON_FEATURES.md. This keeps it current: the
 * addon group names every tool of the inventory's Tools table, in its order, so a new tool reaches the report form
 * the release it is listed, and the file still has the shape the form reads.
 */
const inventory = readFileSync(new URL("../../../docs/ADDON_FEATURES.md", import.meta.url), "utf8");

function inventoryTools(): string[] {
  const section = inventory.split(/^## Tools\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  const names: string[] = [];
  for (const line of section.split("\n")) {
    if (!line.startsWith("|")) continue;
    const first = line.trim().replace(/^\||\|$/g, "").split("|")[0]!.trim();
    if (!first || first === "Tool" || /^[-: ]+$/.test(first)) continue;
    const name = first.replace(/[`*]/g, "").trim();
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

const slug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");

test("the addon group lists every tool of the feature inventory, in its order", () => {
  const addon = tools.groups.find((g) => g.area === "addon")!;
  const expected = inventoryTools();
  expect(expected.length).toBeGreaterThan(20);
  expect(addon.tools.map((t) => t.label)).toEqual(expected);
  for (const tool of addon.tools) expect(tool.slug).toBe(slug(tool.label));
});

test("the four areas are there, every slug is unique within its group, and Something else closes the list", () => {
  expect(tools.groups.map((g) => g.area)).toEqual(["addon", "site", "desktop", "data"]);
  for (const group of tools.groups) {
    expect(group.tools.length).toBeGreaterThan(0);
    expect(new Set(group.tools.map((t) => t.slug)).size).toBe(group.tools.length);
  }
  expect(tools.other).toEqual({ slug: "something-else", label: "Something else" });
});
