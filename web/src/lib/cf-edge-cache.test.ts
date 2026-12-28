import { expect, test, vi } from "vitest";
import { classContextParams } from "./class-context";
import { ARMORY_SESSION_COOKIES } from "./armory-cache-key";
import { AUCTION_PARAMS, DEGRADED_TTL, ITEM_LIST_PARAMS, cacheCopy, cacheVersionFor, cachedResponse, edgeKeyForLog, edgeOutcomeLine, edgePathClass, edgeStoreLine, shortHash, type EdgeStoreOutcome, itemListMoveResponse, type EdgeOutcome, canonicalArmoryRequest, canonicalListRequest, canonicalDatabaseRequest, edgeCacheKey, edgeCacheable, edgeDegraded, edgeTtl, forCache, fromCache, isPrivatePath, lightHead, versionsComplete, withoutCredentials } from "./cf-edge-cache";
import { itemIdParam, slugParam } from "./auction-house";
import { ahHref } from "../app/tools/auctions/browse";
import { BINDINGS, ITEM_SORTS, QUALITY_SLUGS, SLOT_SLUGS, SOURCES, UNRECORDED, itemFacets, itemsHref } from "./items";
import { NPC_CREATURE_TYPES, NPC_RANKS } from "@kb/world-pages";
import { npcTypeParam } from "../app/database/npcs/relations";
import { COVERAGE_SORTS } from "./coverage-view";
import {
  ITEM_BINDING_SLUGS, ITEM_PROFESSION_SLUGS, ITEM_QUALITY_SLUGS, ITEM_SLOT_SLUGS, ITEM_SORT_KEYS, ITEM_SOURCE_SLUGS,
  COVERAGE_SORT_KEYS, NPC_RANK_SLUGS, NPC_TYPE_SLUGS, databaseKeyQuery,
} from "./database-cache-key";
import { CURRENCY_EXTRA_SORT_KEYS, MOUNT_EXTRA_SORT_KEYS } from "./database-filters";
import {
  achievementListHref, bossListHref, collectibleListHref, coverageListHref, dropListHref, factionListHref,
  instanceListHref, itemSetListHref, npcListHref, objectListHref, questChainListHref, questListHref,
  spellListHref, titleListHref, vendorListHref, zoneListHref,
} from "../app/database/list-hrefs";

test("character-linked profession guides always bypass the public cache", () => {
  const guide = "https://everloot.app/tools/professions/leatherworking";
  expect(edgeCacheable(new Request(guide))).toBe(true);
  expect(edgeCacheable(new Request(`${guide}?character=2b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e22`))).toBe(false);
});

const page = (headers: Record<string, string>, status = 200) => new Response("<html></html>", { status, headers });
const VERSIONS = { template: "t1", data: "d1", knowledge: "k1", addon: "a1" };
const version = (path: string, over: Partial<typeof VERSIONS> = {}) => cacheVersionFor(path, { ...VERSIONS, ...over });

test("only a page next.config marks for the CDN is kept, for its CDN max-age", () => {
  expect(edgeTtl(page({ "cdn-cache-control": "max-age=3600, stale-while-revalidate=86400", "cache-control": "private, no-cache, no-store" }))).toBe(3600);
  expect(edgeTtl(page({ "cache-control": "public, max-age=3600" }))).toBeNull();
  expect(edgeTtl(page({ "cdn-cache-control": "max-age=0" }))).toBeNull();
});

test("an error, a response that sets a cookie, or one that varies on a credential is never kept", () => {
  expect(edgeTtl(page({ "cdn-cache-control": "max-age=300" }, 503))).toBeNull();
  expect(edgeTtl(page({ "cdn-cache-control": "max-age=300", "set-cookie": "a=b" }))).toBeNull();
  expect(edgeTtl(page({ "cdn-cache-control": "private, max-age=3600" }))).toBeNull();
  expect(edgeTtl(page({ "cdn-cache-control": "no-store, max-age=3600" }))).toBeNull();
  expect(edgeTtl(page({ "cdn-cache-control": "max-age=3600", vary: "cookie" }))).toBeNull();
  expect(edgeTtl(page({ "cdn-cache-control": "max-age=3600", vary: "Accept-Encoding, Authorization" }))).toBeNull();
  expect(edgeTtl(page({ "cdn-cache-control": "max-age=3600", vary: "*" }))).toBeNull();
  expect(edgeTtl(page({ "cdn-cache-control": "max-age=3600", vary: "accept-encoding" }))).toBe(3600);
});

test("only plain GETs without credentials use the shared cache; a cookie or authorization bypasses it", () => {
  expect(edgeCacheable(new Request("https://everloot.app/database"))).toBe(true);
  expect(edgeCacheable(new Request("https://everloot.app/database", { method: "POST" }))).toBe(false);
  expect(edgeCacheable(new Request("https://everloot.app/database", { headers: { authorization: "Bearer evl_x" } }))).toBe(false);
  // The Cache API ignores Vary, so a request carrying a session must never read a copy rendered for someone else.
  expect(edgeCacheable(new Request("https://everloot.app/database", { headers: { cookie: "evl_session=abc" } }))).toBe(false);
});

test("the pages that hold a session or the account never reach the shared cache", () => {
  for (const path of ["/chat/", "/chat/abc", "/account", "/settings", "/tools/builds", "/tools/builds/12", "/tools/alts", "/guides/write", "/ops", "/ops/contributors", "/api/ops/summary"]) {
    expect(edgeCacheable(new Request(`https://everloot.app${path}`)), path).toBe(false);
    expect(isPrivatePath(path), path).toBe(true);
  }
  // A prefix only matches a whole segment: /chatty and /accounting are public pages.
  expect(edgeCacheable(new Request("https://everloot.app/chatty"))).toBe(true);
  expect(edgeCacheable(new Request("https://everloot.app/accounting"))).toBe(true);
  expect(edgeCacheable(new Request("https://everloot.app/guides/frost-leveling"))).toBe(true);
});

test("the key carries the route's content version, not the deploy: the same content keeps the cache, a change starts a new key", () => {
  const a = edgeCacheKey(new Request("https://everloot.app/search?q=thrall"), version("/search")).url;
  expect(a).toBe(`https://everloot.app/search?q=thrall&__edge_version=${version("/search")}`);
  // Another deploy with the same content versions keeps this key: an account, API or test change does not empty the cache.
  expect(edgeCacheKey(new Request("https://everloot.app/search?q=thrall"), version("/search")).url).toBe(a);
  // A template bump refreshes every route; a data or knowledge change only the pages that read it.
  expect(edgeCacheKey(new Request("https://everloot.app/search?q=thrall"), version("/search", { template: "t2" })).url).not.toBe(a);
});

test("a data change refreshes data pages, a knowledge change knowledge pages, an addon change addon pages, and the template all", () => {
  const changed = (path: string, over: Partial<typeof VERSIONS>) => cacheVersionFor(path, { ...VERSIONS, ...over });
  expect(changed("/database/items", { data: "d2" })).not.toBe(version("/database/items"));
  expect(changed("/map", { data: "d2" })).not.toBe(version("/map"));
  expect(changed("/guides/frost-leveling", { data: "d2" })).toBe(version("/guides/frost-leveling"));
  expect(changed("/guides/frost-leveling", { knowledge: "k2" })).not.toBe(version("/guides/frost-leveling"));
  expect(changed("/addon", { addon: "a2" })).not.toBe(version("/addon"));
  expect(changed("/addons", { addon: "a2" })).not.toBe(version("/addons"));
  // Addon pages join the ecosystem snapshot from kb.
  expect(changed("/addon", { knowledge: "k2" })).not.toBe(version("/addon"));
  expect(changed("/addon-guide", { addon: "a2" })).toBe(version("/addon-guide"));
  expect(changed("/about", { data: "d2", knowledge: "k2", addon: "a2" })).toBe(version("/about"));
  expect(changed("/about", { template: "t2" })).not.toBe(version("/about"));
  // The sitemap lists data, knowledge and addon pages, so it follows all three.
  expect(changed("/sitemap.xml", { data: "d2" })).not.toBe(version("/sitemap.xml"));
  expect(changed("/sitemap.xml", { knowledge: "k2" })).not.toBe(version("/sitemap.xml"));
  expect(changed("/sitemap.xml", { addon: "a2" })).not.toBe(version("/sitemap.xml"));
});

test("the home page reads the game files, the knowledge timeline and the addon release, so it follows all three", () => {
  for (const over of [{ data: "d2" }, { knowledge: "k2" }, { addon: "a2" }, { template: "t2" }] as Partial<typeof VERSIONS>[]) {
    expect(cacheVersionFor("/", { ...VERSIONS, ...over }), JSON.stringify(over)).not.toBe(version("/"));
  }
  expect(cacheVersionFor("/home", { ...VERSIONS })).toBe(version("/"));
  // /homepage is a different route, not the home page.
  expect(cacheVersionFor("/homepage", { ...VERSIONS, data: "d2" })).toBe(version("/homepage"));
});

test("the browser gets the page's own Cache-Control back from a cached copy", async () => {
  const stored = forCache(page({ "cdn-cache-control": "max-age=3600", "cache-control": "private, no-cache, no-store" }), 3600);
  expect(stored.headers.get("cache-control")).toBe("public, max-age=3600");
  const served = fromCache(stored);
  expect(served.headers.get("cache-control")).toBe("private, no-cache, no-store");
  expect(served.headers.get("x-everloot-edge-cache")).toBe("HIT");
  expect(served.headers.has("x-everloot-browser-cache-control")).toBe(false);
  expect(await served.text()).toBe("<html></html>");
});

test("a page that marks itself degraded is kept a minute, not its full lifetime; a whole page keeps its lifetime", async () => {
  const headers = { "cdn-cache-control": "max-age=3600", "cache-control": "private, no-cache, no-store", "content-type": "text/html" };
  const degraded = '<html><head><meta name="everloot-degraded" content="storage"/></head><body>Item 25</body></html>';
  const short = await cacheCopy(new Response(degraded, { headers }), 3600);
  expect(DEGRADED_TTL).toBe(60);
  expect(short.headers.get("cache-control")).toBe(`public, max-age=${DEGRADED_TTL}`);
  expect(short.headers.get("content-type")).toBe("text/html");
  expect(await short.text()).toBe(degraded);
  const whole = await cacheCopy(new Response("<html><body>Worn Shortsword</body></html>", { headers }), 3600);
  expect(whole.headers.get("cache-control")).toBe("public, max-age=3600");
  expect(await fromCache(whole).text()).toBe("<html><body>Worn Shortsword</body></html>");
  // A lifetime already shorter than a minute is not lengthened.
  expect((await cacheCopy(new Response(degraded, { headers }), 30)).headers.get("cache-control")).toBe("public, max-age=30");
});

test("a cached image (the /map social card) is stored byte for byte, never read as text", async () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0xfe, 0x00, 0x80]);
  const kept = await cacheCopy(new Response(png, { headers: { "cdn-cache-control": "max-age=3600", "content-type": "image/png" } }), 3600);
  expect(kept.headers.get("cache-control")).toBe("public, max-age=3600");
  expect(new Uint8Array(await kept.arrayBuffer())).toEqual(png);
});

test("only the marker element counts as degraded, not the same words in a page's text or in the router payload", () => {
  expect(edgeDegraded('<meta name="everloot-degraded" content="storage"/>')).toBe(true);
  // Text and attribute values are escaped, and the RSC payload is a JSON string, so neither can spell the element.
  expect(edgeDegraded("<p>&lt;meta name=&quot;everloot-degraded&quot;&gt; everloot-degraded</p>")).toBe(false);
  expect(edgeDegraded('<script>self.__next_f.push([1,"[\\"$\\",\\"meta\\",null,{\\"name\\":\\"everloot-degraded\\"}]"])</script>')).toBe(false);
  expect(edgeDegraded("<html><body>Item 25</body></html>")).toBe(false);
});

test("on the item lists, parameters the page never reads do not split the cache, and order does not matter", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  const plain = key("https://everloot.app/database/items/weapons");
  expect(key("https://everloot.app/database/items/weapons?utm_source=x&cb=123")).toBe(plain);
  expect(key("https://everloot.app/database/items?quality=epic&slot=head")).toBe(key("https://everloot.app/database/items?slot=head&quality=epic&fbclid=z"));
  expect(key("https://everloot.app/database/items/weapons/one-handed-swords?page=2&x=1")).toBe("https://everloot.app/database/items/weapons/one-handed-swords?page=2&__edge_version=v1");
  // Class context is part of the list: a mage list never shares a key with a warrior list.
  expect(key("https://everloot.app/database/items?class=mage&level=60")).not.toBe(key("https://everloot.app/database/items?class=warrior&level=60"));
  // Item pages and other routes keep the query they read, sorted, without campaign tags.
  expect(key("https://everloot.app/search?q=thrall&x=1")).toBe("https://everloot.app/search?q=thrall&x=1&__edge_version=v1");
  expect(key("https://everloot.app/search?q=thrall&utm_source=x&cb=1")).toBe(key("https://everloot.app/search?q=thrall"));
  expect(key("https://everloot.app/search?b=2&a=1")).toBe(key("https://everloot.app/search?a=1&b=2"));
  expect(key("https://everloot.app/search?q=thrall")).not.toBe(key("https://everloot.app/search?q=jaina"));
});

test("an item detail page keys only on the drops page it reads; a scraper's junk parameter does not split it", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  const plain = key("https://everloot.app/database/items/2589");
  expect(key("https://everloot.app/database/items/2589?x=1")).toBe(plain);
  expect(key("https://everloot.app/database/items/2589?x=1&y=2")).toBe(plain);
  expect(key("https://everloot.app/database/items/2589?utm_source=x&cb=1&_=1")).toBe(plain);
  // The loot table's own pager (`?drops=2`) is a different page.
  expect(key("https://everloot.app/database/items/2589?drops=2")).not.toBe(plain);
  expect(key("https://everloot.app/database/items/2589?drops=2&x=1")).toBe(key("https://everloot.app/database/items/2589?drops=2"));
  expect(key("https://everloot.app/database/items/2589?x=1&drops=2")).toBe(key("https://everloot.app/database/items/2589?drops=2"));
  // `lootPage` shows page 1 for an array, `drops=1`, an empty or an invalid value, so they share page 1's key.
  for (const q of ["?drops=1", "?drops=", "?drops=02", "?drops=2&drops=3", "?drops=first"]) {
    expect(key(`https://everloot.app/database/items/2589${q}`), q).toBe(plain);
  }
  // The category lists keep their allow-list.
  expect(key("https://everloot.app/database/items/weapons?x=1")).toBe(key("https://everloot.app/database/items/weapons"));
});

test("the corpus feed is never answered from the shared cache, with or without parameters (#1919)", () => {
  for (const u of ["https://everloot.app/api/corpus/public", "https://everloot.app/api/corpus/public?kinds=loot&offset=0&limit=1"]) {
    expect(edgeCacheable(new Request(u)), u).toBe(false);
  }
});

test("every parameter the item lists' own links write survives the key", () => {
  const href = itemsHref("armor", "cloth", {
    q: "x", slot: ["head"], quality: ["epic"], src: ["vendor"] as never, skill: "tailoring", crafted: true, reagent: true, set: true, seen: true,
    ilvl: { min: 11, max: 20 }, req: { min: 1, max: 60 }, bind: "pickup", dev: true, unnamed: true, sort: { key: "ilvl", desc: true }, page: 3,
  });
  const written = [...new URL(href, "https://everloot.app").searchParams.keys(), ...classContextParams({ classSlug: "mage", level: 60, role: "damage" } as never).map(([k]) => k)];
  expect(written.length).toBeGreaterThan(15);
  for (const k of written) expect(ITEM_LIST_PARAMS.has(k), k).toBe(true);
  const kept = new URL(edgeCacheKey(new Request("https://everloot.app/database/items?class=mage&level=60&role=damage&sort=-ilvl"), "b").url).searchParams;
  expect([...kept.keys()].sort()).toEqual(["__edge_version", "class", "level", "role", "sort"]);
});

test("the database cache-key value sets stay equal to the pages' own", () => {
  expect(ITEM_SLOT_SLUGS).toEqual(SLOT_SLUGS);
  expect(ITEM_QUALITY_SLUGS).toEqual([...QUALITY_SLUGS, UNRECORDED]);
  expect(ITEM_SOURCE_SLUGS).toEqual(SOURCES.map((s) => s.slug));
  expect(ITEM_BINDING_SLUGS).toEqual(BINDINGS.map((b) => b.slug));
  expect(ITEM_PROFESSION_SLUGS).toEqual(itemFacets().professions.map((p) => p.slug));
  expect(ITEM_SORT_KEYS).toEqual([...ITEM_SORTS]);
  expect(NPC_TYPE_SLUGS).toEqual(NPC_CREATURE_TYPES.map(npcTypeParam));
  expect(NPC_RANK_SLUGS).toEqual(NPC_RANKS.map((r) => r.replace("_", "-")));
  expect(COVERAGE_SORT_KEYS).toEqual([...COVERAGE_SORTS]);
});

test("unknown query names on /database collapse onto the clean key, in any order, while real filters stay distinct", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  const items = key("https://everloot.app/database/items/weapons/two-handed-swords");
  expect(key("https://everloot.app/database/items/weapons/two-handed-swords?x=1")).toBe(items);
  expect(key("https://everloot.app/database/items/weapons/two-handed-swords?cachebust=abc&ref=bot&foo=1")).toBe(items);
  expect(key("https://everloot.app/database/items/weapons/two-handed-swords?utm_source=x&cb=123")).toBe(items);
  // Order of unknown params, and of known ones, never mints a second entry.
  expect(key("https://everloot.app/database/items?quality=epic&slot=head")).toBe(key("https://everloot.app/database/items?slot=head&quality=epic&z=1"));
  // Comma lists are kept in the known order, unknown values dropped.
  expect(key("https://everloot.app/database/items?slot=chest,head")).toBe(key("https://everloot.app/database/items?slot=head,chest"));
  expect(key("https://everloot.app/database/items?slot=head,not-a-slot")).toBe(key("https://everloot.app/database/items?slot=head"));
  // Real filters the pages read stay different keys.
  expect(key("https://everloot.app/database/items?slot=head")).not.toBe(key("https://everloot.app/database/items?slot=chest"));
  expect(key("https://everloot.app/database/items?quality=epic")).not.toBe(key("https://everloot.app/database/items?quality=rare"));
  expect(key("https://everloot.app/database/items?page=2")).not.toBe(key("https://everloot.app/database/items"));
  expect(key("https://everloot.app/database/items?per=25")).not.toBe(key("https://everloot.app/database/items"));
  expect(key("https://everloot.app/database/items?per=50")).toBe(key("https://everloot.app/database/items"));
  expect(key("https://everloot.app/database/items?sort=-ilvl")).not.toBe(key("https://everloot.app/database/items?sort=ilvl"));
  expect(key("https://everloot.app/database/npcs?type=beast")).not.toBe(key("https://everloot.app/database/npcs"));
  expect(key("https://everloot.app/database/quests?side=alliance")).not.toBe(key("https://everloot.app/database/quests?side=horde"));
});

