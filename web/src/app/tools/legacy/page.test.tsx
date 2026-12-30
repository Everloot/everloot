import { createRequire } from "node:module";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import LegacyPerks from "./LegacyPerks";
import { LEGACY_PERKS } from "@/data/game-data/legacy-perks";
import { TOOL_GROUPS } from "@/data/tools";
import { LegacyPerkCatalog } from "@kb/legacy-perks/catalog";
import { lostOnPhone } from "@/test/phone-facts";

const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => { window: { document: Document } } };
const tablesOf = (page: string) => [...new JSDOM(page).window.document.querySelectorAll("table")];

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/tools/legacy" }));

const page = async () => {
  const { default: LegacyPerksPage } = await import("./page");
  return renderToStaticMarkup(await LegacyPerksPage());
};

const reference = (html: string) => html.slice(html.indexOf('<details id="legacy-reference"'), html.indexOf("</details>"));

test("keeps every tree, node and entry in the closed game-file reference", async () => {
  const html = await page();
  const files = reference(html);
  expect(files).toContain(">Game-file reference<");
  expect(files.match(/<details[^>]*>/)?.[0]).not.toContain(" open");
  expect(html.slice(0, html.indexOf(files))).not.toContain("<table");
  for (const tree of LEGACY_PERKS.trees) {
    expect(files).toContain(`id="tree-${tree.id}"`);
    for (const node of tree.nodes) {
      expect(files).toContain(`>${node.id}<`);
      for (const e of node.entries) expect(files).toContain(String(e.id));
      if (node.entries[0]?.name) expect(files).toContain(node.entries[0].name);
    }
  }
  expect(files).toContain(">Dedicated Study<");
  expect(files).toContain("(5 tiers)");
});

test("carries the game-files label, the build stamp and Blizzard's credit", async () => {
  const html = await page();
  expect(LEGACY_PERKS.label).toBe("found in game files, unconfirmed");
  expect(html).toContain("Found in game files, unconfirmed.");
  expect(html).toContain(`Read from build ${LEGACY_PERKS.build.version}`);
  expect(html).toContain(`on ${LEGACY_PERKS.build.extractedAt.slice(0, 10)}`);
  expect(html).toContain(`href="/changes?show=builds&amp;q=${LEGACY_PERKS.build.version}"`);
  expect(html).toContain("Blizzard Entertainment");
});

test("shows Blizzard's dated Conqueror of the Deeps fix with its link", async () => {
  const html = await page();
  const note = html.slice(html.indexOf("<p data-legacy-hotfix"), html.indexOf("</p>", html.indexOf("<p data-legacy-hotfix")));
  expect(note).toContain('<time dateTime="2026-12-17">Dec 17, 2026</time>');
  expect(note).toContain("Conqueror of the Deeps");
  expect(note).toContain("the Legacy Point comes only with your next full clear");
  expect(note).toContain('href="https://us.forums.blizzard.com/en/wow/t/wow-forever-hotfixes-december-17-2026/2403040/28"');
});

test("shows the cost, cap and gates as advisory alongside an interactive planner", async () => {
  const html = await page();
  expect(html).toContain("Cost per rank: 1 (unconfirmed).");
  expect(html).toContain("Most points a character holds: 16 (unconfirmed).");
  expect(html).toContain("5 points spent (where they count is unconfirmed)");
  expect(html).toContain("Spend gates are partial");
  expect(html).toContain("Estimated shared cap");
  expect(html.match(/data-legacy-grid/g)).toHaveLength(3);
  expect(html).toContain("<polyline");
  expect(html).toContain("Add rank to Master Chef");
  expect(html).toContain("May need 5 points in this tree first (unconfirmed). You have 0.");
  expect(html).not.toContain('aria-label="Unknown"');
  expect(html).toContain('href="/database/achievements/684"');
});

test("marks only the ungated first-column perks with no prerequisites as starting perks", async () => {
  const html = await page();
  const starters = [...html.matchAll(/<button[^>]*aria-label="([^"]+)"[^>]*>(.*?)<\/button>/gs)]
    .filter(([, , contents]) => contents.includes("Start here")).map(([, label]) => label);
  expect(starters).toEqual([
    "Working Overtime", "Bountiful Harvest",
    "Well Rested", "Thrill of Adventure",
    "Gourmand", "The Quick and the Dead", "Reinforce",
  ]);
});

test("each tree is named by its top perk, and the file names sit in a small note from the game files", async () => {
  const html = await page();
  expect(html).toMatch(/<h3[^>]*id="tree-1187"[^>]*>(?:<[^>]*>)*Master Chef tree</);
  expect(html).toMatch(/<h3[^>]*id="tree-1188"[^>]*>(?:<[^>]*>)*High Alert tree</);
  expect(html).toMatch(/<h3[^>]*id="tree-1189"[^>]*>(?:<[^>]*>)*For Great Honor tree</);
  expect(html).not.toContain("Legacy tree 1187");
  expect(html).toContain("named here by its top perk");
  // File and column names only in the note under each table.
  const heading = html.slice(html.indexOf('id="tree-1187"'), html.indexOf("<table", html.indexOf('id="tree-1187"')));
  expect(heading).not.toContain("TraitTreeXTraitCost");
  expect(html).toMatch(/From the game files: tree 1187; cost per rank from TraitTreeXTraitCost, TraitCost.Amount; most points from TraitCurrency.SourcedMax\./);
});

test("an unknown cost, cap or gate scope shows no number", () => {
  const tree = LEGACY_PERKS.trees[0]!;
  const catalog = LegacyPerkCatalog.parse({
    ...LEGACY_PERKS,
    currencies: LEGACY_PERKS.currencies.map((c) => ({ ...c, cap: { value: null, confidence: "unknown", from: "TraitCurrency.SourcedMax absent" } })),
    trees: [{
      ...tree,
      cost: { value: null, confidence: "unknown", from: "no TraitTreeXTraitCost row", traitCostId: null, currencyId: null },
      gates: tree.gates.map((g) => ({ ...g, countedGroupId: null, counted: [], confidence: "unknown" })),
    }],
  });
  const html = renderToStaticMarkup(<LegacyPerks catalog={catalog} />);
  expect(html).toContain("Cost per rank: not known.");
  expect(html).toContain("Most points a character holds: not known.");
  expect(html).not.toMatch(/Cost per rank: \d/);
  expect(html).not.toMatch(/holds: \d/);
  expect(html).toContain("(where they count is not known)");
  expect(html).toContain("Estimated shared cap unknown");
  expect(html).toContain("May need 5 points first (unconfirmed). Points counted are unknown.");
  expect(html).not.toContain('role="meter"');
});

test("on a phone each perk of the reference keeps its ids, ranks, requirement and gate under its name", async () => {
  const tables = tablesOf(reference(await page()));
  expect(tables).toHaveLength(LEGACY_PERKS.trees.length);
  for (const table of tables) {
    expect(table.querySelectorAll("[data-phone-facts]")).toHaveLength(table.querySelectorAll("tbody tr").length);
    expect(lostOnPhone(table)).toEqual([]);
  }
});

test("is in the Tools menu", () => {
  expect(TOOL_GROUPS.flatMap((g) => g.links.map((l) => l.href))).toContain("/tools/legacy");
});
