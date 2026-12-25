import type { ReactNode } from "react";
import Link from "@/components/Link";
import { Badge, Card } from "@/components/ui";
import DungeonsAndRaids from "@/components/progress/DungeonsAndRaids";
import type { DungeonsAndRaidsData } from "@/lib/dungeon-clears";
import { ARMORY_BOARDS, FILE_LEVELS_NOTE, metricValue, readLine, type ArmoryMetric } from "@/lib/armory";
import { timeAgo, utcDay } from "@/lib/time";
import { blizzardBossKillsLine, ProfessionList } from "../../profile";
import type { ArmoryCharacter } from "@/lib/armory-store";
import { numberNotes, type FileLevelView } from "@/lib/armory-file-levels";
import { guildPath, guildsOn } from "@/lib/guilds";
import { optOutPath, type Player } from "@/lib/player-pages";
import { realmLabel } from "@/lib/realms";
import { PLAYER_SIGHTING_LINE } from "@/app/players/player-view";
import { link } from "../../parts";

/** The stats the summary shows, in the game's order; the Stats tab lists every one Blizzard read. */
const KEY_STATS = ["Health", "Mana / resource", "Strength", "Agility", "Stamina", "Intellect", "Spirit", "Armor"];

const Pair = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0"><dt className="text-cell-2 text-muted">{label}</dt><dd className="font-mono text-cell tabular-nums text-fg">{children}</dd></div>
);

/** A label and its value on one line. */
const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-baseline justify-between gap-3 py-1"><dt className="text-cell-2 text-muted">{label}</dt><dd className="shrink-0 font-mono text-cell tabular-nums text-fg">{children}</dd></div>
);

/** Everloot's own number: it says what it is not, as the GearScore addon's differs. */
const GEAR_SCORE_NOTE = "Gear Score is Everloot's weighted item level: each item level weighted by its slot's stat budget. Not the GearScore addon's number.";

/**
 * An item level or Gear Score of 0 reads as a dash, as /players shows it, not a 0 that looks like a missing read. While
 * something is worn (a level 1 character: most slots empty and counting 0) the dash says why on hover.
 */
function itemLevelValue(c: ArmoryCharacter, value: number, shown: ReactNode): ReactNode {
  if (value !== 0) return shown;
  return c.equipment.length > 0 ? <span title="Under 1: most slots are empty and count 0">—</span> : "—";
}

type Computed = FileLevelView["computed"];

/** The stored character and the page's view of it (withFileLevels). */
type Numbers = { stored: ArmoryCharacter; view: Pick<FileLevelView, "trusted"> };
/** The stored numbers the gear worn now proves wrong: read once, so not "Not read yet", and never shown. */
const setAside = (n?: Numbers) => n ? ([["itemLevel", "Item level"], ["gearScore", "Gear Score"]] as const).filter(([k]) => n.stored[k] !== null && n.view.trusted[k] === null).map(([, label]) => label) : [];

/** The three numbers the boards rank, in the boards' own words. */
const HEAD_NUMBERS = [
  { metric: "item-level", value: (c: ArmoryCharacter) => c.itemLevel, made: (n?: Computed) => n?.itemLevel },
  { metric: "gear-score", value: (c: ArmoryCharacter) => c.gearScore, made: (n?: Computed) => n?.gearScore },
  { metric: "honorable-kills", value: (c: ArmoryCharacter) => c.honorableKills, made: () => false },
] as const;

/**
 * The three numbers of the page's head, each with its board rank under it. `character` carries the trusted numbers only
 * (withFileLevels), so the head never shows one the boards do not have: a missing one says so, and what the page works
 * out itself is in the summary with the gear (SheetSummary). A mark sends the reader to the notes (HowWeCount) where a
 * number counts the game files' levels, could not be checked, was held back, or is worked out below.
 */