test("an unknown value of a known item-list filter folds onto the page it actually renders", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  const clean = key("https://everloot.app/database/items");
  // A unique slot, quality, source or bind the page does not recognise is left out of the filters, so it shares the clean key.
  expect(key("https://everloot.app/database/items?slot=unique-sword-99")).toBe(clean);
  expect(key("https://everloot.app/database/items?quality=foo")).toBe(clean);
  expect(key("https://everloot.app/database/items?src=scraper")).toBe(clean);
  expect(key("https://everloot.app/database/items?bind=nope")).toBe(clean);
  expect(key("https://everloot.app/database/items?skill=not-a-profession")).toBe(clean);
  expect(key("https://everloot.app/database/items?ilvl=nope")).toBe(clean);
  expect(key("https://everloot.app/database/items?crafted=yes")).toBe(clean);
  expect(key("https://everloot.app/database/items?seen=true")).toBe(clean);
  // A known value plus junk still keeps the known value.
  expect(key("https://everloot.app/database/items?slot=head&x=1")).toBe(key("https://everloot.app/database/items?slot=head"));
  // A class context that cannot be read is ignored whole (`?level=60` alone has no class).
  expect(key("https://everloot.app/database/items?level=60")).toBe(clean);
  expect(edgeCacheable(new Request("https://everloot.app/database/items?slot=unique-sword-99"))).toBe(true);
});

test("a query the /database page would answer 404 is uncacheable and never shares the clean 200 key", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  const cleanItems = key("https://everloot.app/database/items");
  for (const u of [
    "https://everloot.app/database/items?sort=nope",
    "https://everloot.app/database/items?page=0",
    "https://everloot.app/database/items?page=abc",
    "https://everloot.app/database/items?per=10",
    "https://everloot.app/database/items?dev=0",
    "https://everloot.app/database/items?unnamed=yes",
    "https://everloot.app/database/npcs?type=not-a-type",
    "https://everloot.app/database/npcs?rank=super",
    "https://everloot.app/database/npcs?react=x",
    "https://everloot.app/database/npcs?drops=yes",
    "https://everloot.app/database/npcs?zone=not-a-zone",
    "https://everloot.app/database/quests?side=neutral",
    "https://everloot.app/database/coverage?page=2",
    "https://everloot.app/database/zones/elwynn?page=abc",
  ]) {
    expect(edgeCacheable(new Request(u)), u).toBe(false);
    expect(key(u), u).not.toBe(cleanItems);
  }
  // On spells, `?dev=0` is ignored rather than a 404, so it stays cacheable and folds to the clean key.
  expect(edgeCacheable(new Request("https://everloot.app/database/spells?dev=0"))).toBe(true);
  expect(key("https://everloot.app/database/spells?dev=0")).toBe(key("https://everloot.app/database/spells"));
  // Invalid queries must not share each other's keys either if a caller asked for one.
  expect(key("https://everloot.app/database/items?sort=nope")).not.toBe(key("https://everloot.app/database/items?per=10"));
});

test("#1721: an item detail page still keys on drops, and other /database pages drop unknown params", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  const item = key("https://everloot.app/database/items/2589");
  expect(key("https://everloot.app/database/items/2589?drops=all")).not.toBe(item);
  expect(key("https://everloot.app/database/items/2589?drops=3&x=1")).toBe(key("https://everloot.app/database/items/2589?drops=3"));
  expect(key("https://everloot.app/database/npcs/123?sort=-rate&junk=1")).toBe(key("https://everloot.app/database/npcs/123?sort=-rate"));
  expect(key("https://everloot.app/database/npcs/123?sort=nope")).toBe(key("https://everloot.app/database/npcs/123?drops=1"));
  expect(key("https://everloot.app/database/bosses/onyxia?drops=2&x=1")).toBe(key("https://everloot.app/database/bosses/onyxia?drops=2"));
  expect(key("https://everloot.app/database/instances/ragefire-chasm?boss=1&drops=2&x=1")).toBe(key("https://everloot.app/database/instances/ragefire-chasm?boss=1&drops=2"));
  expect(key("https://everloot.app/database/zones/elwynn?page=2&x=1")).toBe(key("https://everloot.app/database/zones/elwynn?page=2"));
  expect(key("https://everloot.app/database?x=1")).toBe(key("https://everloot.app/database"));
});

test("a chosen NPC market and one-off Farming inputs bypass the shared cache", () => {
  for (const path of [
    "/database/npcs/2248?market=forever-us-pvp%3Ahorde",
    "/database/npcs/2248?realm=forever-us-pvp&house=horde",
    "/tools/farming-routes?q=cave+yeti",
    "/tools/farming-routes?paceMin=70&paceMax=100",
  ]) expect(edgeCacheable(new Request(`https://everloot.app${path}`)), path).toBe(false);
  expect(edgeCacheable(new Request("https://everloot.app/database/npcs/2248?drops=2"))).toBe(true);
  expect(edgeCacheable(new Request("https://everloot.app/tools/farming-routes?market=forever-us-pvp%3Ahorde"))).toBe(true);
});

test("an NPC detail URL that would open the Drops tab still does after the rewrite", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  const url = (req: Request) => new URL(req.url);
  const page = "https://everloot.app/database/npcs/123";
  const dropsTab = key(`${page}?drops=1`);
  expect(dropsTab).not.toBe(key(page));
  expect(edgeCacheable(new Request(`${page}?drops=1`))).toBe(true);
  // Unknown sorts, malformed drops, and drops=1 itself all keep the Drops tab open via canonical drops=1.
  for (const q of ["?drops=1", "?sort=nope", "?drops=first", "?drops=02", "?drops=0", "?sort=nope&x=1", "?drops=1&drops=2"]) {
    expect(key(`${page}${q}`), q).toBe(dropsTab);
    expect(url(canonicalDatabaseRequest(new Request(`${page}${q}`))).searchParams.get("drops"), q).toBe("1");
    expect(url(canonicalDatabaseRequest(new Request(`${page}${q}`))).searchParams.has("sort"), q).toBe(false);
  }
  // A recognised loot sort, or a real drops page, already opens the tab and stays distinct.
  expect(key(`${page}?sort=-rate`)).not.toBe(dropsTab);
  expect(key(`${page}?drops=all`)).not.toBe(dropsTab);
  expect(key(`${page}?drops=2`)).not.toBe(dropsTab);
  // Empty ?sort= / ?drops= are falsy on the page, so they still fold to the default tab.
  expect(key(`${page}?sort=`)).toBe(key(page));
  expect(key(`${page}?drops=`)).toBe(key(page));
  // Item pages still fold drops=1 to the clean page (#1721); they have no tab to preserve.
  expect(key("https://everloot.app/database/items/2589?drops=1")).toBe(key("https://everloot.app/database/items/2589"));
});

test("each /database list's own href builder only emits params the cache key keeps", () => {
  const kept = (href: string) => {
    const url = new URL(href, "https://everloot.app");
    const db = databaseKeyQuery(url.pathname, url.searchParams);
    expect(db, href).not.toBeNull();
    expect(db, href).not.toBe("invalid");
    const names = new Set((db as [string, string][]).map(([k]) => k));
    for (const [k, v] of url.searchParams) {
      if (v !== "") expect(names.has(k), `${href} dropped ${k}`).toBe(true);
    }
  };

  kept(itemsHref("armor", "cloth", {
    slot: ["head"], quality: ["epic"], src: ["vendor"] as never, skill: "tailoring", crafted: true, reagent: true, set: true, seen: true,
    ilvl: { min: 11, max: 20 }, req: { min: 1, max: 60 }, bind: "pickup", dev: true, unnamed: true, sort: { key: "ilvl", desc: true }, page: 3, per: 25,
  } as never) + "&class=mage&level=60&role=damage");
  kept(npcListHref({ q: "guard", zone: 1429, level: { min: 10, max: 20 }, react: "f", type: "humanoid", rank: "elite", drops: true, named: true, sort: { key: "level", desc: true }, page: 2, per: 25 }));
  kept(questListHref({ q: "westfall", level: { min: 10, max: 20 }, rewards: true, category: "Elwynn Forest", side: "alliance", sort: { key: "level", desc: false }, page: 2, per: 25 }));
  kept(spellListHref({ q: "frost", dev: true, sort: { key: "name", desc: false }, page: 2, per: 25 }, { classSlug: "mage", level: 60, role: "damage" }));
  kept(objectListHref({ q: "chest", sort: { key: "zone", desc: true }, page: 2, per: 25 }));
  kept(zoneListHref({ q: "elwynn", sort: { key: "continent", desc: false }, page: 2, per: 100 }));
  kept(instanceListHref({ q: "ragefire", level: { min: 13, max: 18 }, zone: "riverglades", type: "dungeon", newOnly: true, sort: { key: "level", desc: false }, page: 2, per: 25 }));
  kept(achievementListHref({ q: "quest", category: "Quests", sort: { key: "points", desc: true }, page: 2, per: 25 }));
  kept(factionListHref({ q: "stormwind", header: "Alliance", sort: { key: "header", desc: false }, page: 2, per: 25 }));
  kept(titleListHref({ q: "the", sort: { key: "name", desc: false }, page: 2, per: 25 }));
  kept(bossListHref({ q: "onyxia", sort: { key: "kills", desc: true }, page: 2 }));
  kept(dropListHref({ sort: { key: "rate", desc: true }, page: 2 }));
  kept(vendorListHref({ q: "merchant", sort: { key: "zone", desc: false }, page: 2, per: 25 }));
  kept(itemSetListHref({ q: "defias", sort: { key: "pieces", desc: true }, page: 2, per: 25 }));
  kept(questChainListHref({ q: "westfall", sort: { key: "quests", desc: true }, page: 2, per: 25 }));
  kept(coverageListHref({ q: "elwynn", sort: { key: "npcs", desc: true } }));
  kept(collectibleListHref("/database/pets")({ q: "cat", sort: { key: "name", desc: false }, page: 2, per: 25 }));
  kept(collectibleListHref("/database/toys")({ q: "ball", sort: { key: "id", desc: true }, page: 2, per: 100 }));
  kept(collectibleListHref("/database/mounts")({ q: "horse", sort: { key: MOUNT_EXTRA_SORT_KEYS[0], desc: true }, page: 2, per: 25 }));
  kept(collectibleListHref("/database/currencies")({ q: "honor", sort: { key: CURRENCY_EXTRA_SORT_KEYS[0], desc: false }, page: 2, per: 25 }));
  kept(collectibleListHref("/database/currencies")({ sort: { key: CURRENCY_EXTRA_SORT_KEYS[1], desc: true }, page: 2 }));
});


test("/api and /mcp are unchanged by the database key, and RSC / _rsc still bypass it", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  // A parameter an API route actually reads stays in the key; junk is already handled per-route, not by the database allow-list.
  expect(key("https://everloot.app/api/market/prices?house=horde&items=1,2&x=1")).not.toBe(key("https://everloot.app/api/market/prices?house=horde&items=1,2"));
  // /mcp is not a database route, so a query the addon (or anyone) sends is left in the key, not stripped by this allow-list.
  expect(key("https://everloot.app/mcp?x=1")).not.toBe(key("https://everloot.app/mcp"));
  const db = "https://everloot.app/database/items/weapons/one-handed-swords";
  expect(edgeCacheable(new Request(db))).toBe(true);
  expect(edgeCacheable(new Request(`${db}?_rsc=abc`))).toBe(false);
  expect(edgeCacheable(new Request(`${db}?slot=head&_rsc=1`))).toBe(false);
  for (const h of ["RSC", "Next-Router-State-Tree", "Next-Url"]) {
    expect(edgeCacheable(new Request(db, { headers: { [h]: "1" } })), h).toBe(false);
  }
});

test("canonicalDatabaseRequest rewrites a /database URL to the query the page reads, and leaves other routes alone", () => {
  const url = (req: Request) => new URL(req.url).href;
  const origin = new Request("https://everloot.app/database/items/weapons/two-handed-swords?slot=unique-99&x=1&utm_source=bot");
  expect(url(canonicalDatabaseRequest(origin))).toBe("https://everloot.app/database/items/weapons/two-handed-swords");
  const filtered = new Request("https://everloot.app/database/items?quality=epic&x=1&slot=chest,head");
  const rewritten = new URL(canonicalDatabaseRequest(filtered).url);
  expect(rewritten.origin + rewritten.pathname).toBe("https://everloot.app/database/items");
  expect(rewritten.searchParams.get("slot")).toBe("chest,head");
  expect(rewritten.searchParams.get("quality")).toBe("epic");
  expect([...rewritten.searchParams.keys()]).toEqual(["slot", "quality"]);
  // A 404 query is left as it is (it is never stored).
  const bad = new Request("https://everloot.app/database/items?sort=nope&x=1");
  expect(canonicalDatabaseRequest(bad)).toBe(bad);
  // /api and /mcp are untouched.
  const api = new Request("https://everloot.app/api/market/prices?house=horde&x=1");
  expect(canonicalDatabaseRequest(api)).toBe(api);
  const mcp = new Request("https://everloot.app/mcp?x=1");
  expect(canonicalDatabaseRequest(mcp)).toBe(mcp);
  const corpus = new Request("https://everloot.app/api/corpus/public?kinds=loot&x=1");
  expect(canonicalDatabaseRequest(corpus)).toBe(corpus);
});

test("a cached /database response is rendered from the canonical query, so junk never lands in the stored HTML", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  const seen: string[] = [];
  const handler = async (req: Request) => {
    seen.push(new URL(req.url).href);
    return cachedPage(`<html>canonical ${new URL(req.url).search}</html>`);
  };
  const first = await cachedResponse(new Request("https://everloot.app/database/items?slot=head&x=unique-1"), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  expect(seen).toEqual(["https://everloot.app/database/items?slot=head"]);
  expect(await first.text()).toBe("<html>canonical ?slot=head</html>");

  const second = await cachedResponse(new Request("https://everloot.app/database/items?x=unique-2&slot=head"), VERSIONS, handler, store, ctx);
  expect(second.headers.get("x-everloot-edge-cache")).toBe("HIT");
  expect(await second.text()).toBe("<html>canonical ?slot=head</html>");
  expect(seen).toHaveLength(1);

  // An unknown filter value folds onto the clean list: first miss renders it, a later unique query is a HIT.
  const clean = await cachedResponse(new Request("https://everloot.app/database/items?slot=not-a-slot&cb=99"), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  expect(seen).toEqual(["https://everloot.app/database/items?slot=head", "https://everloot.app/database/items"]);
  expect(await clean.text()).toBe("<html>canonical </html>");
  const junkOnly = await cachedResponse(new Request("https://everloot.app/database/items?quality=not-a-quality&x=zzz"), VERSIONS, handler, store, ctx);
  expect(junkOnly.headers.get("x-everloot-edge-cache")).toBe("HIT");
  expect(await junkOnly.text()).toBe("<html>canonical </html>");
  expect(seen).toHaveLength(2);
});

test("every parameter the auction pages' own links write survives the key, and a parameter no page reads does not split it", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  // ahHref only reads the slugs of the category objects.
  const href = ahHref("/tools/auctions", {
    q: "sword", house: "Horde", region: "us", ruleset: "pvp", allRealms: true,
    cls: { slug: "weapons" } as never, sub: { slug: "one-handed-swords" } as never, slot: "chest",
    quality: "epic", lvl: { min: 10, max: 20 }, moved: true, sort: { key: "market", desc: true }, page: 2,
  });
  const written = [...new URL(href, "https://everloot.app").searchParams.keys()];
  expect(written.length).toBeGreaterThan(10);
  for (const k of written) expect(AUCTION_PARAMS.has(k), k).toBe(true);
  const kept = new URL(edgeCacheKey(new Request(new URL(href, "https://everloot.app")), "v1").url).searchParams;
  expect([...kept.keys()].sort()).toEqual([...written, "__edge_version"].sort());
  // A scraper's random tag, a campaign's ref or a cache buster never mints a separate entry.
  expect(key("https://everloot.app/tools/auctions?house=horde&junk=1&ref=x&cb=2")).toBe(key("https://everloot.app/tools/auctions?house=horde"));
  expect(key("https://everloot.app/tools/auctions/forever/2589?utm_source=x&x=1")).toBe(key("https://everloot.app/tools/auctions/forever/2589"));
  // A realm item page reads the house (the page's House switch and the "Back to … prices" link), so its page number is
  // no part of the page but its house is: a Horde link never serves the Alliance price.
  expect(key("https://everloot.app/tools/auctions/forever/2589?page=2&house=horde")).toBe(key("https://everloot.app/tools/auctions/forever/2589?house=horde"));
  expect(key("https://everloot.app/tools/auctions/forever/2589?house=horde")).not.toBe(key("https://everloot.app/tools/auctions/forever/2589?house=alliance"));
  // The changes view reads only the house, so its page number is no part of the page.
  expect(key("https://everloot.app/tools/auctions/forever/changes?house=horde&page=2")).toBe(key("https://everloot.app/tools/auctions/forever/changes?house=horde"));
  // Meaningful values stay apart.
  expect(key("https://everloot.app/tools/auctions?house=horde")).not.toBe(key("https://everloot.app/tools/auctions?house=alliance"));
});

test("the one-realm hub and Show all realms never answer for each other, whichever was cached first", async () => {
  const one = "https://everloot.app/tools/auctions", all = "https://everloot.app/tools/auctions?realms=all";
  for (const order of [[one, all], [all, one]]) {
    const store = fakeStore();
    const ctx = fakeContext();
    const handler = async (req: Request) => cachedPage(`<html>${new URL(req.url).search || "one realm"}</html>`);
    const bodies = new Map<string, string>();
    for (const url of [...order, ...order]) {
      const body = await (await cachedResponse(new Request(url), VERSIONS, handler, store, ctx)).text();
      await Promise.all(ctx.waits);
      expect(bodies.get(url) ?? body).toBe(body);
      bodies.set(url, body);
    }
    expect(bodies.get(one)).toBe("<html>one realm</html>");
    expect(bodies.get(all)).toBe("<html>?realms=all</html>");
  }
});

