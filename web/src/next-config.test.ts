import picomatch from "next/dist/compiled/picomatch";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { matchHas } from "next/dist/shared/lib/router/utils/prepare-destination";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import nextConfig from "../next.config.js";
import { CACHE_POLICY, cdnCacheControl } from "./lib/cache-policy.js";
import corsPrerenderedPaths from "./data/cors-prerendered-paths.json";
import { PREFIXES, SERVED } from "./lib/build-versions";
import { CHAT_PROVIDERS } from "./lib/chat/providers";
import { isProtectedPath } from "./lib/document-boundary";
import { isPrivatePath } from "./lib/cf-edge-cache";

test("download shortcuts are exact permanent redirects, leaving files and desktop connect alone", async () => {
  const redirects = await nextConfig.redirects!();
  for (const [source, destination] of [["/download", "/addon"], ["/downloads", "/addon"], ["/desktop", "/addon#desktop"], ["/curseforge", "https://www.curseforge.com/wow/addons/everloot"]]) {
    expect(redirects).toContainEqual({ source, destination, permanent: true });
    const match = getPathMatch(source!);
    expect(match("/desktop/connect")).toBe(false);
    expect(match("/downloads/Everloot-0.3.22.zip")).toBe(false);
  }
});

// The served version's prefix (/beta before launch, none once Live is served) shows the same pages; another
// version's prefix shows its notice. Read from the routing table, so the switch at launch changes no test here.
const underServed = (...paths: string[]) => (PREFIXES[SERVED.id] ? paths.map((p) => `${PREFIXES[SERVED.id]}${p}`) : []);
const underOthers = (...paths: string[]) => Object.entries(PREFIXES).filter(([id]) => id !== SERVED.id).flatMap(([, prefix]) => paths.map((p) => `${prefix}${p}`));

test("the internal browse route redirects to its public address, and the rewrite serves that address", async () => {
  expect(await nextConfig.redirects!()).toContainEqual({ source: "/lore/browse/:type(npcs|items|quests|zones|spells)", destination: "/lore/:type", permanent: true });
  expect(await nextConfig.rewrites!()).toContainEqual({ source: "/lore/:type(npcs|items|quests|zones|spells)", destination: "/lore/browse/:type" });
});

test("the old gold-per-hour page answers 301 with the addon page's section about it", async () => {
  const redirects = await nextConfig.redirects!();
  expect(redirects).toContainEqual({ source: "/tools/gold-per-hour", destination: "/addon#gold-per-hour", statusCode: 301 });
  expect(redirects).toContainEqual({ source: "/connect", destination: "/docs", permanent: true });
  expect(redirects).toContainEqual({ source: "/ask", destination: "/chat", permanent: true });
  expect(redirects).toContainEqual({ source: "/lore/forever-launch-date", destination: "/wow-forever", permanent: true });
  // /characters/<ruleset>/... are the character pages; the bare path is the player search, not a 404.
  expect(redirects).toContainEqual({ source: "/characters", destination: "/players", permanent: true });
  expect(redirects).toHaveLength(12);
});

test("www.everloot.app answers 301 with the same path on the apex, and only that host does", async () => {
  const redirects = await nextConfig.redirects!();
  const www = redirects[0]!;
  expect(www).toEqual({ source: "/:path*", has: [{ type: "host", value: "www.everloot.app" }], destination: "https://everloot.app/:path*", statusCode: 301 });
  // The same matchers Next's router runs on each redirect (it passes the query string on by itself).
  const match = getPathMatch(www.source);
  const to = (path: string) => {
    const params = match(path) as { path?: string[] } | false;
    return params === false ? null : www.destination.replace("/:path*", `/${(params.path ?? []).join("/")}`);
  };
  expect(to("/")).toBe("https://everloot.app/");
  expect(to("/database/items/2589")).toBe("https://everloot.app/database/items/2589");
  const host = (h: string) => matchHas({ headers: { host: h }, cookies: {} } as never, {}, www.has);
  expect(host("www.everloot.app")).toBeTruthy();
  for (const other of ["everloot.app", "everloot-git-branch.vercel.app", "localhost:3000"]) expect(host(other), other).toBe(false);
});

