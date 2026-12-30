import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => { window: { document: Document } } };

// The page with a banner: the art credit must not sit between the title and the lede, where a screen reader reads it
// as the page's first line.
vi.mock("@/lib/game-assets", async (orig) => {
  const real = await orig<typeof import("@/lib/game-assets")>();
  const art = { mapId: 1, name: "Raid", kind: "raid" as const, heldBack: false, url: "https://a.test/l.webp", width: 1920, small: null };
  return { ...real, loadSiteAssets: async () => ({}) as never, raidArt: () => null, loadingArt: () => art };
});
vi.mock("./RaidBuilder", () => ({ default: () => <div data-raid-builder /> }));
vi.mock("@/components/AdSlot", () => ({ default: () => null }));

test("the art credit comes at the end of the page, after the lede and the questions", async () => {
  const { default: RaidView } = await import("./RaidView");
  const html = renderToStaticMarkup(await RaidView());
  const credit = html.indexOf("Art © Blizzard Entertainment");
  expect(credit).toBeGreaterThan(-1);
  expect(credit).toBeGreaterThan(html.indexOf("Fill a 10, 20 or 40 player"));
  expect(credit).toBeGreaterThan(html.indexOf("Can the addon fill in my raid?"));
});

test("shows Blizzard's dated Camp Chair stacking fix with its link", async () => {
  const { default: RaidView } = await import("./RaidView");
  const html = renderToStaticMarkup(await RaidView());
  const start = html.indexOf("<p data-raid-hotfix");
  const note = html.slice(start, html.indexOf("</p>", start));
  expect(note).toContain('<time dateTime="2026-12-17">Dec 17, 2026</time>');
  expect(note).toContain("Leader of the Pack and Moonkin Aura no longer stack with the Camp Chair buff.");
  expect(note).toContain('href="https://us.forums.blizzard.com/en/wow/t/wow-forever-hotfixes-december-17-2026/2403040/28"');
});

test("the banner is not inside the page's column, so its full-width art lines up with the window", async () => {
  // The banner's art is centred on its parent and as wide as the window: that only fills the window when the parent is
  // <main>, not the left-aligned column, which left a black strip on the right of a wide screen.
  const { default: RaidView } = await import("./RaidView");
  const html = renderToStaticMarkup(await RaidView());
  const banner = html.indexOf("data-banner=");
  expect(banner).toBeGreaterThan(-1);
  expect(html.indexOf("data-container=")).toBeGreaterThan(banner);
});

test("the planner's banner is the short one, so the planner starts above the fold", async () => {
  const { default: RaidView } = await import("./RaidView");
  const html = renderToStaticMarkup(await RaidView());
  const banner = /<div data-banner[=\s][^>]*>/.exec(html)![0];
  expect(banner).toContain("data-banner-short");
  expect(banner).not.toContain("min-h-64");
});

test("the planner links the raid list, where the raids' entrances and bosses are", async () => {
  const { default: RaidView } = await import("./RaidView");
  const html = renderToStaticMarkup(await RaidView());
  expect(html).toContain('href="/database/instances?type=raid"');
});

test("the talent answer uses the coverage's own count of buffs and debuffs", async () => {
  const { default: RaidView } = await import("./RaidView");
  const { coverage } = await import("@/lib/raid");
  const { CURRENT_BUILD, TABLES } = await import("@/data/game-data/raid");
  const cov = coverage(Array(40).fill(null), TABLES[CURRENT_BUILD]);
  const text = new JSDOM(renderToStaticMarkup(await RaidView())).window.document.body.textContent!.replace(/\s+/g, " ");
  const [, talent, all, rest] = /(\d+) of the (\d+) buffs and debuffs in the full coverage come only through a talent.*?The other (\d+) come with the class\./.exec(text)!.map(Number);
  expect(all).toBe(cov.buffs.length + cov.debuffs.length);
  expect(talent + rest).toBe(all);
  expect(text).toContain("Two spells for the same effect, such as Mark of the Wild and Gift of the Wild, count once. Unconfirmed until seen in play.");
});