test("a realm item page keys on the house; the cross-realm item page ignores it", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  const realmItem = (q = "") => `https://everloot.app/tools/auctions/forever/2589${q}`;
  // The page leads with one house's price and its "Back to … prices" link carries the requested house: each house is
  // its own cached page, and a URL with no house is a third.
  const horde = key(realmItem("?house=horde"));
  const alliance = key(realmItem("?house=alliance"));
  const plain = key(realmItem());
  expect(horde).not.toBe(alliance);
  expect(horde).not.toBe(plain);
  expect(alliance).not.toBe(plain);
  // The cross-realm page (/tools/auctions/item/<id>) reads no query, so a house never splits its key.
  expect(key("https://everloot.app/tools/auctions/item/2589?house=horde")).toBe(key("https://everloot.app/tools/auctions/item/2589"));
  expect(key("https://everloot.app/tools/auctions/item/2589?house=alliance")).toBe(key("https://everloot.app/tools/auctions/item/2589"));
});

test("the legacy browse redirect keys on the realm and item it reads; a plain browse URL is unchanged", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  // /tools/auctions?realm=…&item=… redirects, so it must not be served the cached all-realms browse page.
  expect(key("https://everloot.app/tools/auctions?realm=forever&item=2589")).not.toBe(key("https://everloot.app/tools/auctions"));
  expect(key("https://everloot.app/tools/auctions?realm=forever&item=2589")).not.toBe(key("https://everloot.app/tools/auctions?realm=forever"));
  // A browse URL without them is unchanged, and the redirect's own tracking tags still drop.
  expect(key("https://everloot.app/tools/auctions?house=horde")).toBe("https://everloot.app/tools/auctions?house=horde&__edge_version=v1");
  expect(key("https://everloot.app/tools/auctions?realm=forever&item=2589&utm_source=x")).toBe(key("https://everloot.app/tools/auctions?realm=forever&item=2589"));
});

test("the market price answer does not change with the order of items or the case of house, so those share a key", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  expect(key("https://everloot.app/api/market/prices?realm=Forever&items=2,1")).toBe(key("https://everloot.app/api/market/prices?realm=Forever&items=1,2"));
  expect(key("https://everloot.app/api/market/prices?realm=Forever&house=Horde")).toBe(key("https://everloot.app/api/market/prices?realm=Forever&house=horde"));
  // A repeated id selects the same rows once.
  expect(key("https://everloot.app/api/market/prices?realm=Forever&items=1,1")).toBe(key("https://everloot.app/api/market/prices?realm=Forever&items=1"));
  // The realm is echoed as asked when it is unknown, so its spelling stays part of the key.
  expect(key("https://everloot.app/api/market/prices?realm=Forever")).not.toBe(key("https://everloot.app/api/market/prices?realm=forever"));
  // Other queries keep their order and are not normalised.
  expect(key("https://everloot.app/api/ahledger/forever.pvp.horde.us?items=2,1")).toBe("https://everloot.app/api/ahledger/forever.pvp.horde.us?items=2%2C1&__edge_version=v1");
});

test("router (RSC) requests bypass the shared cache, so they never share a key with the HTML", () => {
  const u = "https://everloot.app/database/items/weapons";
  for (const h of ["RSC", "Next-Router-State-Tree", "Next-Router-Prefetch", "Next-Router-Segment-Prefetch", "Next-Url"]) {
    expect(edgeCacheable(new Request(u, { headers: { [h]: "1" } })), h).toBe(false);
  }
  expect(edgeCacheable(new Request(`${u}?_rsc=abc`))).toBe(false);
  expect(edgeCacheable(new Request(u))).toBe(true);
});

test("a name search on an item list is not cached; an empty one is", () => {
  expect(edgeCacheable(new Request("https://everloot.app/database/items?q=thrall"))).toBe(false);
  expect(edgeCacheable(new Request("https://everloot.app/database/items/weapons?q=%20sword%20"))).toBe(false);
  expect(edgeCacheable(new Request("https://everloot.app/database/items?q="))).toBe(true);
  expect(edgeCacheable(new Request("https://everloot.app/database/items?q=%20"))).toBe(true);
  expect(edgeCacheable(new Request("https://everloot.app/database/items", { headers: { cookie: "a=b" } }))).toBe(false);
});

/** A Cache API stand-in: keys are URLs, and a stored copy is cloned on the way out like the real one. */
function fakeStore() {
  const entries = new Map<string, Response>();
  return {
    entries,
    match: async (key: Request) => entries.get(key.url)?.clone(),
    put: async (key: Request, value: Response) => { entries.set(key.url, value); },
  };
}

/** Collects waitUntil work so a test waits for the store write the way the runtime would after the response. */
function fakeContext() {
  const waits: Promise<unknown>[] = [];
  return { waits, waitUntil: (p: Promise<unknown>) => { waits.push(p); } };
}

function cachedPage(body: string, extra: Record<string, string> = {}) {
  return new Response(body, { headers: { "cdn-cache-control": "max-age=60", "cache-control": "private, no-cache", "content-type": "text/html", ...extra } });
}

test("a second request is a HIT without rendering; an unrelated deploy keeps it and a content change starts a new key", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  let rendered = 0;
  const handler = async () => { rendered++; return cachedPage(`<html>Worn Shortsword ${rendered}</html>`); };
  const request = () => new Request("https://everloot.app/database/items?slot=head");
  const first = await cachedResponse(request(), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  expect(rendered).toBe(1);
  expect(await first.text()).toBe("<html>Worn Shortsword 1</html>");

  const second = await cachedResponse(request(), VERSIONS, handler, store, ctx);
  expect(rendered).toBe(1);
  expect(second.headers.get("x-everloot-edge-cache")).toBe("HIT");
  expect(second.headers.get("cache-control")).toBe("private, no-cache");
  expect(await second.text()).toBe("<html>Worn Shortsword 1</html>");

  // The same canonical content from another deploy hits; a changed data version renders and replaces the copy.
  expect((await cachedResponse(request(), { ...VERSIONS, data: "d1" }, handler, store, ctx)).headers.get("x-everloot-edge-cache")).toBe("HIT");
  const changed = await cachedResponse(request(), { ...VERSIONS, data: "d2" }, handler, store, ctx);
  expect(await changed.text()).toBe("<html>Worn Shortsword 2</html>");
  await Promise.all(ctx.waits);
  expect(store.entries.size).toBe(2);
});

test("the corpus feed reaches its route on every call and is never stored, even if an answer claims a CDN lifetime (#1919)", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  let rendered = 0;
  const handler = async () => {
    rendered++;
    return new Response(JSON.stringify({ ok: true, n: rendered }), {
      headers: { "content-type": "application/json", "cdn-cache-control": "max-age=300, stale-while-revalidate=3600" },
    });
  };
  for (let i = 1; i <= 3; i++) {
    const res = await cachedResponse(new Request("https://everloot.app/api/corpus/public?kinds=loot&limit=1"), VERSIONS, handler, store, ctx);
    await Promise.all(ctx.waits);
    expect(res.headers.get("x-everloot-edge-cache")).toBeNull();
    expect(await res.json()).toEqual({ ok: true, n: i });
  }
  expect(rendered).toBe(3);
  expect(store.entries.size).toBe(0);
});

test("a route that reads the session keeps its cookie, bypasses the cache and stores nothing", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  let rendered = 0;
  const handler = async () => { rendered++; return cachedPage("<html>public</html>"); };
  // /home reads the visitor's session cookie, so it never drops it; a protected catalog page does (its own test).
  const withCookie = () => new Request("https://everloot.app/home", { headers: { cookie: "evl_session=abc" } });
  await cachedResponse(withCookie(), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  await cachedResponse(withCookie(), VERSIONS, handler, store, ctx);
  expect(rendered).toBe(2);
  expect(store.entries.size).toBe(0);
});

test("a protected page is rendered every time and never stored, even without a cookie", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  let rendered = 0;
  const handler = async () => { rendered++; return cachedPage("<html>account</html>"); };
  await cachedResponse(new Request("https://everloot.app/account"), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  await cachedResponse(new Request("https://everloot.app/account"), VERSIONS, handler, store, ctx);
  expect(rendered).toBe(2);
  expect(store.entries.size).toBe(0);
});

test("a page that sets a cookie is served but never stored", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  let rendered = 0;
  const handler = async () => { rendered++; return cachedPage("<html>x</html>", { "set-cookie": "a=b" }); };
  await cachedResponse(new Request("https://everloot.app/database"), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  await cachedResponse(new Request("https://everloot.app/database"), VERSIONS, handler, store, ctx);
  expect(rendered).toBe(2);
  expect(store.entries.size).toBe(0);
});

test("repeated values of one parameter keep their order in the key, so a page that reads the first one never shares a key with another", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  expect(key("https://everloot.app/search?realm=a&realm=b")).not.toBe(key("https://everloot.app/search?realm=b&realm=a"));
  expect(key("https://everloot.app/search?realm=a&realm=b")).toBe("https://everloot.app/search?realm=a&realm=b&__edge_version=v1");
  // Other parameters still order by name, around the repeated one.
  expect(key("https://everloot.app/search?z=1&realm=b&a=2&realm=a")).toBe("https://everloot.app/search?a=2&realm=b&realm=a&z=1&__edge_version=v1");
  // The item lists treat a repeated name as absent, the way Next's searchParams is read, so both fold to the clean key.
  expect(key("https://everloot.app/database/items?slot=head&slot=chest")).toBe(key("https://everloot.app/database/items"));
  expect(key("https://everloot.app/database/items?slot=chest&slot=head")).toBe(key("https://everloot.app/database/items"));
  expect(key("https://everloot.app/database/items?slot=head&quality=epic&slot=chest")).toBe("https://everloot.app/database/items?quality=epic&__edge_version=v1");
});

test("an internal marker in the query, once or repeated, changes neither the key nor the version it picks", () => {
  const key = (u: string, v = "v1") => edgeCacheKey(new Request(u), v).url;
  for (const path of ["/database/items?slot=head", "/search?q=thrall", "/changes"]) {
    const plain = key(`https://everloot.app${path}`);
    const join = path.includes("?") ? "&" : "?";
    expect(key(`https://everloot.app${path}${join}__edge_build=1&__edge_build=2`), path).toBe(plain);
    expect(key(`https://everloot.app${path}${join}__edge_version=old&__edge_version=older`), path).toBe(plain);
  }
  expect(new URL(key("https://everloot.app/search?__edge_version=old", "t.new")).searchParams.getAll("__edge_version")).toEqual(["t.new"]);
});

test("the session, account and cart routes are private by route, however they are spelled", () => {
  for (const path of ["/api/auth", "/api/auth/session", "/api/auth/callback/github", "/api/me", "/api/me/keys", "/me", "/me/characters", "/sign-in", "/sign-in/", "/sign-up", "/reset-password", "/cart", "/cart/checkout", "/api/cart", "/%6De", "//me", "/Sign-In", "/api/%61uth/session", "/%E0%A4%A"]) {
    expect(isPrivatePath(path), path).toBe(true);
    expect(edgeCacheable(new Request(`https://everloot.app${path}`)), path).toBe(false);
  }
  // A longer name that only starts the same is another route.
  for (const path of ["/meet", "/menu", "/sign-in-help", "/cartography", "/api/authors", "/api/message"]) expect(isPrivatePath(path), path).toBe(false);
});

test("the Blizzard auction page never reaches the shared cache: a copy would outlive the data's 30 days", async () => {
  for (const path of ["/blizzard-auctions/2589", "/Blizzard-Auctions/2589", "/%62lizzard-auctions/2589"]) {
    expect(isPrivatePath(path), path).toBe(true);
    expect(edgeCacheable(new Request(`https://everloot.app${path}`)), path).toBe(false);
  }
  // Even were it to send an edge lifetime, the entry renders it every time and stores nothing.
  const store = { match: vi.fn(async () => undefined), put: vi.fn(async () => {}) };
  const ctx = { waitUntil: vi.fn() };
  const versions = { template: "t", data: "d", knowledge: "k", addon: "a" };
  const handler = vi.fn(async () => new Response("<p>prices</p>", { headers: { "content-type": "text/html", "cdn-cache-control": "max-age=3600" } }));
  await cachedResponse(new Request("https://everloot.app/blizzard-auctions/2589"), versions, handler, store, ctx);
  expect(handler).toHaveBeenCalledTimes(1);
  expect(store.match).not.toHaveBeenCalled();
  expect(ctx.waitUntil).not.toHaveBeenCalled();
  expect(isPrivatePath("/blizzard-auctionsx")).toBe(false);
});

test("a session or cart route is never looked up in or stored in the shared cache, even with a public-looking response and a planted copy", async () => {
  for (const path of ["/api/auth/session", "/api/me", "/me", "/sign-in", "/sign-up", "/reset-password", "/cart", "/api/cart"]) {
    const entries = new Map<string, Response>();
    const lookups: string[] = [];
    const puts: string[] = [];
    const store = {
      match: async (key: Request) => { lookups.push(key.url); return entries.get(key.url)?.clone(); },
      put: async (key: Request, value: Response) => { puts.push(key.url); entries.set(key.url, value); },
    };
    const ctx = fakeContext();
    let rendered = 0;
    const handler = async () => { rendered++; return cachedPage(`<html>${path} ${rendered}</html>`); };
    // Plant a copy under the key the route would have if it were cacheable: it must not be served.
    entries.set(edgeCacheKey(new Request(`https://everloot.app${path}`), cacheVersionFor(path, VERSIONS)).url, cachedPage("<html>planted</html>"));
    const first = await cachedResponse(new Request(`https://everloot.app${path}`), VERSIONS, handler, store, ctx);
    const second = await cachedResponse(new Request(`https://everloot.app${path}`), VERSIONS, handler, store, ctx);
    await Promise.all(ctx.waits);
    expect(await first.text(), path).toBe(`<html>${path} 1</html>`);
    expect(await second.text(), path).toBe(`<html>${path} 2</html>`);
    expect(first.headers.get("x-everloot-edge-cache"), path).toBeNull();
    expect(lookups, path).toEqual([]);
    expect(puts, path).toEqual([]);
  }
});

/**
 * Renders `path` once under `before`, then asks again under `after`: whether the second answer is the stored copy
 * (a HIT with the first body) or a fresh render. The body names its render number, so a stale copy is visible.
 */
async function answerAfterVersionChange(path: string, before: typeof VERSIONS, after: typeof VERSIONS) {
  const store = fakeStore();
  const ctx = fakeContext();
  let rendered = 0;
  const handler = async () => { rendered++; return cachedPage(`<html>render ${rendered}</html>`); };
  const url = `https://everloot.app${path}`;
  await cachedResponse(new Request(url), before, handler, store, ctx);
  await Promise.all(ctx.waits);
  const res = await cachedResponse(new Request(url), after, handler, store, ctx);
  await Promise.all(ctx.waits);
  return { body: await res.text(), hit: res.headers.get("x-everloot-edge-cache") === "HIT", rendered };
}

test("a changed template, data, knowledge or addon version misses on exactly the routes that follow it and serves the new body", async () => {
  const cases: [string, keyof typeof VERSIONS, boolean][] = [
    // Every route follows the template.
    ["/database/items?slot=head", "template", true],
    ["/search?q=thrall", "template", true],
    ["/addons/Polestar", "template", true],
    ["/about", "template", true],
    // Data, knowledge and addon pages follow their own version, and the pages that join them.
    ["/database/items?slot=head", "data", true],
    ["/database/items?slot=head", "knowledge", true],
    ["/search?q=thrall", "knowledge", true],
    ["/addons/Polestar", "addon", true],
    ["/addons/Polestar", "knowledge", true],
    ["/", "addon", true],
    ["/sitemap.xml", "addon", true],
    // Versions a route does not read leave its copy in place.
    ["/search?q=thrall", "data", false],
    ["/search?q=thrall", "addon", false],
    ["/database/items?slot=head", "addon", false],
    ["/addons/Polestar", "data", false],
    ["/about", "data", false],
    ["/about", "knowledge", false],
    ["/about", "addon", false],
  ];
  for (const [path, changed, misses] of cases) {
    const result = await answerAfterVersionChange(path, VERSIONS, { ...VERSIONS, [changed]: `${changed}-next` });
    expect(result.hit, `${path} after a ${changed} change`).toBe(!misses);
    expect(result.body, `${path} after a ${changed} change`).toBe(misses ? "<html>render 2</html>" : "<html>render 1</html>");
    expect(result.rendered, `${path} after a ${changed} change`).toBe(misses ? 2 : 1);
  }
});

test("an old approved addon page is not served once the approved source or the release behind it changes", async () => {
  // addon = the zips plus the approved source map; knowledge = kb, which holds the ecosystem registry.
  for (const changed of ["addon", "knowledge"] as const) {
    const result = await answerAfterVersionChange("/addons/Polestar", VERSIONS, { ...VERSIONS, [changed]: "approved-source-changed" });
    expect(result.body, changed).toBe("<html>render 2</html>");
  }
});

test("a missing content version disables the cache instead of sharing a made-up key", async () => {
  expect(versionsComplete(VERSIONS)).toBe(true);
  expect(versionsComplete({ ...VERSIONS, template: "" })).toBe(false);
  expect(versionsComplete({ ...VERSIONS, addon: undefined as unknown as string })).toBe(false);
  const store = fakeStore();
  const ctx = fakeContext();
  let rendered = 0;
  const handler = async () => { rendered++; return cachedPage("<html>x</html>"); };
  const incomplete = { ...VERSIONS, knowledge: "" };
  await cachedResponse(new Request("https://everloot.app/database"), incomplete, handler, store, ctx);
  await cachedResponse(new Request("https://everloot.app/database"), incomplete, handler, store, ctx);
  expect(rendered).toBe(2);
  expect(store.entries.size).toBe(0);
});

test("search and the suggest boxes share one cache key for a query however it is cased or padded", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  for (const path of ["/api/suggest", "/search/suggest", "/search"]) {
    expect(key(`https://everloot.app${path}?q=Thunder`), path).toBe(key(`https://everloot.app${path}?q=thunder%20`));
    expect(key(`https://everloot.app${path}?q=thunder`), path).not.toBe(key(`https://everloot.app${path}?q=thunderfury`));
  }
  expect(key("https://everloot.app/search?q=%20Thrall&in=npc")).toBe("https://everloot.app/search?in=npc&q=thrall&__edge_version=v1");
  // Other pages keep their text as sent.
  expect(key("https://everloot.app/database/npcs?q=Thunder")).not.toBe(key("https://everloot.app/database/npcs?q=thunder"));
});