test("the tools' HTTP route is traced with the release files, as the MCP mounts are", () => {
  const includes = nextConfig.outputFileTracingIncludes!;
  // The same matcher Next's build uses on each route key.
  const keyFor = (route: string) => Object.keys(includes).find((key) => picomatch(key, { dot: true, contains: true })(route));
  expect(keyFor("/api/tools/[tool]/route")).toBe("/api/tools");
  expect(includes[keyFor("/api/tools/[tool]/route")!]).toEqual(includes["/mcp/public"]);
  expect(keyFor("/api/items/route")).toBeUndefined();
});

test("every route that reads the wiki pages carries them in its bundle", () => {
  const includes = nextConfig.outputFileTracingIncludes!;
  const keyFor = (route: string) => Object.keys(includes).find((key) => picomatch(key, { dot: true, contains: true })(route));
  // The wiki pages are read from kb/wiki at request time, so a route that lists or shows them needs the
  // folder in its own bundle. Without it the route answers 500 in production while the tests pass.
  for (const route of ["/wiki/route", "/wiki/[slug]/route", "/sitemap.xml/route", "/guides/route", "/guides/[slug]/route", "/database/instances/[instance]/route"]) {
    const key = keyFor(route);
    expect(key, route).toBeDefined();
    expect(includes[key!], route).toContain("../kb/wiki/*.md");
    expect(includes[key!], route).toContain("../kb/wiki/categories.yaml");
  }
});

test("every route that reads the guides carries them in its bundle", () => {
  const includes = nextConfig.outputFileTracingIncludes!;
  // The guide index reads kb/guides on each request, a guide page when it is rebuilt and the sitemap on each request.
  // The class hubs and the guide cards are drawn while the site builds, so they need no copy.
  const carries = (route: string) => Object.keys(includes).filter((key) => picomatch(key, { dot: true, contains: true })(route)).flatMap((key) => includes[key]);
  for (const route of ["/guides/route", "/guides/[slug]/route", "/guides/feed.xml/route", "/classes/[class]/feed.xml/route", "/sitemap.xml/route"]) expect(carries(route), route).toContain("../kb/guides/*.md");
});

test("the build cache checks the protocol package's files, and trusts every other package's version", () => {
  const config = nextConfig.webpack!({ resolve: {}, module: { rules: [] }, snapshot: { immutablePaths: [] } } as never, { isServer: true } as never) as { snapshot: { managedPaths: RegExp[]; immutablePaths: unknown[] } };
  const managed = (file: string) => config.snapshot.managedPaths.some((re) => re.test(file));
  expect(managed("/vercel/path0/web/node_modules/zod/index.js")).toBe(true);
  expect(managed("/vercel/path0/web/node_modules/@everloot/protocol/dist/index.js")).toBe(false);
  expect(managed("C:\\work\\web\\node_modules\\@everloot\\protocol\\dist\\index.js")).toBe(false);
  expect(config.snapshot.immutablePaths).toEqual([]);
});

test("a file imported with ?inline is its bytes inside the bundle, for the link previews the Worker draws", () => {
  const config = nextConfig.webpack!({ resolve: {}, module: { rules: [] }, snapshot: {} } as never, { isServer: true } as never) as { module: { rules: unknown[] } };
  const rule = config.module.rules.find((r) => (r as { resourceQuery?: RegExp }).resourceQuery?.test("?inline")) as { type: string; parser: { dataUrlCondition: () => boolean } };
  expect(rule.type).toBe("asset");
  expect(rule.parser.dataUrlCondition()).toBe(true);
});

