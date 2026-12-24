import type { Metadata } from "next";
import Link from "@/components/Link";
import { pageMetadata } from "@/lib/seo";
import { dataAgeLabel } from "@/lib/data-age";
import { loadCensus } from "@/lib/rollup-compute";
import { REPO_URL } from "@/lib/source";
import { STORAGE_UNREACHABLE, STORAGE_UNREACHABLE_SHORT } from "@/lib/upload-store";
import EdgeDegraded from "@/components/EdgeDegraded";
import CensusRoundingNote from "@/components/CensusRoundingNote";
import { trailFor } from "@/lib/breadcrumbs";
import { playerPagesOn } from "@/lib/player-pages";
import { guildsOn } from "@/lib/guild-switch";
import { PLAYER_PAGE_SHOWS } from "../players/player-view";
import { censusIcons, type CensusIcons } from "@/lib/census-media";
import { CLASS_BG, classColour } from "@/components/ui/class-colour";
import { Bars, DailyChart, Factions, HeatCell, IconName } from "./charts";
import {
  Card, Container, DataTable, Disclosure, EmptyState, Explainer, FilterBar, LinkTabs, PageHeader, SectionHeading, type Column, type FilterControl,
} from "@/components/ui";
import {
  activeDims, censusHref, filterCensus, parseCensusFilter, type CensusDim, type CensusFilter, type FilteredCensus,
} from "@/lib/census-filter";
import {
  CENSUS_CLASSES, CENSUS_RACES, FACTIONS, HIDDEN_LABEL, HIDDEN_MEANING, LEVEL_BANDS, type CensusCount, type CensusView, type CensusWindow,
} from "@kb/census";
import { utcDay, utcStamp } from "@/lib/time";

const description =
  "Who plays what on WoW Forever: factions, races, classes and levels from Everloot uploads. Each character counts once; a count shows from 10 characters.";

export const metadata: Metadata = pageMetadata({ title: "WoW Forever Census: Races, Classes and Levels", description, path: "/census" });
export const dynamic = "force-dynamic";

const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
const CLASS_NAME = new Map<string, string>(CENSUS_CLASSES.map((c) => [c.token, c.name]));
const RACE_NAME = new Map<string, string>(CENSUS_RACES.map((r) => [r.token, r.name]));
const day = (iso: string) => iso.slice(0, 10);
const dayText = (iso: string) => utcDay(iso) ?? day(iso);
const number = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many: string) => `${number(n)} ${n === 1 ? one : many}`;
/** A share of the shown total, both rounded already; a whole percent claims no more than the counts do. */
const percent = (count: number, total: number) => `${Math.round((count / total) * 100)}%`;

function Count({ count }: { count: CensusCount }) {
  return count === null ? <span className="text-muted">{HIDDEN_LABEL}</span> : <>{number(count)}</>;
}

type Row = { key: string; label: string; count: CensusCount; href?: string; faction?: string; icon?: string };

/**
 * One slice: a row per group with its count and its share of `total` (the window's characters, or the filter's
 * count; no share column when that is hidden). `of`: whose share it is, from the filter ("Troll"); absent, all characters
 * in the window. A row with an `href` links to the census filtered to it. `byClass`: the rows are
 * classes, and each chart bar takes its class colour. The table keeps every published count and share.
 */
