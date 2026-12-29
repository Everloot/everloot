import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("@/lib/game-assets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/game-assets")>()),
  loadSiteAssets: async () => null,
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`NEXT_REDIRECT ${to}`); } }));

import ProfessionsPage from "./page";

const render = async (search: Record<string, string> = {}) =>
  renderToStaticMarkup(await ProfessionsPage({ searchParams: Promise.resolve(search) }));

test("the hub lists every profession from the game files with its recipe count, even without icons", async () => {
  const html = await render();
  expect(html).toContain('href="/tools/professions/alchemy"');
  expect(html).toContain('href="/tools/professions/first-aid"');
  expect(html).toContain("Leveling route and shopping list");
  expect(html).toContain("Gathering zones and trainers");
  expect(html).toContain("Reference recipes from game files, build 1.60.1.71619");
});

test("the hub asks for no email address", async () => {
  const html = await render();
  expect(html).not.toMatch(/type="email"/);
  expect(html).not.toContain("Want a heads-up");
});

test("the old form's links go to the profession's page with the same range and class context", async () => {
  await expect(render({ profession: "Alchemy", from: "1", to: "11" })).rejects.toThrow("NEXT_REDIRECT /tools/professions/alchemy?from=1&to=11");
  await expect(render({ profession: "first aid", class: "mage" })).rejects.toThrow("NEXT_REDIRECT /tools/professions/first-aid?class=mage");
  // A name the files do not list stays on the hub.
  expect(await render({ profession: "Riding" })).toContain("Professions");
});

test("the quick planner carries the selected skill and next-rank goal into the guide", async () => {
  expect(await render()).toContain("Find my next step");
  await expect(render({ profession: "Cooking", from: "225", to: "next", class: "mage" }))
    .rejects.toThrow("NEXT_REDIRECT /tools/professions/cooking?from=225&to=next&class=mage");
});

test("a market selection carries into profession cards and the skill-range form", async () => {
  const html = await render({ realm: "camwow-us1-realm-4-pvp", house: "horde", class: "mage" });
  const href = /href="([^"]+\/alchemy\?[^"]+)"/.exec(html)?.[1]?.replaceAll("&amp;", "&");
  expect(href).toBeDefined();
  expect(Object.fromEntries(new URL(href!, "https://everloot.app").searchParams)).toMatchObject({
    realm: "camwow-us1-realm-4-pvp", house: "horde", class: "mage",
  });
  expect(html).toMatch(/name="realm"[^>]*value="camwow-us1-realm-4-pvp"/);
  expect(html).toMatch(/name="house"[^>]*value="horde"/);
  expect(html).toContain('href="/tools/professions/delivery-cost?realm=camwow-us1-realm-4-pvp&amp;house=horde"');
  expect(html).toMatch(/<h2[^>]*>Delivery cost<\/h2>/);
});

test("the skill-range submission preserves validated market scope and drops unrelated filters", async () => {
  await expect(render({ profession: "Cooking", from: "225", to: "next", realm: "forever", house: "alliance", sort: "profit" }))
    .rejects.toThrow("NEXT_REDIRECT /tools/professions/cooking?from=225&to=next&realm=forever&house=alliance");
});

test("a house filter without a realm does not masquerade as a price scope", async () => {
  const html = await render({ house: "horde" });
  expect(html).not.toContain("house=horde");
  expect(html).not.toContain('name="house"');
  await expect(render({ profession: "Cooking", house: "horde" })).rejects.toThrow("NEXT_REDIRECT /tools/professions/cooking");
});
