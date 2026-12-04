import { copyFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} className={className}>{children}</a>,
}));
vi.mock("next/navigation", async importOriginal => ({
  ...(await importOriginal<typeof import("next/navigation")>()), redirect: (path: string) => { throw new Error(`REDIRECT ${path}`); },
}));

const FIXTURES = fileURLToPath(new URL("../../test/wiki", import.meta.url));
afterEach(() => { vi.unstubAllEnvs(); });

test("the old wiki index takes readers to the combined guides hub", async () => {
  const { default: WikiHub } = await import("./page");
  expect(WikiHub).toThrow("REDIRECT /guides");
});

test("the guides hub lists published articles by type and leaves the 2023 archive apart", async () => {
  vi.stubEnv("WIKI_DIR", FIXTURES);
  const { default: Guides, generateMetadata } = await import("../guides/page");
  const props = { searchParams: Promise.resolve({}) };
  const html = renderToStaticMarkup(await Guides(props));
  expect(html).toContain('id="wiki-q"');
  expect(html).toMatch(/>Dungeons<\/h2>[\s\S]*href="\/wiki\/test-dungeon"/);
  expect(html).toMatch(/>Zones<\/h2>[\s\S]*href="\/wiki\/test-zone"/);
  // A page with no entrance bound yet is listed like any other.
  expect(html).toMatch(/>Dungeons<\/h2>[\s\S]*href="\/wiki\/test-new-dungeon"/);
  expect(html).not.toContain("test-draft");
  expect(html).toContain('href="/lore"');
  // How a page is proposed: a line under the index to the guide.
  expect(html).toMatch(/<\/h2>[\s\S]*href="\/docs\/guides\/wiki"[^>]*>Write a page</);
  const meta = await generateMetadata(props);
  expect(meta.robots).toEqual({ index: true, follow: true });
  expect(meta.alternates?.canonical).toBe("/guides");
  expect(String(meta.description).length).toBeGreaterThanOrEqual(120);
  expect(String(meta.description).length).toBeLessThanOrEqual(160);
});

test("with no published articles or builds the hub still offers tools and stays out of search", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wiki-"));
  for (const f of ["test-draft.md", "categories.yaml"]) copyFileSync(join(FIXTURES, f), join(dir, f));
  vi.stubEnv("WIKI_DIR", dir);
  vi.stubEnv("GUIDES_DIR", mkdtempSync(join(tmpdir(), "guides-")));
  const { default: Guides, generateMetadata } = await import("../guides/page");
  const props = { searchParams: Promise.resolve({}) };
  const html = renderToStaticMarkup(await Guides(props));
  expect(html).toContain('href="/tools/professions"');
  expect(html).not.toContain('id="wiki-q"');
  expect(html).toContain('href="/lore"');
  expect((await generateMetadata(props)).robots).toEqual({ index: false, follow: true });
});