export function HeadNumbers({ character: c, stored, computed, ranks }: { character: ArmoryCharacter; stored?: ArmoryCharacter; computed?: Computed; ranks: readonly RankBadge[] }) {
  const refuted = setAside(stored && { stored, view: { trusted: c } });
  return (
    <dl data-character-facts aria-label="At a glance" className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(min-content,1.2fr)] divide-x divide-line border-t border-line pt-1.5 sm:grid-cols-3 sm:pt-2 lg:w-[34rem] lg:shrink-0 lg:border-l lg:border-t-0 lg:pt-0">
      {HEAD_NUMBERS.map(({ metric, value, made }) => {
        const n = value(c), rank = ranks.find((r) => r.metric === metric);
        const wrong = refuted.some((label) => label === ARMORY_BOARDS[metric].title);
        const noted = metric !== "honorable-kills" && Boolean(n === null ? wrong || made(computed) || computed?.withheld : computed?.unchecked || computed?.stored);
        return <div key={metric} data-head-number={metric} className="group relative min-w-0 px-2 first:pl-0 last:pr-0 sm:px-4 lg:first:pl-4">
          <dt className="text-meta text-muted">{ARMORY_BOARDS[metric].title}</dt>
          <dd className={n === null ? "text-cell-2 text-fg-2 sm:text-cell sm:leading-7" : "font-mono text-title-sm font-semibold tabular-nums text-fg sm:text-title"}>
            {n === null ? (wrong ? "Not confirmed" : noted && computed?.withheld ? "Too few item levels known" : "Not read yet") : metric === "honorable-kills" ? metricValue(metric, n) : itemLevelValue(c, n, metricValue(metric, n))}
            {noted && <><span aria-hidden="true" className="text-accent">*</span><span className="sr-only"> (see How we count)</span></>}
          </dd>
          {rank && <dd data-head-rank={metric} className="text-cell-2 tabular-nums text-fg-2 [overflow-wrap:anywhere] sm:text-meta">
            {/* The link covers its whole number, so a phone gets a full-size target. */}
            <Link href={rank.href} className="underline decoration-edge underline-offset-4 after:absolute after:inset-0 after:content-[''] group-hover:decoration-fg">
              <span className="max-sm:sr-only">{rank.scope} </span><span className="sr-only">{ARMORY_BOARDS[metric].title} </span>{rank.rank}
            </Link>
            {rank.change && <span className="block">
              {rank.change.places === 0 ? "Unchanged" : `${rank.change.places > 0 ? "Up" : "Down"} ${Math.abs(rank.change.places).toLocaleString("en-US")}`}
              <span className="max-sm:sr-only"> since <time dateTime={rank.change.since}>{rank.change.since}</time></span>
            </span>}
          </dd>}
        </div>;
      })}
    </dl>
  );
}

/**
 * The thin line under the numbers: where they come from, when they were read, and every note on how they are counted,
 * closed until asked for. Native <details>, so it opens without JavaScript. A note that starts with * explains a marked number.
 */