test.each(["/card/item/2589", "/card/spell/10", "/card/vendor/3934", "/database/card/item/2589"])("the hover card %s is cached for every visitor: its credentials never reach the handler or key", async (cardPath) => {
  const store = fakeStore();
  const ctx = fakeContext();
  const seen: (string | null)[] = [];
  let rendered = 0;
  const handler = async (r: Request) => {
    rendered++;
    seen.push(r.headers.get("cookie") ?? r.headers.get("authorization"));
    return Response.json({ ok: true, n: rendered }, { headers: { "cache-control": "public, max-age=300", "cdn-cache-control": "max-age=3600" } });
  };
  const signedIn = () => new Request(`https://everloot.app${cardPath}`, { headers: { cookie: "__Secure-everloot.session_token=abc; cf_clearance=x", "x-everloot-check": "s" } });
  await cachedResponse(signedIn(), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  const anonymous = await cachedResponse(new Request(`https://everloot.app${cardPath}`), VERSIONS, handler, store, ctx);
  const again = await cachedResponse(new Request(`https://everloot.app${cardPath}`, { headers: { authorization: "Bearer t" } }), VERSIONS, handler, store, ctx);
  expect(rendered).toBe(1);
  expect(seen).toEqual([null]);
  expect(anonymous.headers.get("x-everloot-edge-cache")).toBe("HIT");
  expect(again.headers.get("x-everloot-edge-cache")).toBe("HIT");
  expect(await again.json()).toEqual({ ok: true, n: 1 });
  expect(again.headers.get("cache-control")).toBe("public, max-age=300");
  expect([...store.entries.keys()]).toEqual([`https://everloot.app${cardPath}?__edge_version=${version(cardPath)}`]);
});

test("a catalog page with a session cookie is rendered once and its anonymous twin reads that copy", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  const seen: (string | null)[] = [];
  let rendered = 0;
  const handler = async (r: Request) => {
    rendered++;
    seen.push(r.headers.get("cookie") ?? r.headers.get("authorization"));
    return new Response("<html>Worn Shortsword</html>", { headers: { "content-type": "text/html", "cdn-cache-control": "max-age=3600", "cache-control": "private, no-cache" } });
  };
  const signedIn = () => new Request("https://everloot.app/database/items?slot=head", { headers: { cookie: "__Secure-everloot.session_token=abc; cf_clearance=x" } });
  const first = await cachedResponse(signedIn(), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  const second = await cachedResponse(signedIn(), VERSIONS, handler, store, ctx);
  expect(rendered).toBe(1);
  expect(seen).toEqual([null]);
  expect(await first.text()).toBe("<html>Worn Shortsword</html>");
  expect(second.headers.get("x-everloot-edge-cache")).toBe("HIT");
  expect(second.headers.get("cache-control")).toBe("private, no-cache");
  expect(store.entries.size).toBe(1);
});

test.each(["/card/spell", "/card/vendor"])("only the exact %s card path drops credentials", (type) => {
  for (const path of [`${type}/10/extra`, `${type}/010`, `${type}/10/`, `${type}-private/10`, `${type}/me`, "/card/unknown/10", "/cards/item/10"]) {
    const req = new Request(`https://everloot.app${path}`, { headers: { cookie: "session=private", authorization: "Bearer private" } });
    expect(withoutCredentials(req)).toBe(req);
    expect(edgeCacheable(req)).toBe(false);
  }
});

test("the database tree is public, so every path under it drops credentials, a legacy card spelling included", () => {
  for (const path of ["/database/card/spell/10", "/database/card/spell/10/extra", "/database/card/spell/010"]) {
    const req = new Request(`https://everloot.app${path}`, { headers: { cookie: "session=private", authorization: "Bearer private" } });
    const prepared = withoutCredentials(req);
    expect(prepared.headers.has("cookie"), path).toBe(false);
    expect(prepared.headers.has("authorization"), path).toBe(false);
    expect(edgeCacheable(prepared), path).toBe(true);
  }
});

test("an approved screenshot's file drops credentials, so signed-in visitors share the edge copy; its other routes keep them", () => {
  const cookie = { cookie: "a=1" };
  const file = withoutCredentials(new Request("https://everloot.app/screenshots/file/0b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e11", { headers: cookie }));
  expect(file.headers.has("cookie")).toBe(false);
  expect(edgeCacheable(file)).toBe(true);
  for (const url of [
    "https://everloot.app/screenshots/review/0b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e11", "https://everloot.app/screenshots/mine?type=item&id=1",
    "https://everloot.app/screenshots/file/0B6F1C1E-3F43-4A4E-9A51-3D2A1F0C9E11", "https://everloot.app/screenshots/file/x/../../mine",
    "https://everloot.app/screenshots/file/0b6f1c1e-3f43-4a4e-9a51-3d2a1f0c9e11/extra",
  ]) {
    const req = new Request(url, { headers: cookie });
    expect(withoutCredentials(req), url).toBe(req);
  }
});

test("a public catalog page drops credentials, so a signed-in visitor or one Cloudflare cleared reads the shared copy", () => {
  const cookie = { cookie: "__Secure-everloot.session_token=abc; cf_clearance=x" };
  for (const url of [
    "https://everloot.app/database", "https://everloot.app/database/items", "https://everloot.app/database/items/2589",
    "https://everloot.app/database/npcs/448", "https://everloot.app/census", "https://everloot.app/map", "https://everloot.app/map/kalimdor",
    "https://everloot.app/changes", "https://everloot.app/search", "https://everloot.app/search/suggest?q=thrall",
    "https://everloot.app/tools/professions/alchemy", "https://everloot.app/tools/bags", "https://everloot.app/tools/disenchanting",
    "https://everloot.app/tools/farming-routes",
  ]) {
    const req = new Request(url, { headers: cookie });
    const prepared = withoutCredentials(req);
    expect(prepared.headers.has("cookie"), url).toBe(false);
    expect(prepared.url, url).toBe(req.url);
    expect(edgeCacheable(prepared), url).toBe(true);
  }
});

test("a route that reads a session, one install or a rate-limited lookup keeps its credentials and bypasses the cache", () => {
  const cookie = { cookie: "a=1" };
  for (const url of [
    "https://everloot.app/me", "https://everloot.app/account", "https://everloot.app/chat/abc", "https://everloot.app/home",
    "https://everloot.app/search/people", "https://everloot.app/search/people?q=thrall",
    "https://everloot.app/tools/collections", "https://everloot.app/tools/gold-ledger", "https://everloot.app/tools/alts",
    // A protected page inside the public catalog or auction tree keeps its credentials even though its siblings drop theirs.
    "https://everloot.app/tools/bags/value", "https://everloot.app/tools/auctions/activity",
    "https://everloot.app/blizzard-auctions", "https://everloot.app/players/opt-out", "https://everloot.app/guilds/hide",
    "https://everloot.app/card/item/2589/extra", "https://everloot.app/%63ard/item/2589", "https://everloot.app/card/item/02589",
  ]) {
    const req = new Request(url, { headers: cookie });
    expect(withoutCredentials(req), url).toBe(req);
    expect(edgeCacheable(withoutCredentials(req)), url).toBe(false);
  }
  // A protected page inside the catalog or auction tree keeps its cookie (so its handler can read it) and never
  // reaches the shared cache (isPrivatePath refuses it by route).
  for (const path of ["/tools/auctions/activity", "/tools/bags/value"]) {
    expect(withoutCredentials(new Request(`https://everloot.app${path}`, { headers: cookie })).headers.get("cookie"), path).toBe("a=1");
  }
  // A POST is never treated as a page, even on a route whose GET drops credentials.
  const post = new Request("https://everloot.app/card/item/2589", { method: "POST", headers: cookie });
  expect(withoutCredentials(post)).toBe(post);
  const card = withoutCredentials(new Request("https://everloot.app/card/npc/448?utm_source=x", { headers: { ...cookie, accept: "application/json" } }));
  expect(card.headers.has("cookie")).toBe(false);
  expect(card.headers.get("accept")).toBe("application/json");
  expect(card.url).toBe("https://everloot.app/card/npc/448?utm_source=x");
  expect(edgeCacheable(card)).toBe(true);
});

test.each([
  "/tools/auctions",
  "/tools/auctions/camwow-us1-realm-4-pvp",
  "/tools/auctions/camwow-us1-realm-4-pvp/2589",
  "/tools/auctions/item/2589",
  "/tools/auctions/camwow-us1-realm-4-pvp/changes",
  "/tools/auctions/report",
  "/tools/auctions/report/2026-11-17",
  "/tools/auctions/report/feed.xml",
  "/tools/auctions/report/2026-11-17/card.png",
])("the public auction page %s drops credentials: a signed-in visitor reads the shared copy", (path) => {
  const req = new Request(`https://everloot.app${path}?house=horde`, { headers: { cookie: "__Secure-everloot.session_token=abc; cf_clearance=x", authorization: "Bearer t" } });
  const prepared = withoutCredentials(req);
  expect(prepared.headers.has("cookie")).toBe(false);
  expect(prepared.headers.has("authorization")).toBe(false);
  expect(prepared.url).toBe(req.url);
  expect(edgeCacheable(prepared)).toBe(true);
});

test.each([
  // Pages that read a cookie, a session or one install's data, or are private.
  "/tools/collections", "/tools/gold-ledger", "/tools/alts", "/blizzard-auctions", "/me",
  // Spellings the auction pages redirect or refuse: they keep their credentials and bypass the cache.
  "/tools/auctions/", "/tools/auctions/CamWow-US1", "/tools/auctions/realm/02589", "/tools/auctions/realm/2589/extra", "/tools/auctionsx",
  "/tools/auctions/CamWow-US1/changes", "/tools/auctions/realm/changes/extra", "/tools/auctions/report/changes",
])("%s keeps its credentials and bypasses the shared cache", (path) => {
  const req = new Request(`https://everloot.app${path}`, { headers: { cookie: "session=private" } });
  expect(withoutCredentials(req)).toBe(req);
  expect(edgeCacheable(withoutCredentials(req))).toBe(false);
});

test("the gold ledger bypasses the shared cache before looking up a session", () => {
  expect(edgeCacheable(new Request("https://everloot.app/tools/gold-ledger"))).toBe(false);
});

test("the edge-check header the deploy warm-up and audits send changes neither whether a page is cached nor its key", () => {
  const plain = new Request("https://everloot.app/database/card/item/2589");
  const checked = new Request("https://everloot.app/database/card/item/2589", { headers: { "x-everloot-check": "s3cret", "user-agent": "everloot-deploy-warm" } });
  expect(edgeCacheable(checked)).toBe(true);
  expect(edgeCacheKey(checked, "v").url).toBe(edgeCacheKey(plain, "v").url);
});

test("HEAD uses a cached GET's status and headers without rendering or returning its body", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  let rendered = 0;
  const handler = async () => { rendered++; return cachedPage("<html>auction prices</html>", { "x-page": "auctions" }); };
  const url = "https://everloot.app/tools/auctions/item?id=2589";
  const get = await cachedResponse(new Request(url), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  const head = await cachedResponse(new Request(url, { method: "HEAD" }), VERSIONS, handler, store, ctx);
  expect(rendered).toBe(1);
  expect(head.status).toBe(get.status);
  expect(head.headers.get("x-page")).toBe(get.headers.get("x-page"));
  expect(head.headers.get("cache-control")).toBe(get.headers.get("cache-control"));
  expect(head.headers.get("x-everloot-edge-cache")).toBe("HIT");
  expect(head.body).toBeNull();
  expect(await head.text()).toBe("");
});

test("a HEAD miss renders GET once and stores the complete GET for the next visitor", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  const seen: string[] = [];
  const handler = async (req: Request) => { seen.push(req.method); return cachedPage("<html>auction prices</html>", { "x-page": "auctions" }); };
  const url = "https://everloot.app/database/zones/12";
  const head = await cachedResponse(new Request(url, { method: "HEAD" }), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  expect(seen).toEqual(["GET"]);
  expect(head.status).toBe(200);
  expect(head.headers.get("x-page")).toBe("auctions");
  expect(head.body).toBeNull();
  const get = await cachedResponse(new Request(url), VERSIONS, handler, store, ctx);
  expect(seen).toEqual(["GET"]);
  expect(await get.text()).toBe("<html>auction prices</html>");
  expect(get.headers.get("x-everloot-edge-cache")).toBe("HIT");
});

test("HEAD preserves every cache refusal and passes the original request to the handler", async () => {
  const cases: [string, Record<string, string>, Partial<typeof VERSIONS>][] = [
    ["/account", {}, {}], ["/me", {}, {}],
    ["/tools/auctions/item", { cookie: "session=private" }, {}],
    ["/card/item/2589", { cookie: "session=private" }, {}],
    ["/tools/auctions/item", { authorization: "Bearer private" }, {}],
    ["/tools/auctions/item", { range: "bytes=0-10" }, {}],
    ["/tools/auctions/item", { rsc: "1" }, {}],
    ["/tools/auctions/item?_rsc=1", {}, {}],
    ["/database/items?q=sword", {}, {}],
    ["/tools/auctions/item", {}, { template: "" }],
  ];
  for (const [path, headers, versions] of cases) {
    const request = new Request(`https://everloot.app${path}`, { method: "HEAD", headers });
    const store = { match: async () => { throw new Error("private cache lookup"); }, put: async () => { throw new Error("private cache write"); } };
    const ctx = fakeContext();
    const response = await cachedResponse(request, { ...VERSIONS, ...versions }, async (req) => {
      expect(req).toBe(request);
      return new Response(null, { headers: { "cdn-cache-control": "max-age=60" } });
    }, store, ctx);
    expect(response.body).toBeNull();
    expect(ctx.waits).toHaveLength(0);
  }
});


test("a public catalog page drops an analytics-only cookie too, so a consent tag cannot bypass the shared copy", () => {
  for (const cookie of ["_ga=analytics", "cf_clearance=challenge", "evl_session=private"]) {
    const request = new Request("https://everloot.app/database/npcs/721", { headers: { cookie } });
    const prepared = withoutCredentials(request);
    expect(prepared.headers.has("cookie"), cookie).toBe(false);
    expect(edgeCacheable(prepared), cookie).toBe(true);
  }
  // The routes that read a session keep their credentials, an analytics cookie included.
  const chat = new Request("https://everloot.app/chat/abc", { headers: { cookie: "_ga=analytics" } });
  expect(withoutCredentials(chat).headers.get("cookie")).toBe("_ga=analytics");
});

test("a HEAD for an Auction House page with no stored copy is answered without rendering", async () => {
  for (const path of [
    "/tools/auctions", "/tools/auctions/camwow-us1-realm-4-pvp", "/tools/auctions/camwow-us1-realm-4-pvp/2589",
    "/tools/auctions/item/2589", "/tools/auctions/camwow-us1-realm-4-pvp/2589?utm_source=x", "/tools/auctions/camwow-us1-realm-4-pvp?fbclid=1",
    "/tools/auctions/camwow-us1-realm-4-pvp/2589?anything=1",
  ]) {
    const handler = vi.fn(async () => cachedPage("<html>slow</html>"));
    const res = await cachedResponse(new Request(`https://everloot.app${path}`, { method: "HEAD" }), VERSIONS, handler, fakeStore(), fakeContext());
    expect(handler, path).not.toHaveBeenCalled();
    expect(res.status, path).toBe(200);
    expect(res.body, path).toBeNull();
    expect(res.headers.get("cache-control"), path).toBe("private, no-store");
  }
});

test("a HEAD with a stored copy still answers from it, and a GET is never answered without rendering", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  const handler = vi.fn(async () => cachedPage("<html>auction prices</html>", { "x-page": "auctions" }));
  const url = "https://everloot.app/tools/auctions/camwow-us1-realm-4-pvp";
  await cachedResponse(new Request(url), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  const head = await cachedResponse(new Request(url, { method: "HEAD" }), VERSIONS, handler, store, ctx);
  expect(handler).toHaveBeenCalledTimes(1);
  expect(head.headers.get("x-page")).toBe("auctions");
  expect(head.headers.get("x-everloot-edge-cache")).toBe("HIT");
  const other = await cachedResponse(new Request("https://everloot.app/tools/auctions/item/2589"), VERSIONS, handler, fakeStore(), fakeContext());
  expect(handler).toHaveBeenCalledTimes(2);
  expect(await other.text()).toBe("<html>auction prices</html>");
});

test("a HEAD the pages would redirect, answer 404 or filter goes to the page; so does Next's own revalidation", async () => {
  for (const path of [
    "/tools/auctions/CamWoW-US1", "/tools/auctions/camwow%20us1", "/tools/auctions/-camwow", "/tools/auctions/camwow/", "/tools/auctions/",
    "/tools/auctions/camwow/0", "/tools/auctions/camwow/012", "/tools/auctions/camwow/12345678901", "/tools/auctions/camwow/abc", "/tools/auctions/camwow/2589/",
    "/tools/auctions?realm=camwow", "/tools/auctions?q=sword", "/tools/auctions/camwow?page=2", "/tools/auctions/a/b/1", "/tools/auctionsx",
    `/tools/auctions/${"a".repeat(41)}`, "/tools/auctions/%E0%A4%A",
    "/tools/auctions/report", "/tools/auctions/report/2026-11-15", "/tools/auctions/report/123",
  ]) {
    const handler = vi.fn(async () => cachedPage("<html></html>"));
    await cachedResponse(new Request(`https://everloot.app${path}`, { method: "HEAD" }), VERSIONS, handler, fakeStore(), fakeContext());
    expect(handler, path).toHaveBeenCalledTimes(1);
  }
  for (const header of ["x-prerender-revalidate", "x-isr"]) {
    const handler = vi.fn(async () => cachedPage("<html></html>"));
    await cachedResponse(new Request("https://everloot.app/tools/auctions/camwow/2589", { method: "HEAD", headers: { [header]: "1" } }), VERSIONS, handler, fakeStore(), fakeContext());
    expect(handler, header).toHaveBeenCalledTimes(1);
  }
});

test("the light HEAD says 200 only for URLs the pages' own validators accept without a redirect", () => {
  const paths = [
    "/tools/auctions/camwow-us1-realm-4-pvp/2589", "/tools/auctions/CamWoW/2589", "/tools/auctions/camwow/02589", "/tools/auctions/camwow/0",
    "/tools/auctions/item/99", "/tools/auctions/-x/5", "/tools/auctions/ñandú-1/5", "/tools/auctions/a%20b/5", "/tools/auctions/a--b/5",
    `/tools/auctions/${"a".repeat(40)}/5`, `/tools/auctions/${"a".repeat(41)}/5`, "/tools/auctions/camwow/4294967296", "/tools/auctions/camwow/12345678901",
  ];
  for (const path of paths) {
    const [, , , realm, id] = path.split("/");
    // What app/tools/auctions/[realm]/[itemId]/page.tsx does before it reads any data.
    const slug = slugParam(realm);
    const itemId = itemIdParam(id);
    const decoded = (() => { try { return decodeURIComponent(realm); } catch { return null; } })();
    const pageAnswers200 = Boolean(slug && itemId && String(itemId) === id && decoded === slug);
    const light = lightHead(new Request(`https://everloot.app${path}`, { method: "HEAD" }));
    expect(light !== null, path).toBe(pageAnswers200);
  }
});

test("a profession page keeps one copy per recipe page and filter: order and tracking tags do not split it, a cookie shares it", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  let rendered = 0;
  const handler = async (req: Request) => { rendered++; return cachedPage(`<html>${new URL(req.url).search}</html>`); };
  const get = async (url: string, headers: Record<string, string> = {}) => {
    const res = await cachedResponse(new Request(`https://everloot.app${url}`, { headers }), VERSIONS, handler, store, ctx);
    await Promise.all(ctx.waits);
    return res;
  };
  await get("/tools/professions/alchemy?page=2&size=100&q=potion&min=1&max=75");
  expect(rendered).toBe(1);
  expect((await get("/tools/professions/alchemy?max=75&min=1&q=potion&size=100&page=2&utm_source=x")).headers.get("x-everloot-edge-cache")).toBe("HIT");
  expect(rendered).toBe(1);
  // Another page, size or range is another page of rows, so another copy.
  for (const url of ["/tools/professions/alchemy?page=3&size=100&q=potion&min=1&max=75", "/tools/professions/alchemy?page=2&size=50&q=potion&min=1&max=75", "/tools/professions/alchemy?page=2&size=100&q=potion&min=76&max=150"]) {
    expect((await get(url)).headers.get("x-everloot-edge-cache"), url).toBeNull();
  }
  expect(rendered).toBe(4);
  const entries = store.entries.size;
  const withCookie = await get("/tools/professions/alchemy?page=2&size=100&q=potion&min=1&max=75", { cookie: "everloot.session_token=abc" });
  expect(withCookie.headers.get("x-everloot-edge-cache")).toBe("HIT");
  expect(rendered).toBe(4);
  expect(store.entries.size).toBe(entries);
});