function CountTable({ id, title, item, rows, total, of, byClass = false, icons = {} }: { id: string; title: string; item: string; rows: Row[]; total: number | null; of?: string; byClass?: boolean; icons?: CensusIcons }) {
  rows = [...rows].sort((a, b) => {
    if (item === "Race" && a.faction !== b.faction) return (a.faction ?? "").localeCompare(b.faction ?? "");
    return item === "Class" || item === "Race" ? (b.count ?? -1) - (a.count ?? -1) : 0;
  });
  const columns: Column<Row>[] = [
    {
      key: "label", header: item,
      cell: (row) => row.href ? <Link href={row.href} className={`${link} font-medium`}><IconName label={row.label} url={icons[row.icon ?? ""]} /></Link> : <IconName label={row.label} url={icons[row.icon ?? ""]} />,
    },
    { key: "count", header: "Characters", numeric: true, cell: (row) => <Count count={row.count} /> },
  ];
  if (total !== null && total > 0) {
    columns.push({
      key: "share",
      header: of ? `Share of ${of} characters` : "Share",
      cell: (row) => row.count !== null && (
        <span className="font-mono tabular-nums">{percent(row.count, total)}</span>
      ),
    });
  }
  return (
    <Card as="section" aria-labelledby={id} className="min-w-0">
      <SectionHeading id={id}>{title}</SectionHeading>
      {item === "Faction" ? <Factions rows={rows} total={total} /> : <Bars title={title} rows={rows} byClass={byClass} icons={icons} />}
      <Disclosure summary={`View ${item.toLowerCase()} counts`} wide>
        <DataTable caption={`${title}: characters and share of ${of ? `all ${of} characters` : "all characters in the window"}`} columns={columns} rows={rows} rowKey={(row) => row.key} />
        <CensusRoundingNote />
      </Disclosure>
    </Card>
  );
}