export function HowWeCount({ character: c, numbers, lastRead, now, computed, ranks }: {
  character: ArmoryCharacter; lastRead: string | null; now: number;
  /** Numbers computed on the page from the game files' item levels (lib/armory-file-levels.ts), not stored ones. */
  computed?: Computed; ranks: readonly RankBadge[]; numbers?: Numbers;
}) {
  const refuted = setAside(numbers);
  const made = [computed?.itemLevel && "Ranked item level", computed?.gearScore && "Gear Score"].filter(Boolean);
  const said = numberNotes(c, computed);
  const marked = [
    made.length > 0 ? `${made.join(" and ")} ${made.length > 1 ? "are" : "is"} worked out on this page, so ${made.length > 1 ? "they are" : "it is"} in the summary with the gear, not at the top. Rankings use stored armory reads.` : null,
    refuted.length > 0 ? `Not confirmed: the ${refuted.join(" and the ")} stored from an earlier armory read ${refuted.length > 1 ? "do" : "does"} not fit the gear worn now, so ${refuted.length > 1 ? "they are" : "it is"} not shown. A board may still list ${refuted.length > 1 ? "them" : "it"} until the next read.` : null,
    said.made, said.withheld, said.files, said.unchecked,
  ].filter((n): n is string => n !== null);
  const since = [...new Set(ranks.flatMap((r) => (r.change ? [r.change.since] : [])))].sort();
  const notes = [
    `The item level at the top is the ranked item level: the number the item level board uses.${c.averageItemLevel !== null ? " Blizzard's average is in the stats summary with the gear." : ""}`,
    "Everloot averages 17 slots. An empty slot counts as 0 and a two-handed weapon fills both hands.",
    FILE_LEVELS_NOTE,
    c.itemLevel !== null && c.averageItemLevel !== null ? "Ranked item level uses Everloot's 17-slot formula; Blizzard's average item level counts what Blizzard counts." : null,
    GEAR_SCORE_NOTE,
    // The two read the same 17 levels, so close levels round to the same number: said, so two equal numbers do not read as a bug.
    made.length !== 1 && c.gearScore !== null && c.gearScore !== 0 && c.gearScore === c.itemLevel ? "Gear Score weighs the same 17 item levels by each slot's stat budget, so it matches the ranked item level when the gear's levels are close." : null,
    since.length > 0 ? `Up, Down and Unchanged compare each rank with the one stored on ${since.join(" or ")}.` : null,
  ].filter((n): n is string => n !== null);
  const day = utcDay(lastRead);
  return (
    <details data-how-we-count className="group min-w-0 flex-1 basis-80">
      <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-1.5 text-cell-2 text-fg-2 sm:text-meta [&::-webkit-details-marker]:hidden">
        <span><span className="max-sm:sr-only">From </span>Blizzard&apos;s API</span>
        <span aria-hidden="true">·</span>
        {lastRead && day
          ? <span>Last read <time dateTime={lastRead} title={readLine(lastRead)}>{day}<span className="max-sm:sr-only"> ({timeAgo(Date.parse(lastRead), now)})</span></time></span>
          : <span>{readLine(null)}</span>}
        <span aria-hidden="true" className="max-sm:hidden">·</span>
        <span className="inline-flex items-center gap-1 text-fg underline decoration-edge underline-offset-4 max-sm:ml-auto">How we count</span>
        <span aria-hidden="true" className="font-mono text-muted transition-transform group-open:rotate-45">+</span>
      </summary>
      <div data-facts-note className="max-w-prose space-y-2 pb-3 pt-1 text-meta text-fg-2">
        {marked.map((note) => <p key={note} data-number-note><span className="text-accent">*</span> {note}</p>)}
        {notes.map((note) => <p key={note}>{note}</p>)}
      </div>
    </details>
  );
}

/** A board rank as a badge with its scope ("EU Normal · Item level #6 of 20,943"), linking to that board. */
export interface RankBadge {
  label: string;
  /** The label in parts, for a rank shown under its own number: the board, "EU Normal", and "#6 of 20,943". */
  metric?: ArmoryMetric; scope?: string; rank?: string;
  href: string; position?: number; population?: number; change?: { places: number; since: string };
}

/**
 * In columns of the full width. `wrap` is for a narrower box (one side of the
 * compare page): one per line on a phone, then side by side as they fit, and a badge longer than its box breaks its words.
 */
