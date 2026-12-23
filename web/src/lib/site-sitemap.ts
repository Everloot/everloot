import { MetadataRoute } from "next";
import { LAUNCH } from "@/data/wow-forever";
import { FAMILIES } from "@/data/families";
import { tools, toolHref } from "@/data/tools";
import { allDocsPages } from "@/lib/docs/nav";
import { MAP_DATA_EXTRACTED_AT, TALENT_DATA_EXTRACTED_AT } from "@/lib/build-stamp";
import { loadTimeline, loadWriteups, postPath, writeupFor } from "@/lib/changes";
import { classesIndexable, hubIndexable as classHubIndexable } from "@/lib/class-hub";
import { chooserIndexable, loadChooser } from "@/lib/class-chooser-file";
import { zoneCoverageHref } from "@/lib/coverage-view";
import { guideFreshness, guideIndexable } from "@/lib/guide-freshness";
import { guideHref, loadGuides, publishedGuides } from "@/lib/guides";
import { DISENCHANT_OR_SELL_HREF, DISENCHANT_OR_SELL_REVIEW } from "@/app/guides/disenchant-or-sell/review";
import { GATHERING_GOLD_HREF, GATHERING_GOLD_REVIEW } from "@/app/guides/gathering-for-gold/review";
import { TALENT_CLASSES, loadCatalog as loadTalentCatalog } from "@/lib/talents/catalogs";
import { PUBLISHED_CHANGES, classTalentChanges } from "@/lib/talents/freshness-records";
import { CLIENT_LAYER } from "@kb/client-layer-file";
import { CLIENT_TAXONOMY, categoryNamedEnough, itemsHref } from "@/lib/items";
import { DATABASE_HUB_PATHS } from "@/lib/database-hubs";
import { bossPaths, instancePaths } from "@/lib/database-sitemap";
import { currencyEntries, currencyHref, mountEntries, mountHref, petEntries, petHref } from "@/lib/collectibles";
import { holidayEntries, holidayHref, petFamilyEntries, petFamilyHref } from "@/lib/world-events";
import { loadSightings } from "@/lib/instances";
import { loadListNames } from "@/lib/item-view";
import { achievementHref, achievementRows, chainHref, factionHeaderOnly, factionHref, listedChains, loadCatalog, titleHref, titleRows } from "@/lib/completion-lists";
import { loadWorldFacts } from "@/lib/rollup-compute";
import { RANKINGS, hubIndexable, loadRankingWeeks, rankingIndexable, rankingPath, rankingView } from "@/lib/rankings";
import { hasConfirmed, hasContent, publicZones, zoneContents, zoneHref } from "@/lib/zones";
import { loadNews, newsSitemapPaths } from "@/lib/news";
import { wikiSitemapPaths } from "@/lib/wiki";
import { LEGACY_PERKS } from "@/data/game-data/legacy-perks";
import { CLIENT_PROFESSIONS, professionHref, RECIPES_EXTRACTED_AT } from "@/lib/professions";
import { approvedAddonNames } from "@/data/addon-repos";

const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://everloot.app";

