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

/** Reads the request: next/headers, or a cookies()/headers() call. */
const READS_REQUEST = /\b(?:cookies|headers)\(\s*\)|from\s+["']next\/headers["']/;
const SRC = join(__dirname, "..", "..");

/** Resolves an import specifier from `from` to a source file under src/, or null for a package. */
function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? join(SRC, spec.slice(2)) : spec.startsWith(".") ? join(from, "..", spec) : null;
  if (!base) return null;
  for (const candidate of [base, ...[".ts", ".tsx", ".js", ".mjs"].flatMap((ext) => [base + ext, join(base, `index${ext}`)])]) {
    try { if (statSync(candidate).isFile()) return candidate; } catch { /* next */ }
  }
  return null;
}

/** Every source file under src/ a page reaches through its static and dynamic imports. */
function reachable(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    // Comments are dropped first so a comment naming headers() or an import neither counts nor is followed.
    const text = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|^\s*import\s+)["']([^"']+)["']/gm)) {
      const next = resolveImport(file, m[1]!);
      if (next) queue.push(next);
    }
  }
  return seen;
}

const code = (f: string) => readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const named = (files: Set<string>, re: RegExp) => [...files].filter((f) => re.test(code(f))).map((f) => relative(SRC, f).replaceAll("\\", "/")).sort();
/** lib/supabase/server.ts's exports that read the request (its session cookie or headers); authQuery reads neither. */
const SESSION_CALLS = /\b(?:getUser|requireAuth|createSession|revokeSession)\s*\(/;

// #1832 AC-4, followed through imports: the character page is shared by every visitor with its credentials dropped,
// so nothing it reaches may read the request. The one request reader both pages reach is lib/supabase/server.ts; the
// character page uses only its authQuery (a service read), and the guild page also calls getUser in
// components/guild-profile.tsx (the claim/edit link), which is why a guild request carrying a session keeps it and is
// never shared. A new reader or a new session call fails here and needs that decision made again.
test("the cached Armory pages reach no request reader but the session module, and call it only where decided", () => {
  const character = reachable(join(__dirname, "[region]", "[slug]", "page.tsx"));
  const guild = reachable(join(__dirname, "[region]", "guilds", "[slug]", "page.tsx"));
  expect(character.size).toBeGreaterThan(20);
  for (const files of [character, guild]) expect(named(files, READS_REQUEST)).toEqual(["lib/supabase/server.ts"]);
  const callers = (files: Set<string>) => named(files, SESSION_CALLS).filter((f) => f !== "lib/supabase/server.ts");
  // lib/character-links-store.ts also holds the link routes' session helpers; the character page reaches it only for
  // publicCharacter (a public read), through app/armory/addon-profile.ts, and that import is held to that one name.
  expect(callers(character)).toEqual(["lib/character-links-store.ts"]);
  expect(code(join(__dirname, "addon-profile.ts")).match(/import\s*\{([^}]*)\}\s*from\s*["']@\/lib\/character-links-store["']/)?.[1]?.trim()).toBe("publicCharacter");
  expect(callers(guild)).toEqual(expect.arrayContaining(["components/guild-profile.tsx"]));
  expect(callers(guild).filter((f) => f !== "components/guild-profile.tsx" && f !== "lib/character-links-store.ts")).toEqual([]);
});

// #1833 AC-5, #1920 AC-4: the Worker drops credentials on the lore lists, /rankings, /players and /changes, so nothing those pages or the
// layout around them reach may read the request. The one request reader any of them reaches is the session module, for its
// service reads; a new caller of its session functions fails here and needs that decision made again.
// lib/character-links-store.ts holds the link routes' session helpers too, so what is imported from it is held to the
// names that read no session.
test("the cached lists and the layout reach no request reader but the session module, and never ask it who is asking", () => {
  const app = join(__dirname, "..");
  for (const entry of [
    ["lore", "browse", "[type]", "page.tsx"], ["rankings", "page.tsx"], ["rankings", "[slug]", "page.tsx"], ["players", "page.tsx"], ["changes", "page.tsx"], ["page.tsx"], ["chat", "page.tsx"], ["layout.tsx"],
  ]) {
    const files = reachable(join(app, ...entry));
    expect(files.size, entry.join("/")).toBeGreaterThan(5);
    expect(named(files, READS_REQUEST).filter((f) => f !== "lib/supabase/server.ts"), entry.join("/")).toEqual([]);
    const helpers = ["lib/supabase/server.ts", "lib/character-links-store.ts"];
    expect(named(files, SESSION_CALLS).filter((f) => !helpers.includes(f)), entry.join("/")).toEqual([]);
    const taken = [...files].flatMap((f) => [...code(f).matchAll(/import\s*([^;]*?)\s*from\s*["'][^"']*\/character-links-store["']/g)].map((m) => m[1]!));
    const names = taken.flatMap((m) => m.replace(/[{}]/g, "").split(",").map((n) => n.replace("type ", "").trim()));
    expect([...new Set(names)].filter((n) => !["publicCharacter", "fail"].includes(n)), entry.join("/")).toEqual([]);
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