/* ---------- #1832: the Armory guild and character pages ---------- */

const ARMORY = "https://everloot.app";
const GUILD = "/armory/us/guilds/star-watch";
const CHARACTER = "/armory/us/ember-vale";

/** A cached-page handler that records every request it renders, and a page lifetime like the armory row's. */
function armoryHarness(
  checkedAt: { value: string | null | Error } = { value: "2026-12-07T10:00:00+00:00" },
  revision: { value: string | null | Error } = { value: "41" },
) {
  const store = fakeStore();
  const ctx = fakeContext();
  const seen: Request[] = [];
  let body = (req: Request) => `<html>${new URL(req.url).pathname}${new URL(req.url).search} #${seen.length}</html>`;
  const handler = async (req: Request) => {
    seen.push(req);
    return cachedPage(body(req), { "cdn-cache-control": "max-age=3600" });
  };
  const lookups = {
    characterCheckedAt: vi.fn(async () => {
      if (checkedAt.value instanceof Error) throw checkedAt.value;
      return checkedAt.value;
    }),
    hideRevision: vi.fn(async () => {
      if (revision.value instanceof Error) throw revision.value;
      return revision.value;
    }),
  };
  const get = async (path: string, init: RequestInit = {}) => {
    const res = await cachedResponse(new Request(`${ARMORY}${path}`, init), VERSIONS, handler, store, ctx, lookups);
    await Promise.all(ctx.waits);
    return res;
  };
  return { store, seen, lookups, get, checkedAt, revision, setBody: (fn: typeof body) => { body = fn; } };
}

const hit = (res: Response) => res.headers.get("x-everloot-edge-cache") === "HIT";

test("#1832 AC-1: a repeated anonymous guild view is a HIT without calling the page", async () => {
  const h = armoryHarness();
  expect(hit(await h.get(`${GUILD}?class=mage&level=60&active=7d`))).toBe(false);
  expect(h.seen).toHaveLength(1);
  const second = await h.get(`${GUILD}?class=mage&level=60&active=7d`);
  expect(hit(second)).toBe(true);
  expect(h.seen).toHaveLength(1);
  expect(await second.text()).toContain("star-watch");
});

test("#1832 AC-2: junk, order, case and the default view written out share one guild key; other views do not", () => {
  const key = (q: string) => edgeCacheKey(canonicalArmoryRequest(new Request(`${ARMORY}${GUILD}${q}`)), "v1").url;
  const plain = key("");
  for (const q of ["?x=1", "?utm_source=x&zz=1", "?sort=rank&dir=asc&p=1", "?sort=rank", "?class=paladinx", "?class=", "?level=61", "?active=never", "?p=0", "?p=abc", "?dir=sideways"]) {
    expect(key(q), q).toBe(plain);
  }
  const mage60 = key("?class=mage&level=60&active=7d");
  for (const q of ["?active=7d&level=60&class=mage", "?class=MAGE&level=60&active=7d&utm_source=x&zz=1", "?level=60&class=Mage&active=7d&sort=rank&dir=asc&p=1"]) {
    expect(key(q), q).toBe(mage60);
  }
  // An unknown class renders the whole roster, so it shares the whole roster's key.
  expect(key("?class=deathknight&level=60&active=7d")).toBe(key("?level=60&active=7d"));
  // Different views get different keys.
  const views = ["", "?class=mage", "?class=priest", "?level=60", "?level=below-60", "?active=30d", "?sort=level", "?sort=level&dir=asc", "?sort=name&dir=desc", "?p=2", "?p=3", "?class=mage&p=2"];
  expect(new Set(views.map(key)).size).toBe(views.length);
  // The sort's own first direction is the same view as writing it out.
  expect(key("?sort=level")).toBe(key("?sort=level&dir=desc"));
});

test("#1832 AC-2: the guild page renders from the canonical query, so stored HTML never echoes junk", async () => {
  const h = armoryHarness();
  await h.get(`${GUILD}?zz=<script>&class=MAGE&utm_source=x&sort=rank&dir=asc`);
  expect(new URL(h.seen[0]!.url).search).toBe("?class=mage");
  const [stored] = [...h.store.entries.values()];
  expect(await stored!.clone().text()).not.toContain("zz");
  // The character page reads no query: it renders the bare address.
  await h.get(`${CHARACTER}?x=1&utm_source=y`);
  expect(new URL(h.seen[1]!.url).search).toBe("");
});

test("#1832 AC-3: a character page is a HIT while checked_at is unchanged and a MISS showing the new read after it changes", async () => {
  const h = armoryHarness();
  h.setBody(() => `<html>Last read ${String(h.checkedAt.value)}</html>`);
  await h.get(CHARACTER);
  const again = await h.get(`${CHARACTER}?junk=1`);
  expect(hit(again)).toBe(true);
  expect(h.seen).toHaveLength(1);
  // One small lookup per request, never a render, decides the key.
  expect(h.lookups.characterCheckedAt).toHaveBeenCalledTimes(2);
  expect(h.lookups.characterCheckedAt).toHaveBeenLastCalledWith("us", "ember-vale");
  // A crawl saves a newer read: the next view renders it, and the one after is a HIT again.
  h.checkedAt.value = "2026-12-07T12:00:00+00:00";
  const fresh = await h.get(CHARACTER);
  expect(hit(fresh)).toBe(false);
  expect(await fresh.text()).toBe("<html>Last read 2026-12-07T12:00:00+00:00</html>");
  expect(hit(await h.get(CHARACTER))).toBe(true);
  expect(h.seen).toHaveLength(2);
});

test("#1832 AC-3a: a character not stored yet, hidden, or unreadable is rendered every time and never stored", async () => {
  const h = armoryHarness({ value: null });
  // Not stored yet (or hidden): the page answers 404 itself; nothing is looked up in or stored in the cache.
  await h.get(CHARACTER);
  await h.get(CHARACTER);
  expect(h.seen).toHaveLength(2);
  expect(h.store.entries.size).toBe(0);
  // Storage does not answer the lookup: rendered as before, never stored.
  h.checkedAt.value = new Error("timeout");
  await h.get(CHARACTER);
  expect(h.seen).toHaveLength(3);
  expect(h.store.entries.size).toBe(0);
  // The first crawl stores the character: the very next view renders the profile, with no stale copy in between.
  h.checkedAt.value = "2026-12-07T13:00:00+00:00";
  h.setBody(() => "<html>Ember Vale profile</html>");
  const first = await h.get(CHARACTER);
  expect(hit(first)).toBe(false);
  expect(await first.text()).toBe("<html>Ember Vale profile</html>");
  expect(hit(await h.get(CHARACTER))).toBe(true);
});

test("#1832 AC-3a: without a lookup (storage not configured) a character page is never cached", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  let rendered = 0;
  const handler = async () => { rendered++; return cachedPage("<html>c</html>", { "cdn-cache-control": "max-age=3600" }); };
  await cachedResponse(new Request(`${ARMORY}${CHARACTER}`), VERSIONS, handler, store, ctx);
  await cachedResponse(new Request(`${ARMORY}${CHARACTER}`), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  expect(rendered).toBe(2);
  expect(store.entries.size).toBe(0);
});

test("#1832 AC-4: a hide raises the revision, so the next anonymous guild view is a MISS without the hidden member", async () => {
  const h = armoryHarness();
  const roster = ["Ember Vale", "Star Fall", "Ash Wren"];
  h.setBody(() => `<html>Roster: ${roster.join(", ")}</html>`);
  await h.get(GUILD);
  expect(hit(await h.get(GUILD))).toBe(true);
  expect(h.seen).toHaveLength(1);
  // One small lookup per guild request decides the key; the character lookup is never made for a guild page.
  expect(h.lookups.hideRevision).toHaveBeenCalledTimes(2);
  expect(h.lookups.characterCheckedAt).not.toHaveBeenCalled();
  const before = [...h.store.entries.keys()];
  // Star Fall is hidden: armory_hide stores the hide and raises the guild-directory revision in one transaction.
  roster.splice(1, 1);
  h.revision.value = "42";
  const after = await h.get(GUILD);
  expect(hit(after)).toBe(false);
  expect(await after.text()).toBe("<html>Roster: Ember Vale, Ash Wren</html>");
  expect(h.seen).toHaveLength(2);
  // The new copy sits under a new key; the old one is never read again.
  const added = [...h.store.entries.keys()].filter((k) => !before.includes(k));
  expect(added).toHaveLength(1);
  expect(added[0]).not.toBe(before[0]);
  const again = await h.get(GUILD);
  expect(hit(again)).toBe(true);
  expect(await again.text()).not.toContain("Star Fall");
  // The character page's key does not read the guild revision.
  await h.get(CHARACTER);
  expect(h.lookups.hideRevision).toHaveBeenCalledTimes(4);
});

test("#1832 AC-4: a guild revision lookup that fails, times out or finds no row renders the page and never stores it", async () => {
  for (const value of [new Error("timeout"), new Error("Armory storage unavailable"), null]) {
    const h = armoryHarness(undefined, { value });
    await h.get(GUILD);
    const second = await h.get(GUILD);
    expect(hit(second), String(value)).toBe(false);
    expect(h.seen, String(value)).toHaveLength(2);
    expect(h.store.entries.size, String(value)).toBe(0);
  }
  // Without a lookup (storage not configured) a guild page is never cached either.
  const store = fakeStore();
  const ctx = fakeContext();
  let rendered = 0;
  const handler = async () => { rendered++; return cachedPage("<html>g</html>", { "cdn-cache-control": "max-age=3600" }); };
  await cachedResponse(new Request(`${ARMORY}${GUILD}`), VERSIONS, handler, store, ctx, { characterCheckedAt: async () => "x" });
  await cachedResponse(new Request(`${ARMORY}${GUILD}`), VERSIONS, handler, store, ctx, { characterCheckedAt: async () => "x" });
  await Promise.all(ctx.waits);
  expect(rendered).toBe(2);
  expect(store.entries.size).toBe(0);
});