/**
 * A page gets a lastModified only when the site knows one: the newest change entry for /changes, the build's
 * extraction date for the pages drawn from the game files, the day the launch sentence was read for
 * /wow-forever. Every other page has none, because a made-up date teaches crawlers to ignore the field.
 *
 * Null when the world facts, the census, the instance store or the item names cannot be read: the zone, ranking,
 * dungeon or item category pages would be missing, and the route answers 503 (uncached) rather than a shorter
 * sitemap the CDN keeps for an hour, as the database sitemap does.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap | null> {
  const staticRoutes = ["/", "/wow-forever", "/methodology", "/about", "/privacy", "/terms", "/security", "/accessibility", "/contact", "/addon", "/lore", "/lore/coverage", "/changes", "/map", "/map/eastern-kingdoms", "/map/kalimdor", ...DATABASE_HUB_PATHS, "/database/recent", "/tools", "/tools/guild-board", "/tools/auctions", "/tools/gold-ledger", "/tools/legacy", "/addons", "/addons/popular", "/census", "/addons/ecosystem", "/addons/polestar", "/addons/polestar/packs", "/addons/polestar/wanted", "/chat"];
  // Each addon profile that exists: the owner-approved names (src/data/addon-repos.ts). An addon the installs report
  // but the owner has not approved has no page, so it is not listed. Polestar's profile is its guide page above.
  const addonRoutes = approvedAddonNames().filter((name) => name.toLowerCase() !== "polestar").map((name) => `/addons/${encodeURIComponent(name)}`);

  const talentRoutes = TALENT_CLASSES.map((slug) => `/tools/talents/${slug}`);
  // Item categories from the client layer: each class and subclass that holds items, first page only, and only
  // once half that page has a name (the page itself says noindex until then).
  const { named, degraded } = await loadListNames();
  if (degraded) return null;
  const itemRoutes = CLIENT_TAXONOMY.classes.filter((c) => c.items > 0).flatMap((c) => [
    ...(categoryNamedEnough(c.id, undefined, named) ? [itemsHref(c.slug)] : []),
    ...CLIENT_TAXONOMY.subclasses.filter((s) => s.classId === c.id && s.items > 0 && categoryNamedEnough(c.id, s.id, named)).map((s) => itemsHref(c.slug, s.slug)),
  ]);
  // Zone pages with something on them, like the item categories: one with nothing yet says noindex itself. The page
  // counts the players' treasures and entrances too, so it is asked with the same sightings.
  const [world, seen] = await Promise.all([loadWorldFacts(), loadSightings()]);
  if (world.unreachable || seen.unreachable) return null;
  const contents = zoneContents(world, undefined, seen);
  const zoneRoutes = publicZones().filter((z) => hasContent(contents.get(z.mapId))).map((z) => zoneHref(z.mapId, z.name));
  // A zone's coverage page once players have confirmed something there, as its own robots ask.
  const coverageRoutes = publicZones().filter((z) => hasConfirmed(contents.get(z.mapId))).map(zoneCoverageHref);
  // Each dungeon and raid page, under the rule its page states (lib/database-sitemap.ts).
  const instanceRoutes = [...instancePaths(seen), ...bossPaths(seen)];
  // Achievement, faction, title and quest chain pages exist only for entries three players reported, so each listed one has content.
  const catalog = await loadCatalog();
  const catalogRoutes = catalog ? [...achievementRows(catalog.achievements).map((a) => achievementHref(a.achievementId, a.name)), ...catalog.factions.filter((f) => !factionHeaderOnly(f)).map((f) => factionHref(f.factionId, f.name)), ...titleRows(catalog.titles).map((t) => titleHref(t.titleId, t.name)), ...listedChains(catalog.chains).map((c) => chainHref(c.questLineId, c.name))] : [];
  // Mount, companion pet and currency pages: one per entry the game files list, each with its facts. A toy's page is its item page.
  const collectibleRoutes = [
    ...(mountEntries() ?? []).map((m) => mountHref(m.id, m.name)), ...(petEntries() ?? []).map((p) => petHref(p.id, p.name)),
    ...(currencyEntries() ?? []).map((c) => currencyHref(c.id, c.name)),
  ];
  // Holiday and hunter pet family pages: one per entry the game files list.
  const eventRoutes = [...(holidayEntries() ?? []).map((h) => holidayHref(h.id, h.name)), ...(petFamilyEntries() ?? []).map((f) => petFamilyHref(f.id, f.name))];
  // The rankings hub and each unfiltered ranking, once it asks to be indexed (10 ranked rows).
  const rankings = await loadRankingWeeks();
  if (rankings.unreachable) return null;
  const rankingRoutes = [
    ...(hubIndexable(rankings.weeks) ? ["/rankings"] : []),
    ...RANKINGS.filter((def) => rankingIndexable(rankingView(def, rankings.weeks))).map((def) => rankingPath(def.slug)),
  ];
  // Each guide by the rule its page's robots use, read against its class's tree and the published change records;
  // the guide index once it lists one. The class hubs once they list a published guide, as their own robots say.
  const guides = loadGuides();
  const today = new Date().toISOString().slice(0, 10);
  const indexedGuides = (await Promise.all(publishedGuides(guides).map(async (g) => {
    const catalog = await loadTalentCatalog(g.classSlug);
    return guideIndexable(g, guideFreshness(g, catalog, classTalentChanges(PUBLISHED_CHANGES, catalog.classId), today)) ? [g] : [];
  }))).flat();
  const indexedWiki = wikiSitemapPaths();
  const guideRoutes: { path: string; lastModified?: Date }[] = [
    ...(indexedGuides.length || indexedWiki.length ? [{ path: "/guides" }] : []),
    ...indexedGuides.map((g) => ({ path: guideHref(g.slug), lastModified: g.reviewed ? new Date(g.reviewed.on) : undefined })),
  ];
  if (DISENCHANT_OR_SELL_REVIEW) guideRoutes.push({ path: DISENCHANT_OR_SELL_HREF, lastModified: new Date(DISENCHANT_OR_SELL_REVIEW.on) });
  const classRoutes = classesIndexable(guides) ? ["/classes", ...TALENT_CLASSES.filter((slug) => classHubIndexable(slug, guides)).map((slug) => `/classes/${slug}`)] : [];
  // The class chooser once both its files are reviewed, as its robots say. The group planner says noindex as built.
  const chooserRoutes = chooserIndexable(loadChooser()) ? ["/classes/choose"] : [];
  // Each profession the game files list, with its recipes.
  const professionRoutes = CLIENT_PROFESSIONS.map((p) => professionHref(p.slug));
  const toolRoutes = tools.filter((tool) => !tool.private && !tool.hidden && tool.status !== "coming-soon").map(toolHref)
    .filter((path) => path !== "/rankings" || hubIndexable(rankings.weeks));
  const paths = [...new Set([...staticRoutes, ...addonRoutes, ...rankingRoutes, ...talentRoutes, ...professionRoutes, ...classRoutes, ...chooserRoutes, ...itemRoutes, ...zoneRoutes, ...coverageRoutes, ...instanceRoutes, ...catalogRoutes, ...collectibleRoutes, ...eventRoutes, ...toolRoutes, ...allDocsPages().map((page) => page.href)])];

  const timeline = await loadTimeline();
  const newestChange = timeline[0]?.at;
  // A blue post's page only once it carries our reviewed write-up (it says noindex until then), dated by the review.
  const writeups = loadWriteups();
  const postRoutes = timeline.flatMap((e) => {
    const w = writeupFor(e, writeups);
    const path = w && postPath(e);
    return path ? [{ url: `${baseUrl}${path}`, lastModified: new Date(w.reviewed.on) }] : [];
  });
  const modified = (path: string): Date | undefined => {
    if (path === "/changes") return newestChange ? new Date(newestChange) : undefined;
    if (path === "/map" || path.startsWith("/map/")) return MAP_DATA_EXTRACTED_AT;
    if (path.startsWith("/database/items")) return new Date(CLIENT_LAYER.build.extractedAt);
    if (path === "/tools/raid" || path === "/tools/talents" || path.startsWith("/tools/talents/")) return TALENT_DATA_EXTRACTED_AT;
    if (path === "/tools/legacy") return new Date(LEGACY_PERKS.build.extractedAt);
    if (path.startsWith("/tools/professions/")) return RECIPES_EXTRACTED_AT;
    if (path === "/wow-forever") return new Date(LAUNCH.checkedOn);
    return undefined;
  };

  return [
    ...paths.map((path) => {
      const lastModified = modified(path);
      return { url: `${baseUrl}${path}`, ...(lastModified ? { lastModified } : {}) };
    }),
    ...postRoutes,
    ...FAMILIES.map((family) => ({ url: `${baseUrl}/guilds/${family.slug}` })),
    // Each indexable wiki article, dated by the day a maintainer reviewed it.
    ...indexedWiki.map(({ path, lastModified }) => ({ url: `${baseUrl}${path}`, ...(lastModified ? { lastModified } : {}) })),
    // The news hub and each published post, dated by the day the post last changed.
    ...newsSitemapPaths(loadNews(), new Date()).map(({ path, lastModified }) => ({ url: `${baseUrl}${path}`, ...(lastModified ? { lastModified } : {}) })),
    // The guide index and each indexed guide, dated by the review of the version it shows.
    ...guideRoutes.map(({ path, lastModified }) => ({ url: `${baseUrl}${path}`, ...(lastModified ? { lastModified } : {}) })),
    // The gathering cheat sheet once reviewed, as its robots say, dated by the review.
    ...(GATHERING_GOLD_REVIEW ? [{ url: `${baseUrl}${GATHERING_GOLD_HREF}`, lastModified: new Date(GATHERING_GOLD_REVIEW.on) }] : []),
  ];
}