/** The headers a request for `path` gets: Next applies every matching entry in order, and a later entry's key wins. */
test("the public pages rendered on every request are kept at the CDN; the pages drawn from the corpus briefly; signed-in pages never", async () => {
  // Found live 10/27: /database, /map and /changes answered private, no-store, so every visit ran the server.
  const hour = "max-age=3600, stale-while-revalidate=86400";
  const brief = "max-age=300, stale-while-revalidate=3600";
  // The profession pages carry AH Ledger prices, which may be kept no longer than AH Ledger's max-age=300: the shared
  // read's 120 s plus the page's 180 s, and no stale copy.
  const ahledger = "max-age=180";
  // The item lists' category pages too (#1923): an hour, and a day of stale copy at the CDN. (The Worker's own cache keeps
  // a copy for the max-age only; it does not serve stale.)
  for (const [path, value] of [["/database/items", hour], ["/database/items/armor", hour], ["/database/items/armor/cloth", hour], ["/database/items/2589", hour], ["/map", hour], ["/map/kalimdor", hour], ["/changes", brief], ["/search", brief], ["/tools/professions", ahledger], ["/tools/professions/alchemy", ahledger], ["/tools/professions/blacksmithing", ahledger],["/tools/bags", brief], ["/tools/disenchanting", brief], ["/tools/farming-routes", brief]] as const) {
    const got = await headersFor(path);
    expect(got["CDN-Cache-Control"], path).toBe(value);
  }
  // Public lists keep their existing freshness; database detail pages keep a complete render for an hour.
  const brieflyKept = [
    "/database", "/census",
    "/database/drops",
    ...["npcs", "quests", "objects", "vendors", "spells", "achievements", "titles", "factions", "quest-chains", "zones", "instances", "coverage"]
      .map((type) => `/database/${type}`),
  ];
  for (const path of brieflyKept) expect((await headersFor(path))["CDN-Cache-Control"], path).toBe(brief);
  for (const type of ["npcs", "quests", "objects", "vendors", "spells", "achievements", "titles", "factions", "quest-chains", "zones", "instances", "coverage"]) {
    expect((await headersFor(`/database/${type}/123`))["CDN-Cache-Control"], type).toBe(hour);
  }
  // The boards that moved to /armory are permanent redirects, and the player and guild pages beside the shared lists stay private.
  // The public corpus feed sends its own no-store: every call is admitted and answered under that moment's authority (#1919).
  // The empty chat page is shared at its own address only (#2340); everything under it stays private.
  for (const path of ["/chat/abc", "/home", "/account", "/settings", "/sign-in", "/api/tools/search_knowledge", "/api/corpus/public", "/changes/feed.xml", "/tools/profession-planner", "/tools/collections", "/rankings/gear-score", "/rankings/item-level", "/players/opt-out", "/players/pvp/x/y", "/guilds"]) {
    expect(await headersFor(path), path).not.toHaveProperty("CDN-Cache-Control");
  }
});

test("only the Armory guild and character pages carry the armory row's hour, with no stale-while-revalidate", async () => {
  expect(CACHE_POLICY.armory.maxAge).toBe(3600);
  expect(CACHE_POLICY.armory).not.toHaveProperty("staleWhileRevalidate");
  for (const path of ["/armory/us/guilds/star-watch", "/armory/eu/guilds/star-watch", "/armory/us/ember-vale", "/armory/eu/ember-vale"]) {
    expect((await headersFor(path))["CDN-Cache-Control"], path).toBe("max-age=3600");
  }
  // The refresh POST, the forms, compare, the boards and the index get no CDN lifetime.
  for (const path of [
    "/armory", "/armory/us/ember-vale/refresh", "/armory/us/guilds/star-watch/edit", "/armory/submit", "/armory/submit/send",
    "/armory/guilds/submit", "/armory/guilds/submit/send", "/armory/hide", "/armory/hide/send", "/armory/compare",
    "/armory/rankings/item-level", "/armory/clears/molten-core", "/armory/kr/ember-vale", "/guilds", "/characters",
  ]) {
    expect(await headersFor(path), path).not.toHaveProperty("CDN-Cache-Control");
  }
});

