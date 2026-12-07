import { expect, test, vi } from "vitest";
import { classContextParams } from "./class-context";
import { AUCTION_PARAMS, DEGRADED_TTL, ITEM_LIST_PARAMS, cacheCopy, cacheVersionFor, cachedResponse, canonicalDatabaseRequest, edgeCacheKey, edgeCacheable, edgeDegraded, edgeTtl, facetLimit, forCache, fromCache, isPrivatePath, lightHead, versionsComplete, withoutCredentials } from "./cf-edge-cache";
import { itemIdParam, slugParam } from "./auction-house";
import { ahHref } from "../app/tools/auctions/browse";
import { BINDINGS, ITEM_SORTS, QUALITY_SLUGS, SLOT_SLUGS, SOURCES, UNRECORDED, itemFacets, itemsHref } from "./items";
import { NPC_CREATURE_TYPES, NPC_RANKS } from "@kb/world-pages";
import { npcTypeParam } from "../app/database/npcs/relations";
import { COVERAGE_SORTS } from "./coverage-view";
import {
  ITEM_BINDING_SLUGS, ITEM_PROFESSION_SLUGS, ITEM_QUALITY_SLUGS, ITEM_SLOT_SLUGS, ITEM_SORT_KEYS, ITEM_SOURCE_SLUGS,
  COVERAGE_SORT_KEYS, ITEM_FACET_PARAMS, MAX_ITEM_FACETS, NPC_RANK_SLUGS, NPC_TYPE_SLUGS, databaseKeyQuery, itemFacetCount,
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
  for (const path of ["/chat", "/chat/abc", "/account", "/settings", "/tools/builds", "/tools/builds/12", "/tools/alts", "/guides/write", "/ops", "/ops/contributors", "/api/ops/summary"]) {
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

test("the corpus feed keeps only kinds/offset/limit, canonicalised the way its route reads them", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  const plain = key("https://everloot.app/api/corpus/public");
  // A caller's tag, a cache buster or any other parameter the route never reads is not part of the entry.
  expect(key("https://everloot.app/api/corpus/public?utm_source=x&x=1")).toBe(plain);
  // Kinds are trimmed, deduplicated and sorted; numeric pagination drops leading zeros.
  expect(key("https://everloot.app/api/corpus/public?kinds=loot,auction_scan&offset=00&limit=01"))
    .toBe(key("https://everloot.app/api/corpus/public?limit=1&kinds=auction_scan,loot&offset=0"));
  expect(key("https://everloot.app/api/corpus/public?kinds=%20loot%20,loot&limit=1")).toBe(key("https://everloot.app/api/corpus/public?kinds=loot&limit=1"));
  // Only the first repeated value is read, so it is the one in the key.
  expect(key("https://everloot.app/api/corpus/public?kinds=a&kinds=b")).toBe(key("https://everloot.app/api/corpus/public?kinds=a"));
  expect(key("https://everloot.app/api/corpus/public?offset=1&offset=2")).toBe(key("https://everloot.app/api/corpus/public?offset=1"));
  // Meaningful values stay apart, and an empty value is a different (400) request, never the whole corpus.
  expect(key("https://everloot.app/api/corpus/public?kinds=a,b")).not.toBe(key("https://everloot.app/api/corpus/public?kinds=a"));
  expect(key("https://everloot.app/api/corpus/public?offset=1")).not.toBe(key("https://everloot.app/api/corpus/public?offset=0"));
  expect(key("https://everloot.app/api/corpus/public?kinds=")).not.toBe(plain);
  expect(key("https://everloot.app/api/corpus/public?offset=")).not.toBe(plain);
  // The route's kind allow-list is case-sensitive, so two spellings are two answers.
  expect(key("https://everloot.app/api/corpus/public?kinds=LOOT")).not.toBe(key("https://everloot.app/api/corpus/public?kinds=loot"));
});

test("every parameter the item lists' own links write survives the key", () => {
  const href = itemsHref("armor", "cloth", {
    q: "x", slot: ["head"], quality: ["epic"], src: ["vendor"] as never, skill: "tailoring", crafted: true, reagent: true, set: true, seen: true,
    ilvl: { min: 10, max: 20 }, req: { min: 5, max: 5 }, bind: "pickup", dev: true, unnamed: true, sort: { key: "ilvl", desc: true }, page: 3,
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
    ilvl: { min: 10, max: 20 }, req: { min: 5, max: 5 }, bind: "pickup", dev: true, unnamed: true, sort: { key: "ilvl", desc: true }, page: 3, per: 25,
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


test("/api, /mcp and the corpus feed are unchanged by the database key, and RSC / _rsc still bypass it", () => {
  const key = (u: string) => edgeCacheKey(new Request(u), "v1").url;
  // A parameter an API route actually reads stays in the key; junk is already handled per-route, not by the database allow-list.
  expect(key("https://everloot.app/api/market/prices?house=horde&items=1,2&x=1")).not.toBe(key("https://everloot.app/api/market/prices?house=horde&items=1,2"));
  expect(key("https://everloot.app/api/corpus/public?kinds=loot&offset=0")).toBe(key("https://everloot.app/api/corpus/public?kinds=loot&offset=00&x=1"));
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
    q: "sword", house: "Horde", region: "us", ruleset: "pvp",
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

test("the corpus feed answers equivalent anonymous queries from one edge copy; a cookie or key still bypasses it", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  let rendered = 0;
  const handler = async () => {
    rendered++;
    return new Response(JSON.stringify({ ok: true, n: rendered }), {
      headers: {
        "content-type": "application/json",
        "cache-control": "public, max-age=60",
        "cdn-cache-control": "max-age=300, stale-while-revalidate=3600",
      },
    });
  };
  const first = await cachedResponse(new Request("https://everloot.app/api/corpus/public?kinds=loot,auction_scan&offset=00&limit=01&x=1"), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  const firstBody = await first.text();
  const second = await cachedResponse(new Request("https://everloot.app/api/corpus/public?offset=0&limit=1&kinds=auction_scan,loot&utm_source=x"), VERSIONS, handler, store, ctx);
  expect(rendered).toBe(1);
  expect(second.headers.get("x-everloot-edge-cache")).toBe("HIT");
  expect(await second.text()).toBe(firstBody);
  // A page that is not the same (another kind) is its own entry.
  await cachedResponse(new Request("https://everloot.app/api/corpus/public?kinds=loot&limit=1"), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  expect(rendered).toBe(2);
  // A cookie or an API key is never answered from the shared copy.
  for (const header of ["cookie", "authorization"]) {
    const res = await cachedResponse(new Request("https://everloot.app/api/corpus/public?kinds=loot&limit=1", { headers: { [header]: "private" } }), VERSIONS, handler, store, ctx);
    expect(res.headers.get("x-everloot-edge-cache"), header).toBeNull();
  }
  expect(rendered).toBe(4);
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
    "https://everloot.app/me", "https://everloot.app/account", "https://everloot.app/chat", "https://everloot.app/home",
    "https://everloot.app/search/people", "https://everloot.app/search/people?q=thrall",
    "https://everloot.app/tools/collections", "https://everloot.app/tools/gold-ledger", "https://everloot.app/tools/alts",
    // A protected page inside the public catalog or auction tree keeps its credentials even though its siblings drop theirs.
    "https://everloot.app/tools/bags/value", "https://everloot.app/tools/auctions/activity",
    "https://everloot.app/blizzard-auctions", "https://everloot.app/rankings", "https://everloot.app/players",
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
  const chat = new Request("https://everloot.app/chat", { headers: { cookie: "_ga=analytics" } });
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

/** Real URLs a scraper sent on 2026-12-07 (Workers Observability): random combinations of the filters the list really reads. */
const SCRAPER_URLS = [
  "/database/items/weapons/one-handed-swords?bind=pickup&dev=1&ilvl=11-20&reagent=1&req=41-50&skill=engineering&slot=thrown&src=object",
  "/database/items/weapons/two-handed-swords?bind=none&ilvl=1-10&reagent=1&req=31-40&set=1&slot=two-hand%2Cone-hand%2Cranged%2Cthrown&src=vendor",
  "/database/items/weapons/one-handed-swords?bind=use&ilvl=61-70&req=51-60&set=1&slot=tabard%2Cfinger%2Cranged",
  "/database/items/weapons/two-handed-swords?bind=quest&dev=1&ilvl=51-60&quality=poor%2Ccommon%2Cepic&req=21-30&skill=blacksmithing",
  "/database/items/weapons/two-handed-swords?bind=use&ilvl=21-30&req=51-60&set=1&skill=engineering&slot=back",
  "/database/items?bind=quest&req=21-30&set=1&slot=tabard%2Cfinger%2Cneck%2Cheld-in-off-hand%2Cthrown&src=drop",
  "/database/items/weapons/one-handed-swords?bind=pickup&dev=1&ilvl=71-80&req=11-20&set=1&slot=chest%2Cheld-in-off-hand%2Cthrown&src=drop&unnamed=1",
];

test("every narrowing parameter an item list reads is counted, and nothing else", () => {
  for (const name of ITEM_FACET_PARAMS) expect(ITEM_LIST_PARAMS.has(name), name).toBe(true);
  for (const name of ["q", "sort", "page", "per", "class", "level", "role"]) expect(ITEM_FACET_PARAMS.has(name), name).toBe(false);
});

test("a scraper's random filter combinations are answered 429 without rendering or storing, even with its clearance cookie", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  const handler = vi.fn(async () => cachedPage("<html>page</html>"));
  for (const url of SCRAPER_URLS) {
    const res = await cachedResponse(new Request(`https://everloot.app${url}`, { headers: { cookie: "cf_clearance=abc", referer: "https://everloot.app/", "sec-fetch-site": "same-origin" } }), VERSIONS, handler, store, ctx);
    expect(res.status, url).toBe(429);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("retry-after")).toBe("3600");
    expect(res.headers.get("x-everloot-edge-cache")).toBe("FACET-LIMIT");
  }
  await Promise.all(ctx.waits);
  expect(handler).not.toHaveBeenCalled();
  expect(store.entries.size).toBe(0);
  // HEAD gets the same status and no body.
  const head = await cachedResponse(new Request(`https://everloot.app${SCRAPER_URLS[0]}`, { method: "HEAD" }), VERSIONS, handler, store, ctx);
  expect(head.status).toBe(429);
  expect(await head.text()).toBe("");
});

test("a visitor's own filters are still rendered and cached: up to the limit, whatever the values and order", async () => {
  expect(MAX_ITEM_FACETS).toBe(3);
  const store = fakeStore();
  const ctx = fakeContext();
  const handler = vi.fn(async () => cachedPage("<html>page</html>"));
  const three = "/database/items/armor/plate?slot=head%2Cchest&quality=rare%2Cepic&ilvl=41-50";
  expect((await cachedResponse(new Request(`https://everloot.app${three}`), VERSIONS, handler, store, ctx)).status).toBe(200);
  await Promise.all(ctx.waits);
  const again = await cachedResponse(new Request("https://everloot.app/database/items/armor/plate?ilvl=41-50&quality=rare,epic&slot=head,chest&utm_source=x"), VERSIONS, handler, store, ctx);
  expect(again.headers.get("x-everloot-edge-cache")).toBe("HIT");
  expect(handler).toHaveBeenCalledTimes(1);
  // Sort, page, size, a name search and the class context are not narrowing filters.
  expect(itemFacetCount("/database/items/armor/plate", new URLSearchParams("slot=head&quality=rare&ilvl=41-50&sort=-ilvl&page=2&per=100&q=sword&class=warrior&level=60"))).toBe(3);
  // A name given with no value narrows nothing.
  expect(itemFacetCount("/database/items", new URLSearchParams("slot=&quality=&src=&ilvl=&req=&bind=&set=&seen=1"))).toBe(1);
  // Repeating one name is still one filter.
  expect(itemFacetCount("/database/items", new URLSearchParams("slot=head&slot=chest"))).toBe(1);
});

test("a longer link built by the list's own menus is still rendered; the same link from elsewhere is refused", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  const handler = vi.fn(async () => cachedPage("<html>page</html>"));
  const six = "/database/items/armor/plate?slot=head&quality=rare&src=drop&ilvl=41-50&req=41-50&bind=pickup";
  const get = (referer?: string) => cachedResponse(new Request(`https://everloot.app${six}`, { headers: referer ? { referer } : {} }), VERSIONS, handler, store, ctx);
  expect((await get("https://everloot.app/database/items/armor/plate?slot=head&quality=rare&src=drop&ilvl=41-50&req=41-50")).status).toBe(200);
  expect((await get("https://everloot.app/database/items")).status).toBe(200);
  for (const referer of [undefined, "https://everloot.app/", "https://everloot.app/database/npcs", "https://www.google.com/database/items", "https://evil.example/database/items", "not a url"]) {
    expect((await get(referer)).status, String(referer)).toBe(429);
  }
});

test("the 429 is a tiny noindex HTML page whose Show this list link is this URL, and a request with that list as Referer is rendered", async () => {
  const href = "https://everloot.app/database/items/armor/plate?slot=head&quality=rare&src=drop&ilvl=41-50";
  const store = fakeStore();
  const ctx = fakeContext();
  const handler = vi.fn(async () => cachedPage("<html>page</html>"));
  const res = await cachedResponse(new Request(href), VERSIONS, handler, store, ctx);
  expect(res.status).toBe(429);
  expect(res.headers.get("content-type")).toMatch(/^text\/html\b/);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("x-robots-tag")).toBe("noindex");
  expect(res.headers.get("x-everloot-edge-cache")).toBe("FACET-LIMIT");
  const html = await res.text();
  expect(html).toContain('name="robots" content="noindex"');
  expect(html).toContain('href="/database/items/armor/plate?slot=head&amp;quality=rare&amp;src=drop&amp;ilvl=41-50"');
  expect(html).toContain("Show this list");
  expect(html).not.toContain("slot=head&quality");
  expect(handler).not.toHaveBeenCalled();
  const passed = await cachedResponse(new Request(href, { headers: { referer: href } }), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  expect(passed.status).toBe(200);
  expect(handler).toHaveBeenCalledTimes(1);
});

test("an RSC navigation to a 4-filter list with a list Referer reaches the handler", async () => {
  const store = fakeStore();
  const ctx = fakeContext();
  const handler = vi.fn(async () => new Response("rsc", { headers: { "content-type": "text/x-component" } }));
  const url = "https://everloot.app/database/items/armor/plate?slot=head&quality=rare&src=drop&ilvl=41-50";
  const res = await cachedResponse(new Request(url, { headers: { rsc: "1", referer: "https://everloot.app/database/items/armor/plate" } }), VERSIONS, handler, store, ctx);
  await Promise.all(ctx.waits);
  expect(handler).toHaveBeenCalledTimes(1);
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("rsc");
  // RSC payloads bypass the shared cache, so nothing is stored under the HTML key.
  expect(store.entries.size).toBe(0);
});

test("one filter more than the limit is refused; other pages and routes are never touched", () => {
  const four = "slot=head&quality=rare&src=drop&ilvl=41-50";
  expect(facetLimit(new Request(`https://everloot.app/database/items/armor/plate?${four}`))?.status).toBe(429);
  expect(facetLimit(new Request(`https://everloot.app/database/items/armor/plate?${four.replace("&ilvl=41-50", "")}`))).toBeNull();
  // Not an item list: the other lists, one item's page, the API, the MCP server and the corpus feed.
  for (const path of ["/database/npcs", "/database/items/1234", "/api/items", "/mcp", "/api/corpus/public", "/tools/auctions"]) {
    expect(facetLimit(new Request(`https://everloot.app${path}?${four}`)), path).toBeNull();
  }
  // A POST is not a page view.
  expect(facetLimit(new Request(`https://everloot.app/database/items?${four}`, { method: "POST" }))).toBeNull();
});
