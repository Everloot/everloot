import type { ReactNode } from "react";
import Link from "@/components/Link";
import { Badge, Card, Disclosure } from "@/components/ui";
import DungeonsAndRaids from "@/components/progress/DungeonsAndRaids";
import type { DungeonsAndRaidsData } from "@/lib/dungeon-clears";
import { ARMORY_BOARDS, metricValue, readLine } from "@/lib/armory";
import { timeAgo } from "@/lib/time";
import { blizzardBossKillsLine, ProfessionList } from "../../profile";
import type { ArmoryCharacter } from "@/lib/armory-store";
import { MIN_KNOWN_SLOTS, type FileLevelView } from "@/lib/armory-file-levels";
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

const RANKED_ITEM_LEVEL = "Ranked item level";

/** What a fact's label means, on hover. Gear Score is Everloot's own number, not the GearScore addon's. */
const DT_TITLE: Record<string, string> = {
  [RANKED_ITEM_LEVEL]: ARMORY_BOARDS["item-level"].lede,
  "Gear Score": "Everloot's weighted item level: each item level weighted by its slot's stat budget. Not the GearScore addon's number.",
};

/**
 * An item level or Gear Score of 0 reads as a dash, as /players shows it, not a 0 that looks like a missing read. While
 * something is worn (a level 1 character: most slots empty and counting 0) the dash says why on hover.
 */
function itemLevelValue(c: ArmoryCharacter, value: number, shown: ReactNode): ReactNode {
  if (value !== 0) return shown;
  return c.equipment.length > 0 ? <span title="Under 1: most slots are empty and count 0">—</span> : "—";
}

/**
 * The first line under the header: the numbers that say how geared the character is and how fresh the read is. A
 * number the read did not bring is left out, never shown as 0. The read age names its exact time on hover.
 */
export function CharacterFacts({ character: c, lastRead, now, computed }: {
  character: ArmoryCharacter; lastRead: string | null; now: number;
  /** Numbers computed on the page from the game files' item levels (lib/armory-file-levels.ts), not stored ones. */
  computed?: FileLevelView["computed"];
}) {
  const withheld = Boolean(computed?.withheld) && c.itemLevel === null;
  const items: [string, ReactNode][] = [
    // The number the item-level board ranks (its formula on the dt); the sheet's Blizzard average is a second number.
    ...(c.itemLevel !== null ? [[RANKED_ITEM_LEVEL, itemLevelValue(c, c.itemLevel, metricValue("item-level", c.itemLevel))] as [string, ReactNode]]
      // Too few item levels known to compute one: said in place, never a number from unknown slots counted 0.
      : withheld ? [[RANKED_ITEM_LEVEL, <span key="few" className="block font-sans text-sm leading-5 text-fg-2">Not enough item levels known yet</span>] as [string, ReactNode]] : []),
    ...(c.gearScore !== null ? [["Gear Score", itemLevelValue(c, c.gearScore, metricValue("gear-score", c.gearScore))] as [string, ReactNode]] : []),
    ...(c.honorableKills !== null ? [["Honorable kills", metricValue("honorable-kills", c.honorableKills)] as [string, ReactNode]] : []),
    ...(lastRead ? [["Last read", <time key="read" dateTime={lastRead} title={readLine(lastRead)}>{timeAgo(Date.parse(lastRead), now)}</time>] as [string, ReactNode]] : []),
  ];
  if (items.length === 0) return null;
  const made = [computed?.itemLevel && "Ranked item level", computed?.gearScore && "Gear Score"].filter(Boolean);
  const notes = [
    made.length > 0 ? `${made.join(" and ")} ${made.length > 1 ? "are" : "is"} computed on this page from the game files' item levels, as Blizzard's armory no longer sends them: computed from ${computed!.slots} of 17 slots, leaving out items with no known level; not ranked until a read stores them.` : null,
    withheld ? `Item levels are known for ${computed!.slots} of 17 slots: Ranked item level and Gear Score need at least ${MIN_KNOWN_SLOTS}, as Blizzard's armory no longer sends item levels and the game files lack some items.` : null,
    c.itemLevel !== null && !computed?.itemLevel ? "Everloot averages 17 slots. An empty slot counts as 0 and a two-handed weapon fills both hands." : null,
    c.itemLevel !== null && c.averageItemLevel !== null ? "Ranked item level uses Everloot's 17-slot formula; Blizzard's average item level counts what Blizzard counts." : null,
    c.gearScore !== null ? "Gear Score is Everloot's weighted item level, not the GearScore addon's number." : null,
    // The two read the same 17 levels, so close levels round to the same number: said, so two equal tiles do not read as a bug.
    c.gearScore !== null && c.gearScore !== 0 && c.gearScore === c.itemLevel ? "Gear Score weighs the same 17 item levels by each slot's stat budget, so it matches the ranked item level when the gear's levels are close." : null,
  ].filter((n): n is string => n !== null);
  // Counts in mono with tabular figures; the read age is words ("3 days ago"), so it is sans (docs/design/direction.md).
  return (<>
    <dl data-character-facts aria-label="At a glance" className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3 sm:gap-x-6 lg:grid-cols-6">
      {items.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-meta text-muted" {...(DT_TITLE[label] ? { title: DT_TITLE[label] } : {})}>{label}</dt><dd className={`${label === "Last read" ? "" : "font-mono tabular-nums "}text-lg text-fg`}>{value}</dd></div>)}
    </dl>
    {made.length > 0 && <p className="text-meta text-fg-2">{made.join(" and ")} {made.length > 1 ? "use" : "uses"} item levels from the game files. Rankings use stored armory reads.</p>}
    {notes.length > 0 && <Disclosure summary="How gear metrics are calculated" as="h2">
      <div data-facts-note className="space-y-2 text-meta text-fg-2">
        {notes.map((note) => <p key={note}>{note}</p>)}
      </div>
    </Disclosure>}
  </>);
}

/** A board rank as a badge with its scope ("EU Normal · Item level #6 of 20,943"), linking to that board. */
export interface RankBadge { label: string; href: string; position?: number; population?: number; change?: { places: number; since: string } }

/**
 * The character page lays them out in columns of the page's full width. `wrap` is for a narrower box (one side of the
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
 * The summary in the model's place of the sheet: the average item level, then the key stats from the last stats read.
 * The item level, Gear Score and ranks sit above the sheet (CharacterFacts, RankBadges).
 */
export function SheetSummary({ character: c }: { character: ArmoryCharacter }) {
  const stats = c.details?.statistics?.rows ?? [];
  const key = KEY_STATS.flatMap((label) => stats.filter((s) => s.label === label));
  if (c.averageItemLevel === null && key.length === 0) return null;
  return (
    <section aria-label="Summary" data-sheet-summary className="flex flex-col gap-4 rounded-card border border-edge bg-panel p-4">
      {c.averageItemLevel !== null && <dl><Pair label="Blizzard's average item level">{itemLevelValue(c, c.averageItemLevel, c.averageItemLevel)}</Pair></dl>}
      {key.length > 0 && <dl aria-label="Key stats" className={`grid grid-cols-2 gap-x-4 gap-y-3 ${c.averageItemLevel === null ? "" : "border-t border-line pt-4"}`}>
        {key.map((s) => <Pair key={s.label} label={s.label}>{s.value.toLocaleString("en-US", { maximumFractionDigits: 2 })}{s.percent ? "%" : ""}</Pair>)}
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