test("#1832 AC-3a: a 404 or an 'unavailable' Armory page is never stored, not even for the degraded minute", async () => {
  for (const path of [GUILD, CHARACTER]) {
    const h = armoryHarness();
    h.setBody(() => `<html><meta name="everloot-degraded" content="1"/>Armory storage could not be reached</html>`);
    await h.get(path);
    await h.get(path);
    expect(h.seen, path).toHaveLength(2);
    expect(h.store.entries.size, path).toBe(0);
  }
  const store = fakeStore();
  const ctx = fakeContext();
  const handler = async () => new Response("<html>Page not found</html>", { status: 404, headers: { "content-type": "text/html", "cdn-cache-control": "max-age=3600" } });
  await cachedResponse(new Request(`${ARMORY}${GUILD}`), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  expect(store.entries.size).toBe(0);
});

test("#1832 AC-3b and AC-4: the refresh POST and its ?refresh= status are never looked up or stored; a refresh that queues nothing leaves the copy", async () => {
  const h = armoryHarness();
  await h.get(CHARACTER);
  const stored = h.store.entries.size;
  for (const status of ["queued", "cooldown", "queued-already", "unavailable", "limit"]) {
    const res = await h.get(`${CHARACTER}?refresh=${status}`);
    expect(hit(res), status).toBe(false);
    expect(new URL(h.seen.at(-1)!.url).searchParams.get("refresh"), status).toBe(status);
  }
  const post = await h.get(`${CHARACTER}/refresh`, { method: "POST" });
  expect(hit(post)).toBe(false);
  expect(h.store.entries.size).toBe(stored);
  // checked_at did not change (the refresh only queues), so the plain view is still the stored copy.
  expect(hit(await h.get(CHARACTER))).toBe(true);
});

test("#1832 AC-4: edit, submit, hide, compare, POST, RSC and prefetch requests are never looked up or stored", async () => {
  const h = armoryHarness();
  const paths = [
    `${GUILD}/edit`, "/armory/submit", "/armory/submit/send", "/armory/guilds/submit", "/armory/guilds/submit/send",
    "/armory/hide", "/armory/hide/send", "/armory/compare", "/armory/compare?a=us/ember-vale&b=eu/star-fall", `${CHARACTER}/refresh`,
  ];
  for (const path of paths) {
    expect(edgeCacheable(new Request(`${ARMORY}${path}`)), path).toBe(false);
    await h.get(path);
    await h.get(path);
  }
  const requests: [string, RequestInit][] = [
    [GUILD, { method: "POST" }], [CHARACTER, { method: "POST", headers: { "next-action": "abc" } }],
    [GUILD, { headers: { rsc: "1" } }], [`${GUILD}?_rsc=abc`, {}], [CHARACTER, { headers: { "next-router-prefetch": "1" } }],
    [CHARACTER, { headers: { "next-url": "/armory" } }], [GUILD, { headers: { "sec-fetch-dest": "empty" } }],
    [CHARACTER, { headers: { "sec-purpose": "prefetch" } }], [GUILD, { headers: { purpose: "prefetch" } }],
  ];
  for (const [path, init] of requests) {
    await h.get(path, init);
    await h.get(path, init);
  }
  expect(h.seen).toHaveLength((paths.length + requests.length) * 2);
  expect(h.store.entries.size).toBe(0);
  // A page load says so, or says nothing (curl): those are cached.
  expect(edgeCacheable(new Request(`${ARMORY}${GUILD}`, { headers: { "sec-fetch-dest": "document" } }))).toBe(true);
  expect(edgeCacheable(new Request(`${ARMORY}${GUILD}`))).toBe(true);
});

test("#1832 AC-4: the character page drops any Cookie or Authorization; the guild page only when it carries no session", () => {
  for (const headers of [{ cookie: "cf_clearance=abc" }, { cookie: "everloot.session_token=abc; cf_clearance=x" }, { authorization: "Bearer t" }] as Record<string, string>[]) {
    const req = withoutCredentials(new Request(`${ARMORY}${CHARACTER}`, { headers }));
    expect(req.headers.has("cookie") || req.headers.has("authorization"), JSON.stringify(headers)).toBe(false);
    expect(edgeCacheable(req)).toBe(true);
  }
  // A visitor Cloudflare cleared, or one with a consent cookie, reads the shared guild copy.
  for (const cookie of ["cf_clearance=abc", "cf_clearance=abc; everloot_consent=1", "everloot.session_token=", "everloot_session="]) {
    const req = withoutCredentials(new Request(`${ARMORY}${GUILD}`, { headers: { cookie } }));
    expect(req.headers.has("cookie"), cookie).toBe(false);
    expect(edgeCacheable(req), cookie).toBe(true);
  }
  // A signed-in visitor sees the claim/edit link, so their guild page keeps its credentials and is never shared.
  for (const headers of [
    { cookie: "cf_clearance=x; everloot.session_token=abc" }, { cookie: "__Secure-everloot.session_token=abc" },
    { cookie: "everloot_session=abc" }, { authorization: "Bearer t" },
  ] as Record<string, string>[]) {
    const original = new Request(`${ARMORY}${GUILD}`, { headers });
    expect(withoutCredentials(original), JSON.stringify(headers)).toBe(original);
    expect(edgeCacheable(original), JSON.stringify(headers)).toBe(false);
  }
});

test("#1832 AC-4: a guild page with a session cookie is rendered with it every time; its anonymous twin shares one copy", async () => {
  const h = armoryHarness();
  await h.get(GUILD, { headers: { cookie: "cf_clearance=a" } });
  expect(h.seen[0]!.headers.has("cookie")).toBe(false);
  expect(hit(await h.get(GUILD))).toBe(true);
  const signedIn = await h.get(GUILD, { headers: { cookie: "everloot.session_token=abc" } });
  expect(hit(signedIn)).toBe(false);
  expect(h.seen.at(-1)!.headers.get("cookie")).toBe("everloot.session_token=abc");
  expect(h.store.entries.size).toBe(1);
});

test("#1832 AC-4: a response that sets a cookie or is not 200 still follows the edgeTtl rules on Armory pages", async () => {
  for (const extra of [{ "set-cookie": "a=b" }, { "cdn-cache-control": "private, max-age=3600" }, { vary: "cookie" }] as Record<string, string>[]) {
    const store = fakeStore();
    const ctx = fakeContext();
    const handler = async () => cachedPage("<html>g</html>", { "cdn-cache-control": "max-age=3600", ...extra });
    await cachedResponse(new Request(`${ARMORY}${GUILD}`), VERSIONS, handler, store, ctx);
    await Promise.all(ctx.waits);
    expect(store.entries.size, JSON.stringify(extra)).toBe(0);
  }
});

test("#1832 AC-5: only the Armory page shapes and the public rankings and players lists leave the private list; every other ad-free path is still refused", () => {
  for (const path of [GUILD, CHARACTER, "/armory/eu/guilds/st%C3%A4r-watch", "/armory/eu/v%C3%A9lkara-duskmantle"]) {
    expect(isPrivatePath(path), path).toBe(false);
    expect(edgeCacheable(new Request(`${ARMORY}${path}`)), path).toBe(true);
  }
  for (const path of [
    "/armory", "/armory/", "/armory/us", "/armory/kr/ember-vale", "/armory/US/ember-vale", "/ARMORY/us/ember-vale", "/%61rmory/us/ember-vale",
    "/armory/us/Ember-Vale", "/armory/us/ember--vale", "/armory/us/ember-vale/", "/armory/us/ember-vale/refresh",
    "/armory/us/guilds/star-watch/", "/armory/us/guilds/star-watch/edit", "/armory/us/guilds/Star-Watch", "/armory/rankings/item-level",
    "/armory/clears/molten-core", "/armory/compare", "/armory/hide", "/armory/submit", "/armory/guilds/submit",
    "/players/", "/players/x", "/players/opt-out", "/guilds", "/guilds/x", "/guilds/hide", "/rankings/", "/rankings/gear-score", "/rankings/item-level", "/rankings/classes/x", "/characters", "/characters/pvp/x",
    "/blizzard-auctions", "/blizzard-auctions/2589", "/me/characters/links", "/me/characters/lifetime",
  ]) {
    expect(isPrivatePath(path), path).toBe(true);
    expect(edgeCacheable(new Request(`${ARMORY}${path}`)), path).toBe(false);
  }
});

test("#1832: a HEAD for an Armory page uses the GET copy and the same freshness token", async () => {
  const h = armoryHarness();
  await h.get(CHARACTER);
  const head = await h.get(CHARACTER, { method: "HEAD" });
  expect(hit(head)).toBe(true);
  expect(head.body).toBeNull();
  h.checkedAt.value = null;
  const gone = await h.get(CHARACTER, { method: "HEAD" });
  expect(hit(gone)).toBe(false);
  expect(gone.body).toBeNull();
});

/* ---------- #1923: bounded item list keys, cheap misses, outcome log ---------- */

/** A store that counts every lookup and write, and a handler that counts renders. */
function countingWorld() {
  const store = fakeStore();
  const calls = { match: 0, put: 0, render: 0 };
  const counted = {
    match: async (key: Request) => { calls.match++; return store.match(key); },
    put: async (key: Request, value: Response) => { calls.put++; return store.put(key, value); },
  };
  const handler = async () => { calls.render++; return cachedPage(`<html>render ${calls.render}</html>`); };
  return { store, counted, calls, handler, ctx: fakeContext() };
}

test("an item level range no menu links moves to the bracket holding its lower end, before any lookup or render, and is never stored", async () => {
  const w = countingWorld();
  const outcomes: EdgeOutcome[] = [];
  const at = (q: string) => cachedResponse(new Request(`https://everloot.app/database/items/armor/cloth?${q}`), VERSIONS, w.handler, w.counted, w.ctx, { onOutcome: (o) => outcomes.push(o) });
  const moved = await at("ilvl=13-27&quality=epic");
  expect(moved.status).toBe(301);
  expect(moved.headers.get("location")).toBe("https://everloot.app/database/items/armor/cloth?quality=epic&ilvl=11-20");
  const req = await at("req=7");
  expect(req.status).toBe(301);
  expect(req.headers.get("location")).toBe("https://everloot.app/database/items/armor/cloth?req=1-10");
  // No bracket holds it: a 404, from the URL alone.
  expect((await at("req=61-70")).status).toBe(404);
  expect((await at("ilvl=999-999")).status).toBe(301);
  expect(w.calls).toEqual({ match: 0, put: 0, render: 0 });
  await Promise.all(w.ctx.waits);
  expect(w.store.entries.size).toBe(0);
  expect(outcomes.map((o) => o.kind)).toEqual(["MOVED", "MOVED", "MOVED", "MOVED"]);
  // A malformed range is an unknown value, shown as no filter (the key drops it), never moved.
  expect(itemListMoveResponse(new Request("https://everloot.app/database/items/armor/cloth?ilvl=0-5"))).toBeNull();
  expect(itemListMoveResponse(new Request("https://everloot.app/database/items/armor/cloth?ilvl=abc"))).toBeNull();
});

test("a bracket, the class context's own req range and a URL without a range are not moved; RSC requests are left to the page", () => {
  const move = (q: string, headers: Record<string, string> = {}) => itemListMoveResponse(new Request(`https://everloot.app/database/items/armor/cloth?${q}`, { headers }));
  expect(move("ilvl=11-20&req=1-10")).toBeNull();
  expect(move("ilvl=81-999")).toBeNull();
  expect(move("class=mage&level=37&req=1-37")).toBeNull();
  // The same range without the context is not a menu link.
  expect(move("req=1-37")?.status).toBe(301);
  expect(move("")).toBeNull();
  expect(move("quality=epic")).toBeNull();
  // An RSC request (header or _rsc) is never answered here: the page moves it itself.
  expect(move("ilvl=13-27", { rsc: "1" })).toBeNull();
  expect(move("ilvl=13-27&_rsc=abc")).toBeNull();
  // Another route is untouched.
  expect(itemListMoveResponse(new Request("https://everloot.app/database/npcs?level=13-27"))).toBeNull();
  expect(itemListMoveResponse(new Request("https://everloot.app/database/items/armor/cloth?ilvl=13-27", { method: "POST" }))).toBeNull();
  // A HEAD gets the same answer with no body.
  const head = itemListMoveResponse(new Request("https://everloot.app/database/items/armor/cloth?req=61-70", { method: "HEAD" }))!;
  expect(head.status).toBe(404);
  expect(head.body).toBeNull();
});

test("a HIT reads the store once and nothing else: no render, no write, no lookups", async () => {
  const w = countingWorld();
  const lookups = { characterCheckedAt: vi.fn(async () => "x"), hideRevision: vi.fn(async () => "y") };
  const request = () => new Request("https://everloot.app/database/items/armor/cloth");
  await cachedResponse(request(), VERSIONS, w.handler, w.counted, w.ctx, lookups);
  await Promise.all(w.ctx.waits);
  expect(w.calls).toEqual({ match: 1, put: 1, render: 1 });
  const before = { ...w.calls };
  const hit = await cachedResponse(request(), VERSIONS, w.handler, w.counted, w.ctx, lookups);
  expect(hit.headers.get("x-everloot-edge-cache")).toBe("HIT");
  expect(w.calls).toEqual({ ...before, match: before.match + 1 });
  expect(lookups.characterCheckedAt).not.toHaveBeenCalled();
  expect(lookups.hideRevision).not.toHaveBeenCalled();
});

test("each request reports one outcome with its path class and whether the URL was bare, and the line holds no query value", async () => {
  const w = countingWorld();
  const outcomes: EdgeOutcome[] = [];
  const go = (url: string, init?: RequestInit, versions = VERSIONS) =>
    cachedResponse(new Request(url, init), versions, w.handler, w.counted, w.ctx, { onOutcome: (o) => outcomes.push(o) });
  await go("https://everloot.app/database/items/armor/cloth");
  await Promise.all(w.ctx.waits);
  await go("https://everloot.app/database/items/armor/cloth");
  await go("https://everloot.app/database/items/armor/cloth?slot=head");
  await go("https://everloot.app/database/items/armor/cloth?q=secret-text");
  await go("https://everloot.app/account", { headers: { cookie: "evl_session=evl_x" } });
  await go("https://everloot.app/database/npcs", undefined, { ...VERSIONS, data: "" });
  expect(outcomes.map(({ kind, pathClass, bare }) => ({ kind, pathClass, bare }))).toEqual([
    { kind: "MISS", pathClass: "item-list", bare: true },
    { kind: "HIT", pathClass: "item-list", bare: true },
    { kind: "MISS", pathClass: "item-list", bare: false },
    { kind: "BYPASS:not-cacheable", pathClass: "item-list", bare: false },
    { kind: "BYPASS:credential", pathClass: "private", bare: true },
    { kind: "BYPASS:missing-version", pathClass: "database", bare: true },
  ]);
  const lines = outcomes.map(edgeOutcomeLine);
  expect(lines[0]).toMatch(/^edge-cache MISS item-list bare qlen=0 names=- hdr=- #[0-9a-f]{8} key=-$/);
  expect(lines[2]).toMatch(/ key=slot=head$/);
  expect(lines[3]).toBe("edge-cache BYPASS:not-cacheable item-list qlen=14 names=q hdr=-");
  // A search text, a cookie value and the page path never reach the line; an allowlisted filter value may.
  expect(lines.join("\n")).not.toMatch(/secret|evl_x|armor|cloth/);
  // A page that is not kept (no CDN lifetime) says so.
  const plain = await cachedResponse(new Request("https://everloot.app/database/zones"), VERSIONS, async () => new Response("x"), w.counted, w.ctx, { onOutcome: (o) => outcomes.push(o) });
  expect(plain.status).toBe(200);
  expect(outcomes.at(-1)).toMatchObject({ kind: "BYPASS:ttl-0", pathClass: "database", bare: true });
  // A logger that throws never fails the request.
  const thrown = await cachedResponse(new Request("https://everloot.app/database/zones"), VERSIONS, async () => new Response("x"), w.counted, w.ctx, { onOutcome: () => { throw new Error("log"); } });
  expect(thrown.status).toBe(200);
});

test("the outcome shows the request's shape and the key it looked up: parameter names, never a raw value (#1923)", async () => {
  const w = countingWorld();
  const outcomes: EdgeOutcome[] = [];
  const go = (url: string, headers: Record<string, string> = {}) =>
    cachedResponse(Object.assign(new Request(url, { headers }), { cf: { colo: "MIA" } }), VERSIONS, w.handler, w.counted, w.ctx, { onOutcome: (o) => outcomes.push(o) });
  const path = "https://everloot.app/database/items/weapons/two-handed-swords";
  await go(`${path}?class=mage&level=37&utm_source=fake-campaign-x&zz_junk=fake-junk-y`, { cookie: "fake_cookie=fake-cookie-z", "cache-control": "no-cache" });
  await Promise.all(w.ctx.waits);
  // Different junk, same page: the same key, so a HIT.
  await go(`${path}?level=37&class=mage&fbclid=fake-click-w`);
  const [miss, hit] = outcomes;
  expect(miss.kind).toBe("MISS");
  expect(hit.kind).toBe("HIT");
  // Known names are written; a campaign tag is `utm_*`; an unknown name is only counted.
  expect(miss.shape).toMatchObject({ rawNames: ["class", "level", "utm_*", "?1"], facts: ["cookie", "no-cache"], colo: "MIA" });
  expect(miss.shape!.searchLength).toBe(new URL(`${path}?class=mage&level=37&utm_source=fake-campaign-x&zz_junk=fake-junk-y`).search.length);
  // A number is on the value allowlist; a class name is not, so it shows as *.
  expect(miss.shape!.key).toBe("class=*&level=37");
  expect(hit.shape!.keyHash).toBe(miss.shape!.keyHash);
  expect(hit.shape!.key).toBe(miss.shape!.key);
  const text = outcomes.map(edgeOutcomeLine).join("\n");
  expect(text).toContain("names=class,level,utm_*,?1 hdr=cookie,no-cache colo=MIA");
  expect(text).not.toMatch(/fake-campaign|fake-junk|fake-cookie|fake-click|zz_junk|utm_source|two-handed|weapons|mage/);
  // An outcome with no lookup has no key.
  await go("https://everloot.app/account", { cookie: "fake_cookie=fake-cookie-z" });
  expect(outcomes.at(-1)!.shape!.key).toBeUndefined();
});

test("the logged key writes no path, no unknown name and only allowlisted values: numbers, ranges and known slugs", () => {
  const log = (url: string) => edgeKeyForLog(new Request(url));
  expect(log("https://everloot.app/fake/fake-path-secret?fake_param=fake-secret&__edge_version=v1")).toBe("?=*");
  expect(log("https://everloot.app/database/items/armor/cloth?q=fake-secret&slot=head")).toBe("q=*&slot=head");
  // An item list writes the values its own fields accept; `dir` is not an item list field, so it is *.
  expect(log("https://everloot.app/database/items/armor/cloth?slot=head,feet&quality=epic&level=10-20&sort=ilvl&dir=desc")).toBe("slot=head,feet&quality=epic&level=10-20&sort=ilvl&dir=*");
  // A free-text filter the key keeps (a quest category, a faction header) and an unknown slug are *.
  expect(log("https://everloot.app/database/quests?category=fake-category-secret&header=fake-header&slot=fake-slot")).toBe("category=*&header=*&slot=*");
  expect(log("https://everloot.app/database/items/armor/cloth?__edge_version=v1")).toBe("-");
  expect(log("https://everloot.app/x?utm_fake=fake-tag")).toBe("utm_*=*");
  // Bounded: at most 12 pairs, then +.
  const many = Array.from({ length: 40 }, (_, i) => `page=${i}`).join("&");
  const out = log(`https://everloot.app/database/zones?${many}`);
  expect(out.split("&")).toHaveLength(13);
  expect(out.endsWith("&+")).toBe(true);
  expect(shortHash("a")).toMatch(/^[0-9a-f]{8}$/);
  expect(shortHash("a")).not.toBe(shortHash("b"));
});

test("a key value is written only on a route with a rule for that field: free text is * even when it is all digits (#1923)", () => {
  const log = (url: string) => edgeKeyForLog(new Request(url));
  // Free-text filters whose text is shaped like a number or a year.
  expect(log("https://everloot.app/database/quests?category=12345&header=2024&page=3")).toBe("category=*&header=*&page=*");
  expect(log("https://everloot.app/database/factions?header=2024")).toBe("header=*");
  expect(log("https://everloot.app/database/items/armor/cloth?q=12345&category=67890&ilvl=12345")).toBe("q=*&category=*&ilvl=*");
  // Known names on routes with no value rules: never written, however numeric.
  expect(log("https://everloot.app/tools/auctions?page=12345&level=60")).toBe("page=*&level=*");
  expect(log("https://everloot.app/armory/us/fake-realm/guild/fake-guild?level=60&p=2&dir=desc")).toBe("level=*&p=*&dir=*");
  expect(log("https://everloot.app/database/zones?page=2")).toBe("page=*");
  // The routes with rules write what their own key builders accept, and nothing else.
  expect(log("https://everloot.app/database/npcs?type=beast&rank=elite&react=12345&level=10-20&page=2&per=25")).toBe("type=beast&rank=elite&react=*&level=10-20&page=2&per=25");
  expect(log("https://everloot.app/database/items/12345?drops=all")).toBe("drops=all");
  expect(log("https://everloot.app/database/items/12345?drops=12345678")).toBe("drops=*");
  expect(log("https://everloot.app/database/items/armor/cloth?ilvl=60&per=37&sort=-ilvl")).toBe("ilvl=60&per=*&sort=-ilvl");
});

test("numeric-shaped free text never reaches the outcome line (#1923)", async () => {
  const w = countingWorld();
  const outcomes: EdgeOutcome[] = [];
  await cachedResponse(new Request("https://everloot.app/database/quests?category=12345&header=2024"), VERSIONS, w.handler, w.counted, w.ctx, { onOutcome: (o) => outcomes.push(o) });
  const [out] = outcomes;
  expect(out.shape!.key).not.toMatch(/12345|2024/);
  const line = edgeOutcomeLine(out);
  expect(line.replace(/#[0-9a-f]{8}/, "")).not.toMatch(/12345|2024/);
});

test("an oversize query or key is not parsed or hashed for the log: the line says oversize and the cache works as before (#1923)", async () => {
  const w = countingWorld();
  const outcomes: EdgeOutcome[] = [];
  const stores: EdgeStoreOutcome[] = [];
  const lookups = { onOutcome: (o: EdgeOutcome) => outcomes.push(o), onStore: (s: EdgeStoreOutcome) => stores.push(s) };
  const junk = Array.from({ length: 300 }, (_, i) => `fake_junk_${i}=fake-value-${i}`).join("&");
  const url = `https://everloot.app/fake-route?${junk}`;
  expect(new URL(url).search.length).toBeGreaterThan(2048);
  const first = await cachedResponse(new Request(url), VERSIONS, w.handler, w.counted, w.ctx, lookups);
  await Promise.all(w.ctx.waits);
  const again = await cachedResponse(new Request(url), VERSIONS, w.handler, w.counted, w.ctx, lookups);
  expect(first.status).toBe(again.status);
  const [miss, hit] = outcomes;
  expect(miss.kind).toBe("MISS");
  expect(hit.kind).toBe("HIT");
  expect(miss.shape).toMatchObject({ rawNames: ["oversize"], key: "oversize", keyHash: "oversize" });
  expect(stores).toEqual([{ result: "PUT-RESOLVED", pathClass: "other", keyHash: "oversize" }]);
  const text = outcomes.map(edgeOutcomeLine).join("\n");
  expect(text).not.toMatch(/fake_junk|fake-value/);
  for (const line of text.split("\n")) expect(line.length).toBeLessThan(200);
  // Just under the bound, the query is still read and its names counted.
  const near = await cachedResponse(new Request("https://everloot.app/fake-route?fake_a=1&fake_b=2"), VERSIONS, w.handler, w.counted, w.ctx, lookups);
  expect(near.status).toBe(200);
  expect(outcomes.at(-1)!.shape!.rawNames).toEqual(["?2"]);
  expect(outcomes.at(-1)!.shape!.keyHash).toMatch(/^[0-9a-f]{8}$/);
});

test("redaction holds at the outcome line for 404, TTL-0, text-filter and junk-heavy requests (#1923)", async () => {
  const w = countingWorld();
  const outcomes: EdgeOutcome[] = [];
  const lines = () => outcomes.map(edgeOutcomeLine).join("\n");
  const run = (url: string, handler: (r: Request) => Promise<Response> = w.handler) =>
    cachedResponse(new Request(url), VERSIONS, handler, w.counted, w.ctx, { onOutcome: (o) => outcomes.push(o) });
  // An ordinary route that answers 404, with request text in its path, a name and a value.
  await run("https://everloot.app/fake-path-secret/more?fake_name_secret=fake-value-secret", async () => new Response("no", { status: 404 }));
  // A page with no CDN lifetime (TTL 0).
  await run("https://everloot.app/database/zones?fake_name_secret=fake-value-secret", async () => new Response("x"));
  // A quest list's free-text category, which its key keeps.
  await run("https://everloot.app/database/quests?category=fake-category-secret");
  // Many junk names (a query under the oversize bound): counted, never written, and the scan stops at its bound.
  await run(`https://everloot.app/database/npcs?${Array.from({ length: 40 }, (_, i) => `fake_junk_${i}=v${i}`).join("&")}`);
  const text = lines();
  expect(text).not.toMatch(/fake-path|fake_name|fake-value|fake-category|fake_junk|secret/);
  expect(text).toContain("names=?32,+");
  for (const line of text.split("\n")) expect(line.length).toBeLessThan(400);
});

test("each MISS logs whether its copy was stored, and a failed write is logged instead of rejecting the waitUntil chain (#1923)", async () => {
  const stores: EdgeStoreOutcome[] = [];
  const outcomes: EdgeOutcome[] = [];
  const ok = fakeStore();
  const ctx = fakeContext();
  const lookups = { onOutcome: (o: EdgeOutcome) => outcomes.push(o), onStore: (s: EdgeStoreOutcome) => stores.push(s) };
  await cachedResponse(new Request("https://everloot.app/database/items/armor/cloth"), VERSIONS, async () => cachedPage("<html>ok</html>"), ok, ctx, lookups);
  await Promise.all(ctx.waits);
  expect(stores).toEqual([{ result: "PUT-RESOLVED", pathClass: "item-list", keyHash: outcomes[0].shape!.keyHash }]);
  // The store refuses the write: the chain still settles, and the line names the error type, never its message.
  const failing = { match: async () => undefined, put: async () => { throw new TypeError("fake failure with fake-detail"); } };
  const ctx2 = fakeContext();
  await cachedResponse(new Request("https://everloot.app/database/items/armor/cloth"), VERSIONS, async () => cachedPage("<html>ok</html>"), failing, ctx2, lookups);
  await expect(Promise.all(ctx2.waits)).resolves.toBeDefined();
  expect(stores.at(-1)!.result).toBe("PUT-FAIL:TypeError");
  expect(edgeStoreLine(stores.at(-1)!)).toMatch(/^edge-cache PUT-FAIL:TypeError item-list #[0-9a-f]{8}$/);
  expect(edgeStoreLine(stores.at(-1)!)).not.toContain("fake-detail");
  // A logger that throws never fails the write chain.
  const ctx3 = fakeContext();
  await cachedResponse(new Request("https://everloot.app/database/items/armor/cloth"), VERSIONS, async () => cachedPage("<html>ok</html>"), fakeStore(), ctx3, { onStore: () => { throw new Error("log"); } });
  await expect(Promise.all(ctx3.waits)).resolves.toBeDefined();
});

test("the path classes are a fixed set of names, never the path", () => {
  expect(edgePathClass("/")).toBe("home");
  expect(edgePathClass("/database/items")).toBe("item-list");
  expect(edgePathClass("/database/items/weapons/swords")).toBe("item-list");
  expect(edgePathClass("/database/items/1234")).toBe("database");
  expect(edgePathClass("/database/npcs/12")).toBe("database");
  expect(edgePathClass("/tools/auctions/some-realm")).toBe("auctions");
  expect(edgePathClass("/account")).toBe("private");
  expect(edgePathClass("/wiki/anything")).toBe("knowledge");
  expect(edgePathClass("/whatever-a-bot-typed")).toBe("other");
});

/* ---------- #1833: the lore browse lists, /rankings and the player directory ---------- */

const listKey = (path: string) => edgeCacheKey(canonicalListRequest(new Request(`${ARMORY}${path}`)), "v1").url;

test("#1833 AC-1: a repeated anonymous view of each list is a HIT without calling the page", async () => {
  for (const path of ["/lore/npcs", "/lore/zones?expansion=Legion&letter=z&page=2", "/rankings", "/rankings?region=eu", "/rankings/classes", "/rankings/races?faction=horde&class=mage", "/rankings/factions", "/players", "/players?class=MAGE&min=20&max=60&sort=level&page=2"]) {
    const h = armoryHarness();
    expect(hit(await h.get(path)), path).toBe(false);
    expect(hit(await h.get(path)), path).toBe(true);
    expect(h.seen, path).toHaveLength(1);
  }
});

test("#1833 AC-2: junk, order, case and the default view written out share one key; other views do not", () => {
  const same: [string, string[]][] = [
    ["/lore/npcs", ["?letter=a", "?letter=A", "?page=1", "?page=abc", "?expansion=", "?utm_source=x&zz=1", "?letter=a&letter=b"]],
    ["/lore/zones?expansion=Legion&letter=z&page=2", ["?page=2&letter=Z&expansion=Legion", "?letter=z&zz=1&expansion=Legion&page=2&fbclid=1"]],
    ["/lore/items?letter=other", ["?letter=%23", "?letter=OTHER"]],
    ["/rankings", ["?region=", "?region=kr", "?utm_source=x&zz=1", "?guild=", "?realm=%20"]],
    ["/rankings?region=eu", ["?region=EU", "?zz=1&region=eu"]],
    ["/rankings/classes", ["?faction=horde", "?class=mage", "?week=nope", "?week=2026-13-40", "?zz=1"]],
    ["/rankings/races?faction=horde&class=mage", ["?class=MAGE&faction=Horde", "?utm_source=x&class=mage&faction=HORDE", "?class=mage&faction=horde&week="]],
    ["/players", ["?q=", "?guild=%20", "?page=1", "?page=0", "?sort=gear-nope", "?class=nope", "?min=99", "?utm_source=x&zz=1"]],
    ["/players?class=MAGE&region=eu&min=20&max=60", ["?max=60&min=20&region=EU&class=mage", "?class=Mage&zz=1&region=eu&max=60&min=20&page=1"]],
  ];
  for (const [path, variants] of same) {
    const bare = path.split("?")[0]!;
    for (const q of variants) expect(listKey(`${bare}${q}`), `${bare}${q}`).toBe(listKey(path));
  }
  const views = [
    "/lore/npcs", "/lore/items", "/lore/npcs?letter=b", "/lore/npcs?letter=other", "/lore/npcs?page=2", "/lore/npcs?race=Orc", "/lore/npcs?race=Orc&letter=a", "/lore/npcs?faction=Orc",
    "/rankings", "/rankings?region=us", "/rankings?region=eu", "/rankings/classes", "/rankings/factions", "/rankings/races", "/rankings/races?faction=horde",
    "/rankings/races?faction=alliance", "/rankings/races?class=mage", "/rankings/races?week=2026-12-08", "/rankings/classes?week=2026-12-08",
    "/players", "/players?page=2", "/players?class=MAGE", "/players?class=PRIEST", "/players?race=Orc", "/players?faction=Horde", "/players?region=us", "/players?min=20", "/players?max=20", "/players?sort=level", "/players?per=100",
  ];
  expect(new Set(views.map(listKey)).size).toBe(views.length);
});

test("#1833 AC-2: each list renders from the canonical query, so stored HTML never echoes junk", async () => {
  const h = armoryHarness();
  await h.get("/lore/zones?zz=%3Cscript%3E&page=2&letter=Z&expansion=Legion&utm_source=x");
  await h.get("/rankings/races?zz=1&class=MAGE&faction=Horde");
  await h.get("/players?zz=1&class=mage&page=1");
  expect(h.seen.map((r) => new URL(r.url).search)).toEqual(["?expansion=Legion&letter=z&page=2", "?faction=horde&class=mage", "?class=MAGE"]);
  for (const stored of h.store.entries.values()) expect(await stored.clone().text()).not.toContain("zz");
});

test("#1833 AC-2: a letter the lore list answers 404, a page past the last and a junk-length facet are never stored", async () => {
  for (const path of ["/lore/npcs?letter=zz", "/lore/npcs?letter=", "/lore/npcs?page=201", "/lore/npcs?page=99999999999999999999", `/lore/npcs?race=${"x".repeat(81)}`]) {
    const h = armoryHarness();
    await h.get(path);
    expect(hit(await h.get(path)), path).toBe(false);
    expect(h.seen, path).toHaveLength(2);
    // It is rendered as sent, so the page can answer it itself.
    expect(`${new URL(h.seen[0]!.url).pathname}${new URL(h.seen[0]!.url).search}`, path).toBe(path);
    expect(h.store.entries.size, path).toBe(0);
  }
});

test("#1833 AC-2: a 404 or a redirect from a list is never stored", async () => {
  for (const path of ["/lore/npcs", "/rankings", "/rankings/classes", "/players"]) {
    for (const answer of [() => new Response("missing", { status: 404, headers: { "cdn-cache-control": "max-age=600" } }), () => new Response(null, { status: 308, headers: { location: "/x", "cdn-cache-control": "max-age=600" } })]) {
      const store = fakeStore();
      const ctx = fakeContext();
      await cachedResponse(new Request(`${ARMORY}${path}`), VERSIONS, async () => answer(), store, ctx, { hideRevision: async () => "41" });
      await Promise.all(ctx.waits);
      expect(store.entries.size, path).toBe(0);
    }
  }
});

test("#1833 AC-3: a name, guild or realm search bypasses the cache and keeps what it was sent with", async () => {
  for (const path of ["/players?q=vel", "/players?guild=ember", "/players?class=mage&q=vel", "/players?q=&q=vel", "/rankings?guild=ember", "/rankings?realm=whitemane", "/rankings?region=eu&guild=ember"]) {
    const h = armoryHarness();
    await h.get(path, { headers: { cookie: "a=b" } });
    expect(hit(await h.get(path)), path).toBe(false);
    expect(h.seen, path).toHaveLength(2);
    expect(h.seen[0]!.headers.get("cookie"), path).toBe("a=b");
    expect(h.store.entries.size, path).toBe(0);
  }
});

test("#1833 AC-4: only the exact list addresses leave the ad-free trees", () => {
  for (const path of ["/players", "/rankings", "/rankings/classes", "/rankings/races", "/rankings/factions", "/lore/npcs"]) {
    expect(isPrivatePath(path), path).toBe(false);
    expect(edgeCacheable(new Request(`${ARMORY}${path}`)), path).toBe(true);
  }
  for (const path of [
    "/players/opt-out", "/players/", "/%70layers", "/Players/x", "/players/pve/some-realm/velkara", "/characters/us/some-realm/velkara", "/guilds", "/guilds/hide", "/guilds/some-realm",
    "/guilds/some-realm/ember", "/blizzard-auctions", "/me", "/me/collection", "/rankings/", "/rankings/gear-score", "/rankings/item-level", "/rankings/classes/x", "/%72ankings",
  ]) {
    expect(edgeCacheable(new Request(`${ARMORY}${path}`)), path).toBe(false);
    const sent = new Request(`${ARMORY}${path}`, { headers: { cookie: "a=b" } });
    expect(withoutCredentials(sent).headers.get("cookie"), path).toBe("a=b");
  }
  // A player's own page sends no shared lifetime (next-config.test.ts holds the list), so it is never stored either.
  const owner = new Request(`${ARMORY}/u/somebody`, { headers: { cookie: "a=b" } });
  expect(withoutCredentials(owner).headers.get("cookie")).toBe("a=b");
});

test("#1833 AC-4: a data fetch or a prefetch from an open page reaches middleware, never the cache", async () => {
  for (const path of ["/players", "/rankings", "/rankings/classes"]) {
    const h = armoryHarness();
    await h.get(path);
    for (const headers of [{ "sec-fetch-dest": "empty" }, { "sec-purpose": "prefetch" }, { rsc: "1" }] as Record<string, string>[]) {
      expect(hit(await h.get(path, { headers })), `${path} ${JSON.stringify(headers)}`).toBe(false);
    }
    expect(h.store.entries.size, path).toBe(1);
    expect(hit(await h.get(path, { headers: { "sec-fetch-dest": "document" } })), path).toBe(true);
  }
});

test("#1833 AC-5: a visitor with only a clearance cookie shares the same copy, and the page never sees the cookie", async () => {
  for (const path of ["/lore/npcs", "/rankings", "/rankings/classes", "/players"]) {
    const h = armoryHarness();
    await h.get(path, { headers: { cookie: "cf_clearance=abc" } });
    expect(h.seen[0]!.headers.has("cookie"), path).toBe(false);
    expect(hit(await h.get(path)), path).toBe(true);
    expect(hit(await h.get(path, { headers: { cookie: "cf_clearance=abc" } })), path).toBe(true);
  }
});

test("#1833 AC-5: a signed-in visitor is never answered from the shared copy and never leaves one", async () => {
  const signedIn: Record<string, string>[] = [
    ...ARMORY_SESSION_COOKIES.map((name) => ({ cookie: `cf_clearance=abc; ${name}=x` })), { authorization: "Bearer x" },
  ];
  for (const path of ["/lore/npcs", "/rankings", "/rankings/classes", "/players"]) for (const headers of signedIn) {
    const label = `${path} ${JSON.stringify(headers)}`;
    const h = armoryHarness();
    expect(hit(await h.get(path, { headers })), `cold ${label}`).toBe(false);
    expect(h.store.entries.size, label).toBe(0);
    await h.get(path);
    expect(h.store.entries.size, label).toBe(1);
    expect(hit(await h.get(path, { headers })), `warm ${label}`).toBe(false);
    expect(h.seen, label).toHaveLength(3);
    expect(hit(await h.get(path, { headers: { cookie: "cf_clearance=abc" } })), label).toBe(true);
  }
});

test("#1833 AC-5: a list that could not be read is shown and never stored, not even for a minute", async () => {
  for (const path of ["/lore/npcs", "/rankings", "/rankings/classes", "/players"]) {
    const h = armoryHarness();
    h.setBody(() => '<html><meta name="everloot-degraded" content="1"/>could not be read</html>');
    expect(await (await h.get(path)).text(), path).toContain("could not be read");
    expect(hit(await h.get(path)), path).toBe(false);
    expect(h.store.entries.size, path).toBe(0);
  }
});

test("#1833 AC-5: a hide shows on the next request to the directory and the hub, and an unhide shows again", async () => {
  for (const path of ["/players", "/players?class=MAGE", "/rankings", "/rankings?region=eu"]) {
    const h = armoryHarness();
    let hidden = false;
    h.setBody(() => `<html>${hidden ? "" : "Velkara"}</html>`);
    await h.get(path);
    expect(hit(await h.get(path)), path).toBe(true);
    hidden = true;
    h.revision.value = "42";
    const after = await h.get(path);
    expect(hit(after), path).toBe(false);
    expect(await after.text(), path).not.toContain("Velkara");
    hidden = false;
    h.revision.value = "43";
    const shown = await h.get(path);
    expect(hit(shown), path).toBe(false);
    expect(await shown.text(), path).toContain("Velkara");
  }
});

test("#1833 AC-5: a hide while a list renders never leaves the old list for a later request", async () => {
  for (const path of ["/players", "/rankings"]) {
    const h = armoryHarness();
    let hidden = false;
    h.setBody(() => {
      const html = `<html>${hidden ? "" : "Velkara"}</html>`;
      // The hide lands after this render read its list and before its copy is saved.
      hidden = true;
      h.revision.value = "42";
      return html;
    });
    expect(await (await h.get(path)).text(), path).toContain("Velkara");
    for (let i = 0; i < 3; i++) expect(await (await h.get(path)).text(), path).not.toContain("Velkara");
    // The old list was saved under the number read before it rendered, which no request asks for again.
    const withName = (await Promise.all([...h.store.entries].map(async ([key, copy]) => ((await copy.clone().text()).includes("Velkara") ? key : null)))).filter((k) => k !== null);
    expect(withName, path).toHaveLength(1);
    expect(withName[0], path).toContain(".h41");
  }
});

test("#1833 AC-5: without a readable hide counter the page renders and nothing is stored or served", async () => {
  for (const path of ["/players", "/rankings"]) {
    for (const value of [null, new Error("storage down")]) {
      const h = armoryHarness();
      await h.get(path);
      expect(h.store.entries.size, path).toBe(1);
      h.revision.value = value;
      const res = await h.get(path);
      expect(res.status, path).toBe(200);
      expect(hit(res), path).toBe(false);
      expect(h.seen, path).toHaveLength(2);
      expect(h.store.entries.size, path).toBe(1);
    }
    // An entry wired without the lookup keeps nothing either.
    const store = fakeStore();
    const ctx = fakeContext();
    await cachedResponse(new Request(`${ARMORY}${path}`), VERSIONS, async () => cachedPage("<html></html>"), store, ctx);
    await Promise.all(ctx.waits);
    expect(store.entries.size, path).toBe(0);
  }
});

test("#1833: lists that name nobody never wait for the hide counter", async () => {
  const h = armoryHarness(undefined, { value: new Error("storage down") });
  for (const path of ["/lore/npcs", "/rankings/classes", "/rankings/races", "/rankings/factions"]) {
    await h.get(path);
    expect(hit(await h.get(path)), path).toBe(true);
  }
  expect(h.lookups.hideRevision).not.toHaveBeenCalled();
});

test("#1833: a new corpus starts new lore copies; the log names each group", () => {
  expect(version("/lore/npcs", { knowledge: "k2" })).not.toBe(version("/lore/npcs"));
  expect(edgePathClass("/lore/npcs")).toBe("lore-browse");
  expect(edgePathClass("/rankings")).toBe("rankings");
  expect(edgePathClass("/rankings/races")).toBe("rankings");
  expect(edgePathClass("/players")).toBe("players");
  expect(edgePathClass("/players/opt-out")).toBe("private");
});

/* ---------- #1920: the /changes feed ---------- */

test("#1920 AC-1: a repeated anonymous view of /changes is a HIT without calling the page", async () => {
  for (const path of ["/changes", "/changes?show=hotfixes", "/changes?game=retail&region=eu&author=Kaivax&days=30&sort=title&page=2"]) {
    const h = armoryHarness();
    expect(hit(await h.get(path)), path).toBe(false);
    expect(hit(await h.get(path)), path).toBe(true);
    expect(h.seen, path).toHaveLength(1);
    expect(h.lookups.hideRevision, path).not.toHaveBeenCalled();
  }
});

test("#1920 AC-1: junk, order and the default view written out share one /changes key; other views do not", () => {
  const same: [string, string[]][] = [
    ["/changes", ["?utm_source=x&zz=1", "?show=all", "?show=nope", "?game=forever", "?game=nope", "?region=kr", "?days=31", "?author=%20", "?q=", "?q=%20", "?sort=-date", "?page=1", "?show=posts&show=builds"]],
    ["/changes?show=hotfixes", ["?show=HOTFIXES", "?show=HotFixes&sort=-DATE", "?show=hotfixes&zz=1&utm_source=x", "?fbclid=1&show=hotfixes&game=forever&page=1"]],
    ["/changes?show=posts&game=classic&region=us&days=7&sort=title&page=2", ["?page=2&sort=title&days=7&region=us&game=classic&show=posts", "?sort=title&zz=1&show=posts&page=2&region=us&days=7&game=classic"]],
    ["/changes?author=Kaivax", ["?author=%20Kaivax%20"]],
  ];
  for (const [path, others] of same) for (const q of others) expect(listKey(`/changes${q}`), q).toBe(listKey(path));
  const views = ["", "?show=posts", "?show=hotfixes", "?show=builds", "?game=classic", "?game=retail", "?game=all", "?region=us", "?region=eu", "?author=Kaivax", "?author=kaivax",
    "?days=7", "?days=30", "?days=90", "?days=365", "?sort=date", "?sort=title", "?sort=-title", "?page=2", "?page=3"];
  expect(new Set(views.map((v) => listKey(`/changes${v}`))).size).toBe(views.length);
});

test("#1920 AC-1, AC-2: the page is asked for the canonical query, the same one the key carries", async () => {
  const h = armoryHarness();
  await h.get("/changes?zz=1&page=2&sort=-date&show=hotfixes&utm_source=x");
  const sent = new URL(h.seen[0].url);
  expect(`${sent.pathname}${sent.search}`).toBe("/changes?show=hotfixes&page=2");
});

test("#1920 AC-1: a malformed sort or page, a text search and an in-app payload are never stored", async () => {
  const rsc = { headers: { rsc: "1" } };
  const cases: [string, RequestInit?][] = [["/changes?sort=nope"], ["/changes?page=abc"], ["/changes?page=-1"], ["/changes?q=onyxia"], ["/changes?q=onyxia&show=posts"], ["/changes?q=a&q=b"],
    ["/changes?_rsc=1a2b"], ["/changes", rsc]];
  for (const [path, init] of cases) {
    const h = armoryHarness();
    expect(hit(await h.get(path, init)), path).toBe(false);
    expect(hit(await h.get(path, init)), path).toBe(false);
    expect(h.seen, path).toHaveLength(2);
  }
});

test("#1920 AC-1: a /changes answer that is not a 200 is not stored", async () => {
  const store = fakeStore(), ctx = fakeContext();
  let calls = 0;
  const handler = async () => { calls++; return new Response("gone", { status: 404, headers: { "content-type": "text/html", "cdn-cache-control": "max-age=3600" } }); };
  for (let i = 0; i < 2; i++) {
    await cachedResponse(new Request(`${ARMORY}/changes?page=99`), VERSIONS, handler, store, ctx);
    await Promise.all(ctx.waits);
  }
  expect(calls).toBe(2);
});

test("#1920: a feed drawn without its live posts is kept for the degraded minute, not its full lifetime", async () => {
  const h = armoryHarness();
  h.setBody(() => '<html><meta name="everloot-degraded" content="1"/>bundled posts only</html>');
  await h.get("/changes");
  const [copy] = [...h.store.entries.values()];
  expect(copy.headers.get("cache-control")).toBe(`public, max-age=${DEGRADED_TTL}`);
});

const homeHtml = (stamp: string, extra = "") => `<html><meta name="everloot-hide-revision" content="${stamp}"/>${extra}home</html>`;

test("#2340 AC-1, AC-6: / and /chat are a HIT on repeat, whatever unrelated parameter or cookie comes along", async () => {
  for (const path of ["/", "/chat"]) {
    const h = armoryHarness();
    h.setBody(() => homeHtml("41"));
    expect(hit(await h.get(path)), path).toBe(false);
    expect(hit(await h.get(path)), path).toBe(true);
    expect(hit(await h.get(`${path}?utm_source=x&page=2`)), path).toBe(true);
    expect(hit(await h.get(path, { headers: { cookie: "_ga=1; cf_clearance=2" } })), path).toBe(true);
    expect(h.seen, path).toHaveLength(1);
    expect(h.store.entries.size, path).toBe(1);
  }
});

test("#2340 AC-3, AC-6: the page is rendered without the unknown parameters and cookies the key drops", async () => {
  for (const path of ["/", "/chat"]) {
    const h = armoryHarness();
    h.setBody(() => homeHtml("41"));
    await h.get(`${path}?junk=1`, { headers: { cookie: "_ga=1" } });
    expect(new URL(h.seen[0].url).search, path).toBe("");
    expect(h.seen[0].headers.has("cookie"), path).toBe(false);
  }
});

test("#2340 AC-3: a session cookie or an Authorization header neither reads nor stores the shared copy", async () => {
  const signedIn = [...ARMORY_SESSION_COOKIES.map((name) => ({ cookie: `_ga=1; ${name}=abc` })), { authorization: "Bearer evl_x" }];
  for (const path of ["/", "/chat"]) {
    for (const headers of signedIn) {
      const label = `${path} ${JSON.stringify(headers)}`;
      const h = armoryHarness();
      h.setBody((req) => (req.headers.has("cookie") || req.headers.has("authorization") ? "<html>mine</html>" : homeHtml("41")));
      expect(await (await h.get(path, { headers })).text(), label).toBe("<html>mine</html>");
      expect(h.store.entries.size, label).toBe(0);
      await h.get(path);
      expect(hit(await h.get(path)), label).toBe(true);
      const after = await h.get(path, { headers });
      expect(hit(after), label).toBe(false);
      expect(await after.text(), label).toBe("<html>mine</html>");
      expect(await (await h.get(path)).text(), label).toBe(homeHtml("41"));
    }
  }
});

test("#2340 AC-3: the signed-in answer on / tells every cache in front of the Worker not to keep it", async () => {
  const h = armoryHarness();
  h.setBody(() => homeHtml("41"));
  const mine = await h.get("/", { headers: { cookie: `${ARMORY_SESSION_COOKIES[0]}=abc` } });
  expect(mine.headers.get("cdn-cache-control")).toBe("private, no-store");
});

test("#2340 AC-2: only the exact addresses are shared; the pages beside them, router requests and other methods are not", async () => {
  for (const path of ["/home", "/chat/", "/chat/abc", "/%63hat", "/api/chat/answer", "/me/x", "/account", "/settings"]) {
    expect(edgeCacheable(new Request(`${ARMORY}${path}`)), path).toBe(false);
  }
  for (const path of ["/", "/chat"]) {
    expect(edgeCacheable(new Request(`${ARMORY}${path}`)), path).toBe(true);
    expect(edgeCacheable(new Request(`${ARMORY}${path}`, { method: "POST" })), path).toBe(false);
    for (const headers of [{ rsc: "1" }, { "next-router-prefetch": "1" }, { "next-router-state-tree": "x" }] as Record<string, string>[]) {
      const h = armoryHarness();
      await h.get(path, { headers });
      expect(h.store.entries.size, `${path} ${JSON.stringify(headers)}`).toBe(0);
    }
  }
});

test("#2340: Next's own refresh of a saved page reaches the page and is never answered from the shared copy", async () => {
  for (const path of ["/", "/chat"]) {
    const h = armoryHarness();
    h.setBody(() => homeHtml("41"));
    await h.get(path);
    expect(hit(await h.get(path, { method: "HEAD", headers: { "x-prerender-revalidate": "id", "x-isr": "1" } })), path).toBe(false);
    expect(h.seen, path).toHaveLength(2);
  }
});

test("#2340 AC-5: a hide starts a new home page at once, and the older copy is not asked for again", async () => {
  const h = armoryHarness();
  h.setBody(() => homeHtml(String(h.revision.value), `guild list ${h.revision.value} `));
  await h.get("/");
  h.revision.value = "42";
  const next = await h.get("/");
  expect(hit(next)).toBe(false);
  expect(await next.text()).toContain("guild list 42");
  expect(await (await h.get("/")).text()).toContain("guild list 42");
  expect(h.seen).toHaveLength(2);
});

test("#2340 AC-5: a saved page from before the hide is rendered again, and only the new one is sent and stored", async () => {
  const h = armoryHarness({ value: null }, { value: "42" });
  h.setBody(() => homeHtml("41", "hidden guild "));
  const refresh = vi.fn(async () => cachedPage(homeHtml("42")));
  Object.assign(h.lookups, { refresh });
  expect(await (await h.get("/?utm=1")).text()).toBe(homeHtml("42"));
  expect(refresh).toHaveBeenCalledTimes(1);
  const again = await h.get("/");
  expect(hit(again)).toBe(true);
  expect(await again.text()).toBe(homeHtml("42"));
  expect(refresh).toHaveBeenCalledTimes(1);
});

test("#2340 AC-5: when a page that may show a hidden guild cannot be rendered again, no list is sent and nothing is stored", async () => {
  const cases = {
    none: undefined, null: async () => null, throws: async () => { throw new Error("down"); },
    stillOld: async () => cachedPage(homeHtml("41", "hidden guild ")),
    broken: async () => new Response("hidden guild", { status: 500 }),
  };
  for (const stamp of ["41", "unknown"]) {
    for (const [name, refresh] of Object.entries(cases)) {
      const h = armoryHarness({ value: null }, { value: "42" });
      h.setBody(() => homeHtml(stamp, "hidden guild "));
      Object.assign(h.lookups, { refresh });
      const res = await h.get("/");
      const text = await res.text();
      expect(res.status, name).toBe(503);
      expect(text, name).not.toContain("hidden guild");
      expect(text, name).toContain("Try again");
      expect(res.headers.get("cache-control"), name).toBe("private, no-store");
      expect(res.headers.get("cdn-cache-control"), name).toBe("private, no-store");
      expect(res.headers.get("retry-after"), name).toBe("10");
      expect(h.store.entries.size, name).toBe(0);
      const head = await h.get("/", { method: "HEAD" });
      expect([head.status, await head.text()], name).toEqual([503, ""]);
    }
  }
});

test("#2340 AC-5: after a failed refresh the next good one is sent and stored", async () => {
  const h = armoryHarness({ value: null }, { value: "42" });
  h.setBody(() => homeHtml("41", "hidden guild "));
  const refresh = vi.fn(async () => cachedPage(homeHtml("42"))).mockRejectedValueOnce(new Error("down"));
  Object.assign(h.lookups, { refresh });
  expect((await h.get("/")).status).toBe(503);
  expect(await (await h.get("/")).text()).toBe(homeHtml("42"));
  expect(hit(await h.get("/"))).toBe(true);
});

/** Next's answer for a saved page: a 304 with no body when the browser's copy is that same page. */
const nextAnswer = (html: string) => (req: Request) => {
  const same = req.headers.get("if-none-match") === '"old"' || req.headers.has("if-modified-since");
  const page = cachedPage(html);
  page.headers.set("etag", '"old"');
  return same ? new Response(null, { status: 304, headers: page.headers }) : page;
};

test("#2340 AC-5: a browser that holds the older page gets the new one, not a 304", async () => {
  const validators = [{ "if-none-match": '"old"' }, { "if-modified-since": "Mon, 01 Jan 2024 00:00:00 GMT" }] as Record<string, string>[];
  for (const headers of validators) {
    for (const method of ["GET", "HEAD"]) {
      const store = fakeStore(), ctx = fakeContext();
      const refresh = vi.fn(async (req: Request) => nextAnswer(homeHtml("42"))(req));
      const res = await cachedResponse(new Request(`${ARMORY}/`, { method, headers }), VERSIONS,
        async (req) => nextAnswer(homeHtml("41", "hidden guild "))(req), store, ctx, { hideRevision: async () => "42", refresh });
      await Promise.all(ctx.waits);
      expect([res.status, await res.text()], method).toEqual([200, method === "GET" ? homeHtml("42") : ""]);
      expect(refresh, method).toHaveBeenCalledTimes(1);
      expect(store.entries.size, method).toBe(1);
      const down = await cachedResponse(new Request(`${ARMORY}/`, { method, headers }), VERSIONS,
        async (req) => nextAnswer(homeHtml("41", "hidden guild "))(req), fakeStore(), ctx, { hideRevision: async () => "42" });
      expect(down.status, method).toBe(503);
    }
  }
});

test("#2340 AC-3: a signed-in visitor, a visit without the counter and /chat keep the browser's own check", async () => {
  const headers = { "if-none-match": '"old"' };
  const ask = (path: string, extra: Record<string, string>, revision: string | null) =>
    cachedResponse(new Request(`${ARMORY}${path}`, { headers: { ...headers, ...extra } }), VERSIONS,
      async (req) => nextAnswer(homeHtml("41"))(req), fakeStore(), fakeContext(), { hideRevision: async () => revision });
  expect((await ask("/", { cookie: `${ARMORY_SESSION_COOKIES[0]}=abc` }, "42")).status).toBe(304);
  expect((await ask("/", {}, null)).status).toBe(304);
  expect((await ask("/chat", {}, "42")).status).toBe(304);
});

test("#2340 AC-5: a page with a newer list, or none it could read, is served and not stored", async () => {
  for (const body of [homeHtml("43"), homeHtml("unread")]) {
    const h = armoryHarness({ value: null }, { value: "42" });
    h.setBody(() => body);
    const refresh = vi.fn();
    Object.assign(h.lookups, { refresh });
    expect(await (await h.get("/")).text(), body).toBe(body);
    expect(h.store.entries.size, body).toBe(0);
    expect(refresh, body).not.toHaveBeenCalled();
  }
});

test("#2340 AC-5: a list that names no number is rendered again; that new render is served, and stored only with the number", async () => {
  for (const [fresh, stored] of [[homeHtml("42"), 1], [homeHtml("43"), 0], [homeHtml("unknown"), 0], [homeHtml("unread"), 0]] as const) {
    const h = armoryHarness({ value: null }, { value: "42" });
    h.setBody(() => homeHtml("unknown", "hidden guild "));
    Object.assign(h.lookups, { refresh: async () => cachedPage(fresh) });
    const res = await h.get("/");
    expect([res.status, await res.text()]).toEqual([200, fresh]);
    expect(h.store.entries.size, fresh).toBe(stored);
  }
});

test("#2340 AC-3: a HEAD with an unrelated cookie uses the shared copy; one with a session or Authorization never does", async () => {
  for (const path of ["/", "/chat"]) {
    const h = armoryHarness();
    h.setBody(() => homeHtml("41"));
    await h.get(path);
    const head = await h.get(path, { method: "HEAD", headers: { cookie: "cf_clearance=x; theme=dark" } });
    expect([hit(head), await head.text()], path).toEqual([true, ""]);
    expect(h.seen, path).toHaveLength(1);
    const private_ = [...ARMORY_SESSION_COOKIES.map((c) => ({ cookie: `theme=dark; ${c}=abc` })), { authorization: "Bearer x" }] as Record<string, string>[];
    for (const [i, headers] of private_.entries()) {
      expect(hit(await h.get(path, { method: "HEAD", headers })), path).toBe(false);
      expect(h.seen, path).toHaveLength(i + 2);
      expect(h.seen.at(-1)!.method, path).toBe("HEAD");
    }
  }
});

test("#2340 AC-5: without the counter / is served as before and nothing is stored; /chat needs no counter", async () => {
  for (const value of [null, new Error("down")]) {
    const h = armoryHarness({ value: null }, { value });
    h.setBody(() => homeHtml("41"));
    expect((await h.get("/")).status).toBe(200);
    expect(h.store.entries.size).toBe(0);
    await h.get("/chat");
    expect(hit(await h.get("/chat"))).toBe(true);
  }
});

test("#2340: with the guild pages off the home page has no list to go stale and is shared", async () => {
  const h = armoryHarness();
  h.setBody(() => homeHtml("none"));
  await h.get("/");
  expect(hit(await h.get("/"))).toBe(true);
});

test("#2340 AC-7: a page drawn while a read failed is kept for the degraded minute at most", async () => {
  for (const path of ["/", "/chat"]) {
    const h = armoryHarness();
    h.setBody(() => homeHtml("41", '<meta name="everloot-degraded" content="1"/>'));
    await h.get(path);
    const [copy] = [...h.store.entries.values()];
    expect(copy.headers.get("cache-control"), path).toBe(`public, max-age=${DEGRADED_TTL}`);
  }
});

test("#2340 AC-3: an answer with a cookie, a redirect or an error on / and /chat is never stored", async () => {
  const cdn = { "cdn-cache-control": "max-age=300", "content-type": "text/html" };
  for (const path of ["/", "/chat"]) {
    for (const answer of [
      () => new Response(homeHtml("41"), { headers: { ...cdn, "set-cookie": "a=1" } }),
      () => new Response(null, { status: 307, headers: { ...cdn, location: "/home" } }),
      () => new Response("error", { status: 500, headers: cdn }),
    ]) {
      const store = fakeStore(), ctx = fakeContext();
      await cachedResponse(new Request(`${ARMORY}${path}`), VERSIONS, async () => answer(), store, ctx, { hideRevision: async () => "41" });
      await Promise.all(ctx.waits);
      expect(store.entries.size, path).toBe(0);
    }
  }
});

test("#2340 AC-6: both keys follow the build, and /chat follows the data its icons come from", () => {
  for (const path of ["/", "/chat"]) {
    expect(cacheVersionFor(path, { ...VERSIONS, template: "t2" }), path).not.toBe(cacheVersionFor(path, VERSIONS));
    expect(cacheVersionFor(path, { ...VERSIONS, data: "d2" }), path).not.toBe(cacheVersionFor(path, VERSIONS));
  }
  expect([edgePathClass("/"), edgePathClass("/chat"), edgePathClass("/chat/abc")]).toEqual(["home", "chat", "private"]);
});