export function RankBadges({ ranks, wrap = false }: { ranks: readonly RankBadge[]; wrap?: boolean }) {
  if (ranks.length === 0) return null;
  return (
    <ul data-rank-badges aria-label="Board ranks" className={wrap
      ? "grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 sm:flex sm:flex-wrap [&_[data-badge]]:h-auto [&_[data-badge]]:min-h-6 [&_[data-badge]]:whitespace-normal [&_[data-badge]]:py-0.5 [&_[data-badge]]:[overflow-wrap:anywhere]"
      : "grid min-w-0 flex-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"}>
      {ranks.map((r) => <li key={r.href} className="min-w-0">
        <Link href={r.href} className="block rounded-control px-1 py-1 hover:bg-canvas">
          <span className="flex flex-wrap items-baseline gap-x-2"><Badge tone="neutral">{r.label}</Badge>
            {r.change && <span className="text-meta text-fg-2">
              {r.change.places === 0 ? "Unchanged" : `${r.change.places > 0 ? "Up" : "Down"} ${Math.abs(r.change.places)}`} since <time dateTime={r.change.since}>{r.change.since}</time>
            </span>}
          </span>
          {r.position !== undefined && r.population !== undefined && <progress data-armory-rank-bar aria-hidden="true" className="mt-1 block h-1 w-full accent-accent" value={r.population - r.position + 1} max={r.population} />}
        </Link>
      </li>)}
    </ul>
  );
}

/**
 * The overview below the gear: a card per talent tree (the largest first and brightest) and the profession bars. With
 * both, the spec cards sit beside the professions from a wide screen up, so neither leaves an empty band beside it;
 * the professions take two columns from small screens up. One alone fills the width. Nothing when the read brought neither.
 */
export function CharacterOverview({ character: c }: { character: ArmoryCharacter }) {
  const trees = [...(c.details?.talents?.trees ?? [])].sort((a, b) => b.points - a.points);
  const professions = c.details?.professions?.rows ?? [];
  if (trees.length === 0 && professions.length === 0) return null;
  const both = trees.length > 0 && professions.length > 0;
  return (
    <div data-character-overview={both ? "side-by-side" : "single"} className={both ? "grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-8" : undefined}>
      {trees.length > 0 && <section aria-labelledby="armory-spec" className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h2 id="armory-spec" className="text-h2 text-fg">Specialization</h2>
          <a href="#talents" className={`text-sm ${link}`}>Talent details</a>
        </div>
        <ul className={`grid gap-2 ${both ? "grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(10rem,12rem))]"}`}>
          {trees.map((tree, i) => <li key={tree.name} data-spec-card={tree.name} className="min-w-0 rounded-card border border-line bg-panel p-3"><p className={`text-sm [overflow-wrap:break-word] ${i === 0 ? "text-fg" : "text-fg-2"}`}>{tree.name}</p>
            <p className={`flex items-baseline gap-1 text-sm ${i === 0 ? "text-fg" : "text-fg-2"}`}><span className="font-mono text-lg tabular-nums">{tree.points}</span> points</p>
          </li>)}
        </ul>
      </section>}
      {professions.length > 0 && <section aria-labelledby="armory-overview-professions" className="min-w-0 space-y-3">
        <h2 id="armory-overview-professions" className="scroll-mt-24 text-h2 text-fg">Professions</h2>
        <ProfessionList rows={professions} grid />
      </section>}
    </div>
  );
}

/**
 * The summary in the model's place of the sheet: the average item level, the last login, then the key stats from the last stats read.
 * The ranked item level, Gear Score and ranks sit in the page's head (HeadNumbers). Where the page worked one out from the
 * game files' levels (`view`), it is here under its own label with the slots it covers, as no board has it.
 */
