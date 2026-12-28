import Link from "@/components/Link";
import type { Metadata } from "next";
import EdgeDegraded from "@/components/EdgeDegraded";
import JsonLd from "@/components/JsonLd";
import { Card, Container, Disclosure, EmptyState, Field, PageHeader, SectionHeading } from "@/components/ui";
import { armoryOn } from "@/lib/armory";
import { armoryHideRevisionLookup } from "@/lib/armory-cache-key";
import { dataAgeLabel } from "@/lib/data-age";
import { censusIcons } from "@/lib/census-media";
import { guildNamePrefix } from "@kb/guild-identity";
import { findGuilds } from "@/lib/guild-merge";
import { guildIndexingOn, guildSegment, guildsOn, loadGuildRealms, loadRealmPage, raidsOpen } from "@/lib/guilds";
import { realmSlugOf, type GuildRealm } from "@/lib/player-store";
import { leaderboardRegion, loadLeaderboards } from "@/lib/leaderboards";
import {
  COLLECTING_LINE, RANKINGS, hubIndexable, hubMetrics, itemListJsonLd, loadRankingWeeks, rankingPath, rankingView, topMovers, weeklyCharacters,
} from "@/lib/rankings";
import { playerPagesOn } from "@/lib/player-pages";
import { pageMetadata } from "@/lib/seo";
import { STORAGE_UNREACHABLE } from "@/lib/upload-store";
import GuildSection, { type GuildSearchView } from "./guild-section";
import { BestOfClass, BoardCards, GuildBoards, RegionTabs } from "./leaderboards";
import { HowItCounts, MetricTiles, Movers, ONE_WEEK_LINE, RankCard, RankingRail, StackedWeeks, StartState, WeeklyTotals } from "./parts";

export const dynamic = "force-dynamic";

const DESCRIPTION =
  "WoW Forever rankings: characters by item level, Gear Score and honorable kills, guilds by name, gear and progression, and the most played classes, races and factions week by week from the Everloot census.";
const jump = "inline-flex min-h-11 items-center text-sm text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";

/** Whether the boards the hub shows may be indexed: never Blizzard's, and the ladder only when the guild pages are. */
const hubBoardsIndexable = () => !armoryOn() && (!guildsOn() || guildIndexingOn());

type Search = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export async function generateMetadata(props: { searchParams?: Promise<Search> }): Promise<Metadata> {
  const search = await props.searchParams;
  const { weeks, unreachable } = await loadRankingWeeks();
  // With the armory on the hub shows Blizzard's boards, which stay out of search engines as every armory page does;
  // the ladder's guild names follow the guild pages' own indexing switch.
  // A guild search is a view of the hub, never a page of its own in search engines.
  const searched = Boolean(first(search?.guild) || first(search?.realm));
  const index = !searched && hubBoardsIndexable() && !unreachable && hubIndexable(weeks);
  return {
    ...pageMetadata({ title: "WoW Forever Rankings", description: DESCRIPTION, path: "/rankings" }),
    ...(index ? {} : { robots: { index: false, follow: true } }),
  };
}

type Realms = Awaited<ReturnType<typeof loadGuildRealms>>;

/**
 * The realm an address names: a realm on the list by its lossless segment (guildSegment), else by its realm slug while
 * that names one realm on the list, else the realm the players table keeps under that slug, so a redirected
 * /guilds/<realm> address finds its realm whether or not the list shows it. Null for none.
 */
async function realmFromAddress(raw: string, realms: Realms): Promise<GuildRealm | null> {
  const wanted = raw.normalize("NFC").trim().toLowerCase();
  if (!wanted) return null;
  const listed = realms?.find((r) => guildSegment(r.realm) === wanted);
  if (listed) return listed;
  const bySlug = realms?.filter((r) => realmSlugOf(r.realm) === wanted) ?? [];
  if (bySlug.length === 1) return bySlug[0]!;
  if (bySlug.length > 1) return null;
  const page = await loadRealmPage(wanted).catch(() => null);
  return page && page !== "unreachable" ? { realm: page.realm, guilds: page.guilds.length, characters: 0 } : null;
}

/** The guild search from the address: `guild` the name text, `realm` a realm segment or slug, `page` the page. */
async function loadGuildSearchView(search: Search | undefined, revision: string | null): Promise<{ view: GuildSearchView; realms: Realms }> {
  const text = (first(search?.guild) ?? "").slice(0, 40);
  const realms = guildsOn() ? await loadGuildRealms(revision).catch(() => null) : null;
  const realm = guildsOn() ? await realmFromAddress((first(search?.realm) ?? "").slice(0, 80), realms) : null;
  const prefix = guildNamePrefix(text);
  const refused = Boolean(text.trim()) && prefix === null;
  const page = Number(first(search?.page));
  const find = refused || (prefix === null && realm === null) ? null : await findGuilds(prefix, realm?.realm ?? null, Number.isInteger(page) && page > 1 ? page : 1);
  return { view: { text, realm, refused, find }, realms };
}