/** Blizzard's race and class table for one faction (as on /wow-forever), with the census count in each playable cell. */
function RaceClassGrid({ faction, window: w, icons }: { faction: string; window: CensusWindow; icons: CensusIcons }) {
  const races = CENSUS_RACES.filter((r) => r.faction === faction);
  const count = (race: string, cls: string) => w.raceClass.find((c) => c.faction === faction && c.race === race && c.class === cls);
  const max = Math.max(1, ...w.raceClass.flatMap((c) => c.count === null ? [] : [c.count]));
  const columns: Column<(typeof races)[number]>[] = [
    { key: "race", header: "Race", nowrap: true, cell: (race) => <span className="inline-flex items-center gap-2 font-medium"><span aria-hidden="true" className={`h-2 w-2 ${faction === "Alliance" ? "bg-faction-alliance" : "bg-faction-horde"}`} /><IconName label={race.name} url={icons[race.token]} /></span> },
    ...CENSUS_CLASSES.map((c): Column<(typeof races)[number]> => ({
      key: c.token,
      header: <span className="inline-flex items-center gap-2 text-fg"><span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${classColour(CLASS_BG, c.token)}`} /><IconName label={c.name} url={icons[c.token]} /></span>,
      numeric: true,
      cell: (race) => {
        const cell = count(race.token, c.token);
        return !cell ? <span className="sr-only">Not playable</span>
          : cell.count === null ? <span tabIndex={0} title={`${race.name}, ${c.name}: ${HIDDEN_LABEL}`}><span aria-hidden="true" className="text-muted">&mdash;</span><span className="sr-only">{HIDDEN_LABEL}</span></span>
          : <HeatCell label={`${race.name}, ${c.name}`} classToken={c.token} count={cell.count} max={max} />;
      },
    })),
  ];
  // On a phone each race lists the classes it can play, two to a line, instead of a grid three screens wide.
  const playable = (race: (typeof races)[number]) => (
    <dl data-phone-classes className="grid grid-cols-1 gap-x-4 gap-y-1 py-1 min-[360px]:grid-cols-2">
      {columns.slice(1).filter((col) => count(race.token, col.key)).map((col) => (
        <div key={col.key} className="flex min-w-0 items-center justify-between gap-2">
          <dt className="min-w-0">{col.header}</dt>
          <dd className="font-mono tabular-nums">{col.cell(race)}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <div>
      <SectionHeading as="h3">{faction}</SectionHeading>
      <DataTable caption={`${faction} races and classes`} columns={columns} rows={races} rowKey={(race) => race.token} meta={playable} />
    </div>
  );
}

function TakePart() {
  return (
    <p>
      The addon records the census from a new install; an older one needs <code className="font-mono text-fg">/everloot census on</code> in
      the game. Play, log out, and the Desktop App sends it if you allowed the census there, or send your save file from
      the <Link href="/upload" className={link}>upload page</Link>, whose preview shows the counts before anything is sent.
    </p>
  );
}

/**
 * The way into the player pages and the guild pages, each shown only while the owner's switch has it on. Links, not
 * forms: /players and the guilds section of /rankings hold the one search box each.
 */
function LookUpPlayer({ players, guilds }: { players: boolean; guilds: boolean }) {
  return (
    <Card as="section" aria-labelledby="look-up" className="space-y-3">
      <SectionHeading id="look-up">{players ? "Look up a player" : "Look up a guild"}</SectionHeading>
      <p className="text-sm">
        {players && <Link href="/players" className={link}>Find a player</Link>}
        {players && guilds && " · "}
        {guilds && <Link href="/rankings#guilds" className={link}>Find a guild</Link>}
      </p>
      {players && <p className="text-sm text-fg-2">{PLAYER_PAGE_SHOWS}</p>}
      <p className="text-sm">
        {players && <Link href="/players/opt-out" className={link}>Hide your character</Link>}
        {players && guilds && " · "}
        {guilds && <Link href="/guilds/hide" className={link}>Hide your guild</Link>}
      </p>
    </Card>
  );
}

const WINDOWS = [
  { id: "week", label: "Last 7 days" },
  { id: "launch", label: "Since launch" },
] as const;

const BY_TITLE: Record<CensusDim, [title: string, item: string]> = {
  faction: ["By faction", "Faction"], race: ["By race", "Race"], class: ["By class", "Class"], level: ["By level band", "Level band"],
};

/** The filter menus: each choice is a link that keeps the other filters and the window. */
function filterControls(f: CensusFilter, chosen: "week" | "launch"): FilterControl[] {
  const href = (over: Partial<CensusFilter>) => censusHref({ ...f, ...over }, chosen);
  const menu = (key: CensusDim, label: string, all: string, options: { label: string; value: string }[]): FilterControl => ({
    type: "menu", key, label,
    options: [
      { label: all, href: href({ [key]: undefined }), on: f[key] === undefined, reset: true },
      ...options.map((o) => ({ label: o.label, href: href({ [key]: o.value }), on: f[key] === o.value })),
    ],
  });
  // Skyborne is one race name on both sides, so the race menu lists it once. The faction goes first: deduplicating
  // first would keep only the Horde entry, and an Alliance filter would then drop it.
  const sided = CENSUS_RACES.filter((r) => !f.faction || r.faction === f.faction);
  const races = sided.filter((r, i) => sided.findIndex((x) => x.token === r.token) === i);
  return [
    menu("faction", "Faction", "Both", FACTIONS.map((x) => ({ label: x, value: x }))),
    menu("race", "Race", "All races", races.map((r) => ({ label: r.name, value: r.token }))),
    menu("class", "Class", "All classes", CENSUS_CLASSES.map((c) => ({ label: c.name, value: c.token }))),
    menu("level", "Level", "All levels", LEVEL_BANDS.map((b) => ({ label: b.label, value: b.id }))),
  ];
}

const NOTE: Record<NonNullable<FilteredCensus["note"]>, string> = {
  impossible: "No character can be that combination, so there is nothing to count.",
  "both-sides": "Skyborne play on both sides with different classes, so the census counts each side apart and never adds them up. Pick a side.",
  "no-total": "The census does not publish one total for this combination, only the parts below. Adding them up would not be a count: a hidden part could be anything.",
  "too-fine": "This is too fine to publish. The census counts level bands on their own only, not by faction, race or class, so that a hidden count can't be worked out from the others. Remove a filter.",
};

/** The census under filters: the one published count for the whole filter, then each split it leaves open. */
function Filtered({ view: v, window: w, icons }: { view: FilteredCensus; window: CensusWindow; icons: CensusIcons }) {
  const total = v.headline?.count ?? null;
  return (
    <div className="space-y-12">
      <section aria-labelledby="filtered" className="space-y-3">
        <SectionHeading id="filtered">{v.label}</SectionHeading>
        {v.headline && (
          <p className="max-w-prose text-lg text-fg-2">
            {total === null
              ? <>{v.label}: {HIDDEN_LABEL}.</>
              : <>About {number(total)} characters{w.characters ? <>, {percent(total, w.characters)} of all characters counted</> : null}.</>}
          </p>
        )}
        {v.note && <p className="max-w-prose text-fg-2">{NOTE[v.note]}</p>}
      </section>
      {v.breakdowns.map((b) => (
        <CountTable
          key={b.by}
          id={`by-${b.by}`}
          title={`${v.label}: ${BY_TITLE[b.by][0].toLowerCase()}`}
          item={BY_TITLE[b.by][1]}
          total={total}
          of={v.label}
          icons={icons}
          rows={b.rows.map((r) => ({
            ...r,
            icon: b.by === "class" ? CENSUS_CLASSES.find((c) => c.name === r.label)?.token
              : b.by === "race" ? CENSUS_RACES.find((c) => r.label === c.name || r.label.startsWith(`${c.name} (`))?.token : undefined,
            faction: b.by === "race" ? FACTIONS.find((f) => r.label.endsWith(`(${f})`)) ?? v.filter.faction : undefined,
          }))}
          byClass={b.by === "class"}
        />
      ))}
    </div>
  );
}

/** The census counting rule, word for word as the page has always stated it. */
const ruleOf = (view: CensusView) =>
  `Each character counts once, and a number shows only when it covers at least ${view.rule.minCharacters} characters reported by at least ${view.rule.minInstalls} installs from at least ${view.rule.minReporters} addresses, rounded to the nearest ${view.rule.roundTo}.${view.trusted ? trustedRule(view) : ""}`;

/** Said beside the rule while Everloot's own installs count on their own (kb/src/trusted-source.ts). */
const trustedRule = (view: CensusView) =>
  ` While few players upload, Everloot's own installs also count on their own, so these numbers can come from one player's game and lean towards the zones they play in. The ${view.rule.minCharacters}-character minimum and the rounding still apply.`;

/** The observation window and its largest published class and race counts. */
function Headline({ view, window: w, icons }: { view: CensusView; window: CensusWindow; icons: CensusIcons }) {
  const span = `(${dayText(w.from)} to ${dayText(w.to)}, UTC)`;
  if (!view.launched) {
    return (
      <EmptyState
        message={`WoW: Forever hasn't launched yet. The census starts counting at launch, ${utcStamp(view.launch) ?? view.launch}, and nothing from before it, such as the beta, is counted.`}
      />
    );
  }
  if (w.collecting) {
    return (
      <EmptyState
        count={w.installs}
        message={`Still collecting: the census shows numbers once the window ${span} has at least ${view.rule.minCharacters} characters reported by at least ${view.rule.minInstalls} installs from at least ${view.rule.minReporters} addresses.`}
      />
    );
  }
  const topClass = [...w.classes].filter((row) => row.count !== null).sort((a, b) => b.count! - a.count!)[0];
  const topRace = [...w.races].filter((row) => row.count !== null).sort((a, b) => b.count! - a.count!)[0];
  return (
    <Card as="section" aria-label="Census overview" className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-center">
      <div>
        <p className="text-sm text-fg-2">Characters observed</p>
        <p className="mt-1 break-words font-mono text-4xl font-semibold leading-none tracking-tight text-accent sm:text-5xl">{w.characters === null ? HIDDEN_LABEL : number(w.characters)}</p>
        <p className="mt-3 text-sm text-fg-2">{dayText(w.from)} to {dayText(w.to)}, UTC</p>
        <p className="mt-1 max-w-prose text-meta text-fg-2">Rounded counts from {plural(w.installs, "reporting install", "reporting installs")}{view.trusted ? ", including Everloot’s own" : ""}. Coverage reflects where participating players play.</p>
      </div>
      <dl className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2 md:border-l md:border-t-0 md:pl-6 md:pt-0">
        <div>
          <dt className="text-sm text-fg-2">Top class shown</dt>
          <dd className="mt-1 font-semibold text-fg">
            {topClass ? <Link href="#classes" className={link}><IconName label={CLASS_NAME.get(topClass.class)!} url={icons[topClass.class]} /></Link> : HIDDEN_LABEL}
          </dd>
          {topClass && <dd className="mt-1 font-mono text-sm text-fg-2"><Count count={topClass.count} /></dd>}
        </div>
        <div>
          <dt className="text-sm text-fg-2">Top race shown</dt>
          <dd className="mt-1 font-semibold text-fg">
            {topRace ? <Link href="#races" className={link}><IconName label={`${RACE_NAME.get(topRace.race)} (${topRace.faction})`} url={icons[topRace.race]} /></Link> : HIDDEN_LABEL}
          </dd>
          {topRace && <dd className="mt-1 font-mono text-sm text-fg-2"><Count count={topRace.count} /></dd>}
        </div>
      </dl>
    </Card>
  );
}

export default async function CensusPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const search = (await searchParams) ?? {};
  const chosen = search.window === "launch" ? "launch" : "week";
  const filter = parseCensusFilter(search);
  const filtering = activeDims(filter).length > 0;
  const { view, unreachable, dataAsOf } = await loadCensus();
  const w = view?.windows[chosen];
  const ready = !unreachable && view && w;
  const icons = ready && !w.collecting ? await censusIcons() : {};
  // The week window ends at the data time, so its last day is still being counted.
  const today = view ? day(view.windows.week.to) : undefined;
  return (
    <Container width="data">
      <EdgeDegraded when={Boolean(unreachable)} />
      <article>
        <PageHeader
          trail={trailFor("/census")!}
          title="WoW: Forever census"
          lede="Explore factions, classes, races and levels seen by Everloot contributors."
          meta={<>
            <span className="font-mono text-xs">
              {!ready ? STORAGE_UNREACHABLE_SHORT
                : !view.launched ? "Not launched yet"
                : plural(w.installs, "reporting install", "reporting installs")}
            </span>
            {!unreachable && <span>{dataAgeLabel(dataAsOf)}</span>}
            <Link href="/methodology#population" className={link}>How we count</Link>
          </>}
        />

        {!ready ? (
          <Card><p className="text-fg-2">{STORAGE_UNREACHABLE}</p></Card>
        ) : (
          <div className="space-y-6">
            <div className="space-y-4">
              {view.launched && (
                <LinkTabs
                  label="Census window"
                  tabs={WINDOWS.map((option) => ({ href: censusHref(filter, option.id), label: option.label, current: option.id === chosen }))}
                />
              )}
              {(!filtering || !view.launched || w.collecting) && <Headline view={view} window={w} icons={icons} />}
              {!w.collecting && (
                <FilterBar
                  label="Census filters"
                  controls={filterControls(filter, chosen)}
                  active={activeDims(filter).length}
                  clearHref={censusHref({ ruleset: filter.ruleset }, chosen)}
                />
              )}
              {filtering && view.launched && !w.collecting && <p className="text-meta text-fg-2">Observations from {dayText(w.from)} to {dayText(w.to)}, UTC.</p>}
              {filter.ruleset && (
                <p className="text-cell text-muted">Ruleset: every realm counts as Forever until realms are mapped to rulesets.</p>
              )}
            </div>

            {!w.collecting && filtering && <Filtered view={filterCensus(w, filter, chosen)} window={w} icons={icons} />}

            {!w.collecting && !filtering && (
              <>
                <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                  <CountTable id="factions" title="Factions" item="Faction" total={w.characters} rows={FACTIONS.map((f) => ({ key: f, label: f, count: w.factions.find((x) => x.faction === f)!.count, href: censusHref({ ...filter, faction: f }, chosen) }))} />
                  {/* The trend always comes from the 7-day window, whichever census window is selected. */}
                  {!view.windows.week.collecting && (
                    <Card as="section" aria-labelledby="trend" className="min-w-0">
                      <SectionHeading id="trend" note="The latest day is still in progress. Dates are UTC.">Daily activity · last 7 days</SectionHeading>
                      <DailyChart days={view.trend} partial={today} />
                      <Disclosure summary="View daily counts" wide>
                        <DataTable
                          caption="Characters active each day of the last 7 days"
                          columns={[
                            { key: "day", header: "Day (UTC)", cell: (d) => <><span className="font-mono tabular-nums">{dayText(d.day)}</span>{d.day === today && <span className="text-muted"> (so far)</span>}</> },
                            { key: "count", header: "Characters", numeric: true, cell: (d) => <Count count={d.count} /> },
                          ]}
                          rows={view.trend}
                          rowKey={(d) => d.day}
                        />
                      </Disclosure>
                    </Card>
                  )}
                </div>
                <div className="grid items-start gap-4 xl:grid-cols-2">
                  <CountTable id="classes" title="Classes" item="Class" byClass icons={icons} total={w.characters} rows={w.classes.map((c) => ({ key: c.class, label: CLASS_NAME.get(c.class)!, icon: c.class, count: c.count, href: censusHref({ ...filter, class: c.class }, chosen) }))} />
                  <CountTable id="races" title="Races" item="Race" icons={icons} total={w.characters} rows={w.races.map((r) => ({ key: `${r.faction}/${r.race}`, label: `${RACE_NAME.get(r.race)} (${r.faction})`, icon: r.race, faction: r.faction, count: r.count, href: censusHref({ ...filter, race: r.race, faction: r.race === "Skyborne" ? r.faction : undefined }, chosen) }))} />
                </div>
                <CountTable id="levels" title="Level bands" item="Level band" total={w.characters} rows={LEVEL_BANDS.map((b) => ({ key: b.id, label: b.label, count: w.levels.find((l) => l.band === b.id)!.count, href: censusHref({ ...filter, level: b.id }, chosen) }))} />
                <Card as="section" aria-labelledby="grid" className="space-y-6">
                  <SectionHeading
                    id="grid"
                    note={<>Playable combinations from <Link href="/wow-forever" className={link}>What is WoW: Forever</Link>. Counts are rounded. A dash marks a hidden count.</>}
                  >
                    Race and class
                  </SectionHeading>
                  <p className="text-sm text-fg-2">Stronger class colors mean more characters. <span className="max-sm:hidden xl:hidden">Scroll sideways to see all classes.</span></p>
                  {FACTIONS.slice().reverse().map((f) => <RaceClassGrid key={f} faction={f} window={w} icons={icons} />)}
                </Card>
              </>
            )}
          </div>
        )}

        {(playerPagesOn() || guildsOn()) && <div className="mt-6"><LookUpPlayer players={playerPagesOn()} guilds={guildsOn()} /></div>}
        <Explainer summary="How the census counts">
          <p>
            The census includes the characters of players who share data and characters they target, mouse over, group with or see a nameplate for.
            Only race, class, level and faction are kept. Names are never read for anyone else, and no character id is stored
            or published.
          </p>
          {ready && (
            <>
              <p>{ruleOf(view)} <Link href="/methodology#population" className={link}>How we count</Link>.</p>
              {!w.collecting && <p>&ldquo;{HIDDEN_LABEL}&rdquo; means {HIDDEN_MEANING}.</p>}
              {!w.collecting && <BiasLine window={w} />}
            </>
          )}
          <TakePart />
          {Object.keys(icons).length > 0 && <p>Class and race icons from Blizzard Entertainment.</p>}
          <p>
            Census rows are never published one by one, only these counts. How Everloot collects and publishes data is in the{" "}
            <a href={`${REPO_URL}/blob/main/docs/DATA_POLICY.md`} rel="noopener" className={link}>data policy</a>.
          </p>
        </Explainer>
      </article>
    </Container>
  );
}

/** Where the characters came from, so readers can judge the lean of each source (spec §6). */
function BiasLine({ window: w }: { window: CensusWindow }) {
  const { own, seen } = w.bias;
  return (
    <p>
      {own !== null && seen !== null
        ? `Known from: ${percent(seen, own + seen)} players seen by uploaders, ${percent(own, own + seen)} uploaders' own characters. `
        : `Known from: players seen by uploaders ${seen === null ? HIDDEN_LABEL : `about ${number(seen)}`}, uploaders' own characters ${own === null ? HIDDEN_LABEL : `about ${number(own)}`}. `}
      Seen players lean toward the zones uploaders play in; own characters lean toward people who install addons.
    </p>
  );
}
