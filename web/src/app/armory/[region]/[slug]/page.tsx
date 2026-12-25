import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { trailFor } from "@/lib/breadcrumbs";
import { Card, Container, PageHeader, SectionHeading, Tabs } from "@/components/ui";
import ShowcaseSections from "@/components/showcase/ShowcaseSections";
import { FOOTER_LINE } from "@/lib/character-showcase";
import { playerPagesOn } from "@/lib/player-pages";
import {
  armoryCharacterPath, armoryGearPath, armoryGuildPath, armoryHidePath, armoryOn, classTokenOfName, isArmoryRegion, regionLabel, slugFromSegment, validArmorySlug,
} from "@/lib/armory";
import { loadingArt, loadItemSetNames, loadSiteAssets, unknownItemIcon } from "@/lib/game-assets";
import { itemSetOf } from "@/lib/item-sets";
import { CLIENT_LAYER } from "@kb/client-layer-file";
import { loadEquippedItems } from "@/lib/equipped-item-tips";
import { withFileLevels } from "@/lib/armory-file-levels";
import { publicArmoryLink } from "@/lib/armory-links";
import { Equipment, readTimes } from "../../profile";
import { CHARACTER_TABS, characterPanel, characterTabs, DEFAULT_TAB } from "../../character-tabs";
import { addonSighting } from "@/lib/character-match";
import { AddonSighting, CharacterOverview, DungeonRaidSlot, HeadNumbers, HowWeCount, SheetSummary } from "./sheet";
import {
  loadCharacter as load, loadProgression, loadRankHistory, loadRanks, rankBadges as badgesOf, sideReadFallback, sideReads, tabParts,
} from "./character-data";
import EdgeDegraded from "@/components/EdgeDegraded";
import LaterTab from "./later-tab";
import Portrait from "../../portrait";
import { CharacterCompletion, ProgressionSummary } from "./tracking";
import { addonProfile } from "../../addon-profile";
import { classText } from "@/app/players/player-view";
import { compareHref } from "../../compare/sides";
import { ArmoryCredit, armoryMetadata, link, newest, NOT_FOUND_METADATA, RegionRuleset, Unreachable } from "../../parts";
import { utcDay } from "@/lib/time";

/**
 * Rendered on request. The Worker's edge cache keys this page on the character's stored checked_at, read before the
 * cache lookup, so a hidden character is never served from a stored copy (src/lib/armory-cache-key.ts).
 */
export const dynamic = "force-dynamic";

type Params = { region: string; slug: string };

/** The page's reads that need only the region and slug; null for an address that is not a character's. */
function addressReads(region: string, segment: string) {
  const slug = slugFromSegment(segment);
  if (!isArmoryRegion(region) || slug === null || !validArmorySlug(slug)) return null;
  const progressionRead = loadProgression(region, slug);
  // Observed here so a page that ends in a 404 before awaiting it leaves no unhandled rejection; the page still awaits it.
  progressionRead.catch(() => {});
  // A slug is the first name and surname in lower case (characterSlugOf), so the addon-sighting search, which asks by
  // first name and matches in lower case, can start now. The page uses it only when the name read agrees.
  const name = slug.split("-")[0]!;
  return {
    name,
    sightingRead: addonSighting({ region, slug, name }),
    ranksRead: loadRanks(region, slug),
    rankHistoryRead: loadRankHistory(region, slug),
    linkRead: publicArmoryLink(region, slug).catch(sideReadFallback(null)),
    assetsRead: loadSiteAssets().catch(sideReadFallback(null)),
    progressionRead,
  };
}

export async function generateMetadata(props: { params: Promise<Params> }): Promise<Metadata> {
  if (!armoryOn()) return NOT_FOUND_METADATA;
  const { region, slug } = await props.params;
  const c = await load(region, slug);
  if (c === null) return NOT_FOUND_METADATA;
  if (c === "unreachable") return { title: "Character", robots: NOT_FOUND_METADATA.robots };
  return armoryMetadata({
    title: `${c.name} ${c.surname}, level ${c.level} ${c.race} ${c.class}`,
    description: `${c.name} ${c.surname}, a level ${c.level} ${c.race} ${c.class} on WoW: Forever ${regionLabel(c.region)} ${c.ruleset}: gear, item level and honorable kills from Blizzard's API.`,
    path: armoryCharacterPath(c.region, c.slug),
  });
}