export default async function RankingsHub(props: { searchParams?: Promise<Search> }) {
  const search = await props.searchParams;
  const region = leaderboardRegion(first(search?.region));
  const guildsShown = guildsOn() || armoryOn();
  // Read before any list: the kept lists below carry this number in their keys, so a list saved around a hide is never
  // drawn after it. The Worker read its own number earlier still, so a stored page is never older than its key.
  const revision = guildsShown ? await armoryHideRevisionLookup(process.env)?.().catch(() => null) ?? null : null;
  const [{ weeks, unreachable, dataAsOf }, boards, guildSearch, classIcons] = await Promise.all([
    loadRankingWeeks(), loadLeaderboards(region, revision), guildsShown ? loadGuildSearchView(search, revision) : null, armoryOn() ? censusIcons() : {},
  ]);
  // Shown as it is, but never kept as a shared copy.
  const incomplete = unreachable || boards.incomplete === true
    || (guildsShown && revision === null) || (guildSearch !== null && guildsOn() && playerPagesOn() && guildSearch.realms === null);
  const views = RANKINGS.map((def) => rankingView(def, weeks));
  // The hero stacks the class shares: the first ranking, every class with a number in the newest week.
  const classes = views[0];
  const withNumbers = classes.weeksWithNumbers;
  const metrics = hubMetrics(views);
  const leaderboards = boards.characters !== null || guildsShown;
  return (
    <Container width="data">
      <article>
        <EdgeDegraded when={incomplete} />
        <PageHeader
          title="Rankings"
          lede="Characters by gear and honor, guilds by gear and progression, and who plays WoW: Forever week by week."
          meta={!unreachable && <span>{dataAgeLabel(dataAsOf)}</span>}
        />
        <div className="space-y-6">
          {leaderboards && <nav aria-label="Jump to rankings" className="flex flex-wrap items-center gap-x-5">
            {boards.characters !== null && <Link href="#characters" className={jump}>Character boards</Link>}
            {guildSearch && <Link href="#guilds" className={jump}>Guild boards</Link>}
            <Link href="#who-plays" className={jump}>Population trends</Link>
          </nav>}
          <Disclosure summary="Find a character" wide>
            <form action="/players" method="get" role="search" aria-label="Find character" className="flex max-w-reading flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1"><Field label="Character name" name="q" type="search" maxLength={40} required autoComplete="off" /></div>
              <button type="submit" className="btn btn-sm min-h-11 shrink-0">Search</button>
            </form>
          </Disclosure>
          {!leaderboards && <RankingRail row />}
          {boards.characters !== null && <RegionTabs region={region} />}
          {boards.characters !== null && <BoardCards boards={boards.characters} region={region} classIcons={classIcons} />}
          {boards.characters !== null && <BestOfClass rows={boards.bestOfClass} />}
          {guildSearch && (
            <GuildSection search={guildSearch.view} realms={guildSearch.realms} laddersOpen={raidsOpen()}
              boards={<GuildBoards gear={boards.guildGear} progression={boards.progression} />} />
          )}
          {boards.characters !== null && <Card>
            <p className="text-fg">Not on the boards? <Link href="/armory/submit" className="underline decoration-edge underline-offset-4 hover:decoration-fg">Add your character</Link> or <Link href="/armory/guilds/submit" className="underline decoration-edge underline-offset-4 hover:decoration-fg">Add your guild</Link>.</p>
            <p className="mt-1 text-sm text-fg-2">The armory reads Blizzard&apos;s API on its next run, usually within hours.</p>
          </Card>}
          {leaderboards && (
            <SectionHeading id="who-plays" note="From players who turned the census on, each character counted once a week.">Who plays</SectionHeading>
          )}
          {unreachable ? (
            <Card><p className="text-fg-2">{STORAGE_UNREACHABLE}</p></Card>
          ) : weeks.length === 0 ? (
            <StartState />
          ) : (
            <>
              {metrics && <MetricTiles m={metrics} />}
              {withNumbers === 1 && <p className="text-cell text-muted">{ONE_WEEK_LINE}</p>}
              <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-6">
                <Card as="section" aria-labelledby="weekly-totals">
                  <SectionHeading id="weekly-totals" note="Each character counts once a week, from Monday to Sunday, UTC.">Characters counted each week</SectionHeading>
                  {withNumbers >= 1 ? <WeeklyTotals points={weeklyCharacters(weeks)} /> : <EmptyState framed={false} count={classes.week?.window.installs} message={COLLECTING_LINE} />}
                </Card>
                <Card as="section" aria-labelledby="movers">
                  <SectionHeading id="movers" note="The rows whose rank changed most against last week, in every ranking.">Top movers</SectionHeading>
                  {withNumbers >= 2 && classes.previous ? <Movers movers={topMovers(views)} /> : <EmptyState framed={false} message={ONE_WEEK_LINE} />}
                </Card>
              </div>
              {withNumbers >= 1 && classes.week && (
                <section aria-labelledby="by-class">
                  <SectionHeading id="by-class" note="Each class's part of the characters counted that week, from the oldest week shown to this one so far.">
                    Share of each week&apos;s characters by class
                  </SectionHeading>
                  <StackedWeeks
                    noun="Class"
                    weeks={weeks}
                    series={classes.series}
                    hidden={classes.rows.some((r) => r.count === null)}
                    title={`Share of each week's characters by class, ${classes.series.length} classes`}
                  />
                </section>
              )}
              <div className="grid gap-4 md:grid-cols-2 lg:gap-6">
                {views.map((view) => <RankCard key={view.def.slug} view={view} />)}
              </div>
              {hubBoardsIndexable() && hubIndexable(weeks) && (
                <JsonLd data={itemListJsonLd("WoW Forever rankings", "/rankings", RANKINGS.map((r) => ({ name: r.title, path: rankingPath(r.slug) })))} />
              )}
            </>
          )}
          {leaderboards && <Disclosure summary="All rankings and related pages" wide><RankingRail row /></Disclosure>}
          <HowItCounts />
        </div>
      </article>
    </Container>
  );
}
