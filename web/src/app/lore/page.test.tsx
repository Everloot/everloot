import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { buildLoreRelease } from "@/test/lore-release";
import type { LorePage } from "@/lib/lore";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));

let release = "";
beforeAll(async () => { release = await buildLoreRelease(); });
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); vi.restoreAllMocks(); });

async function render(path = release) {
  vi.stubEnv("KB_SNAPSHOT_PATH", path);
  const { default: LoreLanding } = await import("./page");
  return renderToStaticMarkup(await LoreLanding());
}

test("the landing page states the archive's size, date, licence and notice from the manifest", async () => {
  const html = await render();
  expect(html).toContain("30 pages");
  expect(html).not.toContain("31 pages");
  expect(html).not.toContain("32 pages");
  expect(html).toContain("13 November 2023");
  expect(html).toContain("CC BY-SA 4.0");
  expect(html).toContain("Data licensed CC BY-SA 4.0.");
  expect(html).toContain('name="q"');
  expect(html).toContain("predates WoW: Forever");
  expect(html).toContain('href="/database"');
  expect(html).toContain('href="/wiki"');
  expect(html).toContain('href="/docs/guides/wiki"');
  expect(html).toContain('href="/lore/npcs"');
  // Coverage is for the curious: a line under the licence, not a tile beside the player's lists.
  expect(html.indexOf('href="/lore/coverage"')).toBeGreaterThan(html.indexOf("Licence and attribution"));
});

test("the landing page is indexed with its canonical", async () => {
  vi.stubEnv("KB_SNAPSHOT_PATH", release);
  const { metadata } = await import("./page");
  expect(metadata.alternates).toMatchObject({ canonical: "/lore" });
  expect(metadata.openGraph).toMatchObject({ title: "Lore archive · Everloot", url: "/lore" });
  expect(metadata.twitter).toMatchObject({ card: "summary_large_image", title: "Lore archive · Everloot" });
  expect(metadata.robots ?? { index: true }).toMatchObject({ index: true });
});

test("search precedes the five category tiles and story cards", async () => {
  vi.stubEnv("KB_SNAPSHOT_PATH", release);
  const lore = await import("@/lib/lore");
  const lookup = lore.loreByExtId;
  const openers = {
    "445722": { name: "Westfall", body: "An opening sentence from the snapshot. Another sentence." },
    "52960": { name: "Searing Gorge", body: "The Searing Gorge is a contested region in southern Khaz Modan. Another sentence." },
    "519874": { name: "Lordaeron", body: "Lordaeron is a land in the Eastern Kingdoms. Another sentence." },
  };
  vi.spyOn(lore, "loreByExtId").mockImplementation(async (id) => {
    const story = openers[id as keyof typeof openers];
    return story ? { ...await lookup("forever-launch-date") as LorePage, extId: id, ...story } : lookup(id);
  });
  const html = await render();
  expect(html).toContain('aria-labelledby="featured-story"');
  expect(html).toContain('aria-labelledby="browse-categories"');
  expect(html).toContain('href="/lore/445722-westfall"');
  expect(html).toContain("An opening sentence from the snapshot.");
  expect(html.indexOf('name="q"')).toBeLessThan(html.indexOf('id="featured-story"'));
  expect(html).toContain('href="/lore/52960-searing-gorge"');
  expect(html).toContain('href="/lore/519874-lordaeron"');
  expect(html).not.toContain("Another sentence.");
  expect(html.indexOf('name="q"')).toBeLessThan(html.indexOf('id="browse-categories"'));
  expect(html).toMatch(/aria-labelledby="browse-categories"[^]*?<ul class="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-5"/);
  for (const [name, href] of [
    ["Factions", "/lore/254870-faction"], ["Races", "/lore/394728-race"],
    ["Places", "/lore/zones"], ["Characters", "/lore/npcs"], ["Events", "/lore/10897-timeline"],
  ]) {
    expect(html).toContain(`href="${href}"`);
    expect(html).toContain(`>${name}</`);
  }
});

test("only the hero uses loading-screen art and shares a card with search", async () => {
  const assets = await import("@/lib/game-assets");
  vi.spyOn(assets, "loadingArt").mockReturnValue({
    mapId: assets.BANNER_MAP.lore, name: "Archive art", kind: "dungeon", heldBack: false,
    url: "https://assets.example.test/lore.webp", width: 1024, small: null,
  });
  const html = await render();
  const hero = html.slice(html.indexOf("data-card"), html.indexOf('aria-labelledby="browse-categories"'));
  expect(hero).toContain("<h1");
  expect(hero).toContain('name="q"');
  expect(hero).toMatch(/<img[^>]*src="https:\/\/assets.example.test\/lore.webp"/);
  expect(html.slice(html.indexOf('aria-labelledby="browse-categories"'))).not.toContain("https://assets.example.test/lore.webp");
});

test("an unavailable release renders the unavailable copy, not a zero", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const html = await render(join(tmpdir(), "missing.sqlite"));
  expect(html).toContain("Lore archive unavailable");
  expect(html).not.toContain("0 pages");
  expect(html).not.toContain("Start here");
  expect(html).not.toContain('id="zones"');
});

test("the landing offers a start-here path with short descriptions and a link to the zone index", async () => {
  const html = await render(await buildLoreRelease({ landing: true }));
  expect(html).toContain("Start here");
  expect(html).toContain('href="/lore/481380-alliance"');
  expect(html).toContain("One of Azeroth&#x27;s two major factions.");
  expect(html).not.toContain("A quote set as a list.");
  expect(html).toContain('href="/lore/19317-orc"');
  // Start-here ids the release lacks are skipped, never linked.
  expect(html).not.toContain('href="/lore/360548');
  expect(html).toContain('id="zones"');
  expect(html).toContain('href="/lore/zones"');
  const zones = html.slice(html.indexOf('id="zones"'), html.indexOf("</p>", html.indexOf('id="zones"')));
  expect(zones).toContain(">3</span> zones");
  expect(zones).toContain('href="/lore/zones"');
  expect(zones).toContain('All <span class="font-mono">28</span> zones and locations');
  expect(html).not.toMatch(/href="\/lore\/(?:20[0-4]|100)-/);
});

test("without the landing rows the new sections are left out, not shown empty", async () => {
  const html = await render();
  expect(html).not.toContain("Start here");
  expect(html).not.toContain('id="zones"');
});

test("a release without type data keeps Start here and leaves out the zone count", async () => {
  const html = await render(await buildLoreRelease({ typed: false, landing: true }));
  expect(html).toContain("Start here");
  expect(html).toContain('href="/lore/481380-alliance"');
  expect(html).not.toContain('id="zones"');
  expect(html).not.toContain('href="/lore/npcs"');
});