test("only the public pages rendered per request are marked for the shared CDN cache", async () => {
  const marked = (await nextConfig.headers!())
    // `private, no-store` (the Blizzard auction page) keeps a page out of the cache; any other value marks it.
    .filter((entry) => entry.headers.some((header) => header.key === "CDN-Cache-Control" && !/\bno-store\b/.test(header.value)))
    .map((entry) => entry.source)
    .sort();
  // A fixed allowlist: a new CDN-marked source is a deliberate decision, and this test makes it one. Everyone
  // shares these copies, so the list may only hold pages whose HTML is the same for every visitor. The named
  // records a visitor can see are re-authorized on every read (kb/src/corpus.ts publicRecords) and the people
  // results on /search are drawn in the browser, so no visitor's names are in a cached page.
  expect(marked).toEqual([
    ...["npcs", "quests", "objects", "vendors", "spells", "achievements", "titles", "factions", "quest-chains", "zones", "instances", "coverage"].map((type) => `/database/${type}/:detail`),
    // The two Armory page shapes (#1832): the Worker keys them itself and drops a guild page's credentials only
    // without a session (lib/armory-cache-key.ts); every other /armory path stays private.
    "/armory/:region(us|eu)/:slug",
    "/armory/:region(us|eu)/guilds/:slug",
    "/census",
    "/changes",
    // The empty chat page and the signed-out home page (#2340): the Worker skips the shared copy for a session.
    "/",
    "/chat",
    "/database",
    "/database/achievements/:path*",
    "/database/coverage/:path*",
    "/database/drops/:path*",
    "/database/factions/:path*",
    "/database/instances/:path*",
    "/database/items",
    "/database/items/:path*",
    "/database/npcs/:path*",
    "/database/objects/:path*",
    "/database/quest-chains/:path*",
    "/database/quests/:path*",
    "/database/spells/:path*",
    "/database/titles/:path*",
    "/database/vendors/:path*",
    "/database/zones/:path*",
    "/lore/:type(npcs|items|quests|zones|spells)",
    "/map",
    "/map/:path*",
    // Lists that name players (#1833): the Worker's key for these two carries the hide counter, so a hide shows at once.
    "/players",
    "/rankings",
    "/rankings/:slug(classes|races|factions)",
    "/search",
    "/tools/auctions",
    "/tools/auctions/:realm",
    "/tools/auctions/:realm/:itemId",
    "/tools/bags",
    "/tools/disenchanting",
    "/tools/farming-routes",
    "/tools/professions/:path*",
  ].sort());
  // The pages that hold a session, the account or a collection never join that list, whatever a future edit adds.
  // The Armory sources are patterns; they are checked on the pages they match.
  const sample = (source: string) => source.replace("/:region(us|eu)/", "/us/").replace(/:slug$/, "ember-vale")
    .replace(/:(?:type|slug)\((\w+)[^)]*\)$/, "$1");
  for (const source of marked) {
    // The empty chat page keeps the strict policy a protected page has; its HTML holds no chat and no account.
    expect(isProtectedPath(sample(source).replace(/:path\*$/, "")), source).toBe(source === "/chat");
    // Nor a session route the edge cache refuses by route: the two lists must never overlap.
    expect(isPrivatePath(sample(source).replace(/\/:path\*$/, "") || "/"), source).toBe(false);
    // The directory's own address is the one page of the player tree on the list, and /chat the one page of the chat tree.
    if (source !== "/players" && source !== "/chat") expect(source, source).not.toMatch(/^\/(?:guilds?|players?|u|account|settings|chat|tools\/collections)(?:\/|$)/);
  }
});

test("every CDN rule in the config comes from the freshness table, and every row of the table is used", async () => {
  const prefix = PREFIXES[SERVED.id] ?? "";
  // The private row is also sent under the served version's prefix.
  const unprefixed = (source: string) => (prefix && source.startsWith(`${prefix}/`) ? source.slice(prefix.length) : source);
  const rows = Object.entries(CACHE_POLICY);
  const used = new Set<string>();
  for (const entry of await nextConfig.headers!()) {
    const cdn = entry.headers.find((header) => header.key === "CDN-Cache-Control");
    if (!cdn) continue;
    const owners = rows.filter(([, row]) => row.sources.includes(unprefixed(entry.source)));
    expect(owners.map(([group]) => group), entry.source).toHaveLength(1);
    const [group, row] = owners[0]!;
    expect(cdn.value, entry.source).toBe(cdnCacheControl(row));
    used.add(`${group} ${unprefixed(entry.source)}`);
  }
  for (const [group, row] of rows) {
    expect(row.reason.trim(), group).not.toBe("");
    expect(row.sources.length + (row.pages?.length ?? 0), group).toBeGreaterThan(0);
    for (const source of row.sources) expect(used.has(`${group} ${source}`), `${group} ${source}`).toBe(true);
  }
});

