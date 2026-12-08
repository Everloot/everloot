import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, test } from "vitest";
import AD_FREE_PATHS from "@/data/ad-free-paths.json";
import * as refreshRoute from "./[region]/[slug]/refresh/route";

/** Every source file under a folder, its tests left out. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(tsx?|mjs)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

// #1832 AC-4: the Worker drops a character page's credentials and keeps one copy for every visitor, so nothing in that
// tree may read the request's cookies or headers. The guild page file itself reads neither; its session read (the
// claim/edit link in components/guild-profile.tsx) is why a guild request with a session cookie is never shared.
test("nothing under the cached Armory page trees reads cookies() or headers()", () => {
  const character = join(__dirname, "[region]", "[slug]");
  const files = [
    ...sources(character).filter((f) => !f.startsWith(join(character, "refresh"))),
    join(__dirname, "[region]", "guilds", "[slug]", "page.tsx"),
  ];
  expect(files.length).toBeGreaterThan(5);
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    expect(text, relative(__dirname, file)).not.toMatch(/\b(?:cookies|headers)\(\s*\)|from\s+["']next\/headers["']/);
  }
});

// #1832 AC-5: the ad-free list is unchanged; only the edge cache makes an exception for two page shapes.
test("/armory stays an ad-free path", () => {
  expect(AD_FREE_PATHS).toContain("/armory");
});

// #1832 AC-8: the refresh request stays under /armory/<region>/<slug>/refresh, so the /armory/ challenge covers it, and
// it answers POST only.
test("the refresh route lives under /armory/<region>/<slug>/refresh and exports POST only", () => {
  const handlers = Object.keys(refreshRoute).filter((k) => /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/.test(k));
  expect(handlers).toEqual(["POST"]);
  expect(statSync(join(__dirname, "[region]", "[slug]", "refresh", "route.ts")).isFile()).toBe(true);
});