export function SheetSummary({ character: c, lastLogin = null, view }: { character: ArmoryCharacter; lastLogin?: string | null; view?: Pick<FileLevelView, "character" | "computed"> }) {
  const made = view ? [
    ...(view.computed.itemLevel ? [["Item level", "item-level", view.character.itemLevel!] as const] : []),
    ...(view.computed.gearScore ? [["Gear Score", "gear-score", view.character.gearScore!] as const] : []),
  ] : [];
  const stats = c.details?.statistics?.rows ?? [];
  const key = KEY_STATS.flatMap((label) => stats.filter((s) => s.label === label));
  const first = c.averageItemLevel !== null || lastLogin !== null;
  if (!first && key.length === 0 && made.length === 0) return null;
  return (
    <section aria-label="Summary" data-sheet-summary className="rounded-card border border-line bg-panel px-3 py-1.5">
      {made.length > 0 && <div data-computed-numbers className={first || key.length > 0 ? "mb-1.5 border-b border-line pb-1.5" : undefined}>
        <dl>{made.map(([label, metric, n]) => <Row key={metric} label={`${label}, computed here`}>{itemLevelValue(view!.character, n, metricValue(metric, n))}</Row>)}</dl>
        <p className="text-meta text-muted">From {view!.computed.slots} of 17 slots, counting the game files' item level where Blizzard sends none. Not ranked.</p>
      </div>}
      {first && <dl>
        {c.averageItemLevel !== null && <Row label="Blizzard's average item level">{itemLevelValue(c, c.averageItemLevel, c.averageItemLevel)}</Row>}
        {lastLogin && <Row label="Last login">{lastLogin}</Row>}
      </dl>}
      {key.length > 0 && <dl aria-label="Key stats" className={`sm:grid sm:grid-cols-2 sm:gap-x-6 lg:block ${first ? "mt-1.5 border-t border-line pt-1.5" : ""}`}>
        {key.map((s) => <Row key={s.label} label={s.label}>{s.value.toLocaleString("en-US", { maximumFractionDigits: 2 })}{s.percent ? "%" : ""}</Row>)}
      </dl>}
    </section>
  );
}

/**
 * The character's dungeons and raids (components/progress/DungeonsAndRaids): synced boss kills per instance, below the
 * gear sheet so the sheet stays the first thing on the page. With no kill to list it is one muted line and the link;
 * with nothing synced it is left out, as the Progress tab already says so.
 */
export function DungeonRaidSlot({ data, href, character }: { data: DungeonsAndRaidsData; href: string; character?: ArmoryCharacter }) {
  // Nothing synced: the Progress tab says so in one line, so the page does not say it twice.
  if (!data.synced) return null;
  if (data.instances.length === 0) {
    // Synced kills come from the Desktop App; Blizzard's play history counts kills on its own, so the line names its
    // source and, when Blizzard lists kills, says where, rather than reading as "this character killed nothing".
    const blizzard = character ? blizzardBossKillsLine(character) : null;
    return <p data-slot="dungeon-raid-progress" className="text-meta text-muted">
      Dungeons &amp; raids: no boss kill is recorded in this character&apos;s synced history yet.{" "}
      {blizzard && <>{blizzard}{" "}</>}
      <a href={href} className={link}>Every instance</a>
    </p>;
  }
  return <div data-slot="dungeon-raid-progress"><DungeonsAndRaids data={data} href={href} /></div>;
}

/**
 * What the Everloot addon last saw of this character, when a sighting is certainly this character
 * (lib/character-match.ts): the day, the realm, the level and the guild it saw. The sighting's old address redirects
 * here, so its hide form is offered here too.
 */
export function AddonSighting({ seen }: { seen: Player }) {
  return (
    <Card>
      <section aria-labelledby="armory-addon-sighting" data-part="addon-sighting" className="space-y-3 text-sm">
        <h2 id="armory-addon-sighting" className="text-h2 text-fg">Seen by the Everloot addon</h2>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          <Pair label="Last seen by the addon">{seen.lastSeen}</Pair>
          <div className="min-w-0"><dt className="text-cell-2 text-muted">Realm</dt><dd className="text-cell text-fg" title={seen.realm}>{realmLabel(seen.realm)}</dd></div>
          <Pair label="Level seen">{seen.level}</Pair>
          <div className="min-w-0"><dt className="text-cell-2 text-muted">Guild seen</dt><dd className="text-cell text-fg">
            {seen.guild ? (guildsOn() ? <Link href={guildPath(seen.realm, seen.guild)} className={link}>{seen.guild}</Link> : seen.guild) : "None seen"}
          </dd></div>
        </dl>
        <p className="text-fg-2">
          {PLAYER_SIGHTING_LINE}{" "}
          <Link href={optOutPath(seen)} rel="nofollow" className={link}>Hide this sighting</Link>.
        </p>
      </section>
    </Card>
  );
}