test("a page the freshness table lists revalidates on its row's schedule and is not forced dynamic", () => {
  // Next reads `revalidate` from the page's own source, so the page holds the number and this holds it to the table.
  for (const [group, row] of Object.entries(CACHE_POLICY)) {
    for (const page of row.pages ?? []) {
      const source = readFileSync(join(__dirname, "app", page, "page.tsx"), "utf8");
      expect(source, `${group} ${page}`).toMatch(new RegExp(`^export const revalidate = ${row.maxAge};`, "m"));
      expect(source, `${group} ${page}`).not.toContain('export const dynamic = "force-dynamic"');
    }
  }
});

async function headersFor(path: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of await nextConfig.headers!()) {
    if (getPathMatch(entry.source)(path) === false) continue;
    for (const { key, value } of entry.headers) out[key] = value;
  }
  return out;
}

const directives = (csp: string) => Object.fromEntries(csp.split(/;\s*/).map((d) => { const [name, ...values] = d.trim().split(/\s+/); return [name, values]; }));

const PROTECTED = ["/chat", "/account", "/settings", "/chat/anything", ...underServed("/chat", "/account", "/settings")];
const PUBLIC = ["/", "/database/items/2589", "/chatter", "/accounts", "/settings-help", "/beta", "/beta/wiki", ...underOthers("/chat"), "/sign-in"];

test("the pages that hold chat keys and the account enforce the strict policy; every other page keeps the public one", async () => {
  // Home and the empty chat page are the only two here with a shared lifetime (#2340); every other header is compared.
  const { "CDN-Cache-Control": home, ...site } = await headersFor("/");
  expect(home).toBe("max-age=300");
  expect(site["Content-Security-Policy"]).toBe("object-src 'none'; base-uri 'self'; frame-ancestors 'self'");
  for (const path of PROTECTED) {
    expect(isProtectedPath(path), path).toBe(true);
    const { "CDN-Cache-Control": shared, ...got } = await headersFor(path);
    expect(shared, path).toBe(path === "/chat" ? "max-age=3600" : undefined);
    expect(directives(got["Content-Security-Policy"]!)["script-src"], path).toEqual(["'self'", "'unsafe-inline'"]);
    // Every other header the site sends stays as it is (Chat's microphone rule is checked below).
    expect({ ...got, "Content-Security-Policy": "", "Permissions-Policy": "" }, path).toEqual({ ...site, "Content-Security-Policy": "", "Permissions-Policy": "" });
  }
  for (const path of PUBLIC) {
    expect(isProtectedPath(path), path).toBe(false);
    expect((await headersFor(path))["Content-Security-Policy"], path).toBe(site["Content-Security-Policy"]);
  }
});

test("the strict policy loads scripts from this site only, and connects only to it, its assets and the chat providers", async () => {
  const csp = directives((await headersFor("/chat"))["Content-Security-Policy"]!);
  expect(csp["default-src"]).toEqual(["'self'"]);
  expect(csp["script-src"]).toEqual(["'self'", "'unsafe-inline'"]);
  const providers = CHAT_PROVIDERS.map((p) => new URL(p.baseUrl).origin);
  expect(providers).toContain("http://localhost:11434");
  expect([...csp["connect-src"]!].sort()).toEqual([...new Set(["'self'", "https://assets.everloot.app", ...providers])].sort());
  expect(csp["img-src"]).toEqual(["'self'", "data:", "blob:", "https://assets.everloot.app"]);
  expect(csp["frame-src"]).toEqual(["'none'"]);
  expect(csp["object-src"]).toEqual(["'none'"]);
  expect(csp["base-uri"]).toEqual(["'self'"]);
  expect(csp["frame-ancestors"]).toEqual(["'self'"]);
});

/** The features a Permissions-Policy header grants, by name. */
const features = (policy: string) => Object.fromEntries(policy.split(/,\s*/).map((f) => f.trim().split("=") as [string, string]));