export default async function ArmoryCharacterPage(props: { params: Promise<Params>; searchParams?: Promise<{ refresh?: string }> }) {
  if (!armoryOn()) notFound();
  const { region, slug } = await props.params;
  // The reads keyed by the address alone start with the character read instead of after it: one storage round trip
  // less. The character read still decides everything; for a missing or hidden one their answers are never used.
  const early = addressReads(region, slug);
  const c = await load(region, slug);
  if (c === null) notFound();
  if (c === "unreachable") {
    return (
      <Container width="reading">
        <PageHeader trail={trailFor("/armory")!} title="Character" />
        <div className="space-y-3">
          <Unreachable />
          <ArmoryCredit at={null} />
        </div>
      </Container>
    );
  }
  const path = armoryCharacterPath(c.region, c.slug);
  const fullName = `${c.name} ${c.surname}`;
  // Every read the first screen needs starts at once; none waits on another it does not use. A tab other than the
  // default one loads its own reads when it opens (./later-tab.tsx).
  // The character's own region and slug are the address's (the store matches on both), so the early reads are its reads.
  const { name, sightingRead, ranksRead, rankHistoryRead, linkRead, assetsRead, progressionRead } = early ?? addressReads(c.region, c.slug)!;
  const sighting = c.name.normalize("NFC").toLowerCase() === name ? sightingRead : addonSighting(c);
  const [ranks, rankHistory, associated, addon, assets, { tips, unknown, levels }, progression, seen, defaultParts, search, setNames] = await Promise.all([
    ranksRead,
    rankHistoryRead,
    linkRead,
    linkRead.then((a) => (a?.sharesData ? addonProfile(a.identity).catch(sideReadFallback(null)) : null)),
    assetsRead,
    // Armory page: gear cards from the tooltip lines Blizzard sent, where the read brought them.
    assetsRead.then((a) => loadEquippedItems(a, c.equipment, undefined, true)),
    progressionRead,
    sighting,
    tabParts(c, DEFAULT_TAB),
    props.searchParams,
    // The set names file only when a worn piece is in a set the game files list ("Name 3/8" under the gear).
    c.equipment.some((e) => itemSetOf(e.itemId)) ? loadItemSetNames(CLIENT_LAYER.build.version) : null,
  ]);
  // Items stored with no level (Blizzard stopped sending them, 2026-11-24/25) show the game files' level, and a missing
  // ranked item level and Gear Score are computed from those, each labelled, in the gear summary. The head and the ranks stay the stored row's.
  const shown = withFileLevels(c, (id) => levels.get(id));
  const race = assets?.races.get(c.race.toLowerCase());
  const classIcon = assets?.classes.get(c.class.toLowerCase())?.icon ?? undefined;
  const portrait = c.details?.avatar?.url ?? classIcon ?? (c.gender === "FEMALE" ? race?.female : race?.male) ?? null;
  const portraitRender = c.details?.avatar?.render;
  const render = portraitRender?.startsWith(`https://render.worldofwarcraft.com/forever-${c.region}/`) ? portraitRender : undefined;
  const refresh = search?.refresh;
  const refreshMessages: Record<string, string> = {
    queued: "Refresh requested. Check Last read for the latest Blizzard update.",
    "queued-already": "A refresh was already queued when you clicked. Check Last read for the latest Blizzard update.",
    cooldown: "This character was checked within the last hour. Try again later.",
    unavailable: "This character cannot be refreshed right now.",
    limit: "Too many requests from this connection. Try again later.",
    storage: "We could not queue a refresh. Try again in a moment.",
  };
  const lastRead = newest(readTimes(c));
  const rankBadges = badgesOf(shown.trusted, ranks, rankHistory);
  const unknownIcon = assets ? unknownItemIcon(assets.base) : null;
  const addonSeenLately = playerPagesOn() && c.addonSeen && Date.now() - Date.parse(c.addonSeen) < 30 * 86_400_000;
  const action = `inline-flex min-h-11 items-center text-meta ${link}`;
  // Read after every side read above has settled: one that gave up keeps this copy out of the edge cache.
  const degraded = sideReads().failed;

  const gear = <div className="space-y-4">
    <Equipment character={shown.character} tips={tips} unknownIcon={unknownIcon} unknown={unknown} fromFiles={shown.fromFiles} heading="hidden"
      setNames={(id) => setNames?.names.get(id)} center={<SheetSummary character={c} lastLogin={utcDay(c.lastLogin)} view={shown} />} gearHref={armoryGearPath(c.region, c.slug)} />
    <ProgressionSummary data={progression.dungeons} instances={progression.instances} now={new Date()} links={progression.links}
      thumbnailFor={(id) => {
        const art = loadingArt(assets, id);
        return art?.small?.url ?? art?.url;
      }} />
    <CharacterCompletion character={c} />
    <CharacterOverview character={c} />
    <DungeonRaidSlot data={progression.dungeons} href="#progress" character={c} />
  </div>;

  return (
    <Container width="data">
      <EdgeDegraded when={degraded} />
      <article className="space-y-2 sm:space-y-4">
        <div data-character-head className="rounded-card border border-line border-t-2 border-t-accent bg-panel px-3 pt-2.5 sm:px-4 sm:pt-3">
          <div className="flex flex-col gap-1.5 pb-1.5 sm:gap-3 sm:pb-3 lg:flex-row lg:items-start">
            <div className="flex min-w-0 flex-1 items-start gap-3 sm:gap-4 [&_[data-page-header]]:mb-0">
              <Portrait key={portrait} src={portrait} fallback={classIcon} name={c.name} />
              <div className="min-w-0 flex-1">
                <PageHeader
                  trail={[...trailFor("/armory")!, { name: fullName, path }]}
                  title={<span className={classText(classTokenOfName(c.class))}>{fullName}</span>}
                  lede={<>
                    Level {c.level} {c.race} {c.class}
                    {c.guildName && <> · {c.guildSlug
                      ? <Link href={armoryGuildPath(c.region, c.guildSlug)} className={`relative before:absolute before:-inset-y-3 before:inset-x-0 before:content-[''] ${link}`}>{c.guildName}</Link>
                      : c.guildName}</>}
                  </>}
                  meta={<>
                    <RegionRuleset region={c.region} ruleset={c.ruleset} />
                    <span className="text-fg-2">{c.faction}</span>
                  </>}
                />
              </div>
            </div>
            <HeadNumbers character={shown.trusted} stored={c} computed={shown.computed} ranks={rankBadges} />
          </div>
          <div className="flex flex-wrap items-start gap-x-6 border-t border-line">
            <HowWeCount character={shown.character} numbers={{ stored: c, view: shown }} lastRead={lastRead} now={Date.now()} computed={shown.computed} ranks={rankBadges} />
            <div data-character-actions className="flex min-h-11 flex-wrap items-center gap-x-4 max-sm:w-full max-sm:justify-between">
              <form action={`${path}/refresh`} method="post"><button type="submit" className="btn btn-sm tap-44"><span>Update<span className="max-sm:sr-only"> character</span></span></button></form>
              <Link href={compareHref({ region: c.region, slug: c.slug })} className={action}><span>Compare<span className="max-sm:sr-only"> with…</span></span></Link>
              <a href={`https://worldofwarcraft.blizzard.com/forever/${c.region}/armory/character/${encodeURIComponent(c.slug)}`} className={action}>Blizzard armory</a>
              {render && <a href={render} className={action}><span className="max-sm:sr-only">Full portrait</span><span aria-hidden="true" className="sm:hidden">Portrait</span></a>}
            </div>
          </div>
        </div>

        {refresh && refreshMessages[refresh] && <p role="status" className="text-sm text-fg-2">{refreshMessages[refresh]}</p>}

        <section id="character-details" aria-label="Character details" tabIndex={-1} className="relative scroll-mt-24">
          {/* Keep each tab's shareable hash at the strip, even when its panel has not loaded yet. */}
          {["gear", ...CHARACTER_TABS.map(([id]) => id)].map((id) => <span key={id} id={id} className="absolute inset-x-0 top-0 scroll-mt-24" aria-hidden="true" />)}
          <Tabs
            label={`${fullName}: character sheet`}
            tabs={[
              { id: "gear", label: "Gear", panel: gear },
              ...characterTabs(c, {}, (id) => (id === DEFAULT_TAB ? characterPanel(c, id, defaultParts) : <LaterTab region={c.region} slug={c.slug} tab={id} />)),
            ]}
          />
        </section>

        {(associated || addonSeenLately) && <div data-character-links className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          {associated && <Link href={associated.path} className={`inline-flex min-h-11 items-center ${link}`}>{associated.sharesData ? "Shares addon data" : "Linked character"}</Link>}
          {addonSeenLately && <span className="text-meta text-muted">Seen in addon uploads <span className="font-mono tabular-nums">{c.addonSeen}</span></span>}
        </div>}

        {seen && <AddonSighting seen={seen} />}

        {addon && <section aria-labelledby="armory-addon" className="space-y-6 border-t border-line pt-8">
          <SectionHeading id="armory-addon">Shared through the Everloot addon</SectionHeading>
          <ShowcaseSections showcase={addon} preview={false} />
          <p className="text-sm text-fg-2">{FOOTER_LINE}</p>
        </section>}

        <footer className="space-y-3">
          <Card className="text-sm text-fg-2">
            <p>
              Is this your character, and do you want it off Everloot?{" "}
              <Link href={armoryHidePath({ region: c.region, name: c.name, surname: c.surname })} rel="nofollow" className={link}>Hide this character</Link>.
              No account is needed. <Link href="/privacy#armory" className={link}>Privacy policy</Link>.
            </p>
          </Card>
          <ArmoryCredit at={lastRead} />
        </footer>
      </article>
    </Container>
  );
}