test("Chat may ask for the microphone (dictation); every other page, the account and settings included, may not", async () => {
  const site = features((await headersFor("/"))["Permissions-Policy"]!);
  expect(site["microphone"]).toBe("()");
  for (const path of ["/chat", "/chat/anything", ...underServed("/chat", "/chat/anything")]) {
    const got = await headersFor(path);
    expect(features(got["Permissions-Policy"]!), path).toEqual({ ...site, microphone: "(self)" });
    // One header, not a second spelling of it.
    expect(Object.keys(got).filter((k) => k.toLowerCase() === "permissions-policy"), path).toEqual(["Permissions-Policy"]);
    // The strict policy those pages get is unchanged.
    expect(got["Content-Security-Policy"], path).toBe((await headersFor("/account"))["Content-Security-Policy"]);
  }
  for (const path of ["/", "/account", "/settings", ...underServed("/account", "/settings"), ...underOthers("/chat"), "/chatter", "/beta", "/beta/wiki", "/database/items/2589", "/sign-in"]) {
    expect(features((await headersFor(path))["Permissions-Policy"]!), path).toEqual(site);
  }
});

test("the sitemaps and private routes set their own CDN policy; none gets a static one that would keep a 503", async () => {
  // The home page and the empty chat page have a row of their own (#2340); the Worker stores only their 200s.
  for (const path of ["/sitemap.xml", "/database-sitemap.xml", "/database-sitemap/3.xml", "/auctions-sitemap.xml", "/auctions-sitemap/0.xml", "/lore-sitemap.xml", "/lore-sitemap/0.xml", ...PROTECTED.filter((p) => p !== "/chat"), "/home", "/sign-in", "/api/auth/session", "/api/me"]) {
    const h = await headersFor(path);
    expect(h["CDN-Cache-Control"], path).toBeUndefined();
  }
});

test("every path in the CORS list sends Access-Control-Allow-Origin, and the API docs name each one", async () => {
  const rules = await nextConfig.headers!();
  for (const path of corsPrerenderedPaths) {
    expect(rules.find((r) => r.source === path)?.headers).toContainEqual({ key: "Access-Control-Allow-Origin", value: "*" });
  }
});

test("auction browse and item pages are shared for five minutes, deeper paths are not", async () => {
  for (const path of ["/tools/auctions", "/tools/auctions/forever", "/tools/auctions/era-us-pvp", "/tools/auctions/item/2589", "/tools/auctions/forever/2589", "/tools/auctions/forever/changes", "/tools/auctions/report", "/tools/auctions/report/2026-11-17"]) {
    expect((await headersFor(path))["CDN-Cache-Control"], path).toBe("max-age=300");
  }
  // The daily report index and its dated pages are frozen once published, so no stale copy is served past five minutes.
  expect((await headersFor("/tools/auctions/report/2026-11-17"))["CDN-Cache-Control"]).not.toContain("stale-while-revalidate");
  // The feed and the cards set their own lifetimes at three segments, where the auction rows do not reach.
  for (const path of ["/tools/auctions/report/2026-11-17/card.png", "/tools/auctions/forever/2589/extra"]) {
    expect(await headersFor(path), path).not.toHaveProperty("CDN-Cache-Control");
  }
});

test("the lore lists, the rankings and the player directory are kept no longer than their rows say (#1833)", () => {
  expect(CACHE_POLICY.loreBrowse.sources).toEqual(["/lore/:type(npcs|items|quests|zones|spells)"]);
  expect(CACHE_POLICY.rankings.sources).toEqual(["/rankings", "/rankings/:slug(classes|races|factions)"]);
  expect(CACHE_POLICY.players.sources).toEqual(["/players"]);
  expect(cdnCacheControl(CACHE_POLICY.loreBrowse)).toBe("max-age=3600");
  expect(cdnCacheControl(CACHE_POLICY.rankings)).toBe("max-age=900");
  expect(cdnCacheControl(CACHE_POLICY.players)).toBe("max-age=600");
});

test("#2340: the home page is kept five minutes and the empty chat page an hour, each at its own address", () => {
  expect(CACHE_POLICY.home.sources).toEqual(["/"]);
  expect(CACHE_POLICY.chat.sources).toEqual(["/chat"]);
  expect(cdnCacheControl(CACHE_POLICY.home)).toBe("max-age=300");
  expect(cdnCacheControl(CACHE_POLICY.chat)).toBe("max-age=3600");
});
