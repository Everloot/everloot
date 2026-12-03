import Link from "@/components/Link";
import { Card, Disclosure, Tabs } from "@/components/ui";
import { trackedDungeons, type CharacterProgress } from "@kb/progression";
import type { ArmoryCharacter } from "@/lib/armory-store";
import type { DungeonsAndRaidsData, InstanceClear } from "@/lib/dungeon-clears";
import { loadingArt, type LoadingArt, type SiteAssets } from "@/lib/game-assets";
import { link } from "../../parts";

const dungeons = trackedDungeons();
// Blizzard's Forever raid overview gives these first-tier names, sizes and boss totals.
const OPENING_DAY = "2026-12-09";
const OPENING_RAIDS = [
  { name: "Barrow Deeps", players: 10, bosses: 8 },
  { name: "Hyjal Summit", players: 20, bosses: 13 },
  { name: "Onyxia’s Lair", players: 40, bosses: 1, id: 249 },
] as const;

// These milestones and final quests were checked against Blizzard's Forever quest records.
const ATTUNEMENT = {
  Alliance: [{ id: 4182, name: "Dragonkin Menace" }, { id: 4322, name: "Jail Break!" }, { id: 6501, name: "The Dragon’s Eye" }, { id: 6502, name: "Drakefire Amulet" }],
  Horde: [{ id: 4903, name: "Warlord’s Command" }, { id: 6569, name: "Oculus Illusions" }, { id: 6601, name: "Ascension…" }, { id: 6602, name: "Blood of the Black Dragon Champion" }],
};

function OnyxiaAttunement({ character }: { character: ArmoryCharacter }) {
  const faction = character.faction;
  if (faction !== "Horde" && faction !== "Alliance") return null;
  const steps = ATTUNEMENT[faction];
  const completed = character.details?.quests?.completed;
  const done = completed && new Set(completed);
  const final = done?.has(steps[steps.length - 1]!.id);
  const next = done && steps.find(({ id }) => !done.has(id));
  return <Disclosure wide summary={<span className="flex flex-wrap items-baseline gap-x-2">
    <span className="text-sm">Onyxia attunement</span>
    <span className="font-mono text-meta font-normal tabular-nums text-fg-2">{final ? "Final quest recorded" : done ? `${steps.filter(({ id }) => done.has(id)).length} / ${steps.length} milestones` : "Not read"}</span>
  </span>}>
    <ul className="space-y-1 pb-2 text-sm text-fg-2">
      {steps.map((step) => <li key={step.id} className="flex justify-between gap-2">
        <Link href={`/database/quests/${step.id}`} className={link}>{step.name}</Link><span className="text-meta">{done?.has(step.id) ? "Completed" : "Unrecorded"}</span>
      </li>)}
    </ul>
    {next && !final && <p className="pb-2 text-meta text-fg-2">Next tracked milestone: {next.name}.</p>}
    <Link href="/news/wow-forever-raids-dec-9-onyxia-attunement" className={`inline-flex min-h-11 items-center ${link}`}>Full attunement guide</Link>
  </Disclosure>;
}

function InstanceCard({ name, meta, art, bosses = [], row, history, href, unavailable }: {
  name: string;
  meta: string;
  art: LoadingArt | null;
  bosses?: CharacterProgress["bosses"];
  row?: CharacterProgress;
  history?: InstanceClear;
  href?: string;
  unavailable?: string;
}) {
  const thumbnail = art?.small ?? art;
  const killed = row?.killed ?? null;
  return <li className="min-w-0 overflow-hidden rounded-control border border-line" data-armory-instance={name}>
    <div className="relative isolate flex min-h-20 items-end overflow-hidden bg-canvas p-2.5">
      {thumbnail && <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={thumbnail.url} alt="" loading="lazy" decoding="async" className="absolute inset-0 -z-10 h-full w-full object-cover" />
        <span aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-black/95 via-black/65 to-transparent" />
      </>}
      <div className={thumbnail ? "text-white" : "text-fg"}>
        <h3 className="text-sm font-semibold leading-tight [overflow-wrap:anywhere]">{name}</h3>
        <p className="mt-1 text-meta">{meta}</p>
      </div>
    </div>
    {(killed !== null || unavailable || bosses.length > 0) && <div className="space-y-1.5 px-2.5 py-1.5">
      {unavailable && <p className="text-meta text-fg-2">{unavailable}</p>}
      {row && killed !== null && row.total > 0 && <>
        <p className="text-meta text-fg">
          <span className="font-mono tabular-nums">{killed} / {row.total}</span> bosses defeated
        </p>
        <progress className="block h-1 w-full accent-accent" value={killed} max={row.total} aria-label={`${name} bosses defeated`} />
      </>}
      {bosses.length > 0 && <details>
        <summary className="min-h-11 cursor-pointer py-3 text-meta text-fg">Boss checklist</summary>
        <ul className="space-y-2 pb-2 text-meta text-fg-2">
          {bosses.map((boss) => {
            const clear = history?.bosses.find((b) => b.id === boss.id);
            return <li key={boss.id}>
              <span className="font-medium text-fg">{boss.name}</span>
              {row && killed !== null && <span className="block">{row.defeated.includes(boss.id) ? "Defeated" : "No kill recorded"}</span>}
              {clear?.kills != null && <span className="block">{clear.kills} {clear.kills === 1 ? "kill" : "kills"}</span>}
              {clear?.firstKillDay && <span className="block">First <time dateTime={clear.firstKillDay}>{clear.firstKillDay}</time></span>}
              {clear?.lastKillDay && clear.lastKillDay !== clear.firstKillDay && <span className="block">Latest <time dateTime={clear.lastKillDay}>{clear.lastKillDay}</time></span>}
            </li>;
          })}
        </ul>
        {href && <Link href={href} className={`inline-flex min-h-11 items-center text-meta ${link}`}>Instance details</Link>}
      </details>}
    </div>}
  </li>;
}

export function ProgressionSummary({ data, instances, now, assets = null, links = {} }: {
  data: DungeonsAndRaidsData;
  instances: readonly CharacterProgress[];
  now: Date;
  assets?: Pick<SiteAssets, "loadingScreens"> | null;
  links?: Readonly<Record<number, string>>;
}) {
  const upcoming = now.toISOString().slice(0, 10) < OPENING_DAY;
  const raidRows = OPENING_RAIDS.map((raid) => {
    const row = instances.find((r) => r.group === "Raids" && ("id" in raid ? r.id === raid.id : r.name.replace(/^The /, "") === raid.name));
    return { ...raid, row, counted: row?.total === raid.bosses, art: loadingArt(assets, ("id" in raid ? raid.id : row?.id) ?? 0) };
  });
  const completeCatalog = raidRows.every((raid) => raid.counted);
  const raidClears = !upcoming && data.synced && completeCatalog ? raidRows.filter((raid) => raid.row?.state === "cleared").length : null;
  const dungeonRows = dungeons.map((dungeon) => ({
    ...dungeon, row: instances.find((r) => r.id === dungeon.id), art: loadingArt(assets, dungeon.id),
  }));
  const count = (cleared: number | null, total: number) => <span className="ml-1 font-mono tabular-nums">{cleared ?? "—"} / {total || "—"}</span>;
  const history = (id: number) => data.instances.find((entry) => entry.id === id);
  const dungeonNote = !data.synced ? "No public kill history" : data.summary ? "Tracked dungeons · Lifetime clears" : "Dungeon checklist unavailable";
  const raidNote = upcoming ? "Opening tier · Opens Dec 9" : !data.synced ? "No public kill history" : !completeCatalog ? "Some boss lists are unverified" : "Opening tier · Lifetime clears";
  return <Card as="section" padding="custom" className="space-y-2 px-3 py-2.5 sm:px-4" aria-labelledby="armory-tracking" data-armory-progression-summary>
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <h2 id="armory-tracking" className="text-base font-semibold text-fg">Progression</h2>
      <a href="#progress" className={`inline-flex min-h-11 items-center text-sm ${link}`}>Dungeon &amp; boss history</a>
    </div>
    <Tabs label="Progression type" wrap tabs={[
      { id: "progress-dungeons", label: <>Dungeons cleared {count(data.summary?.cleared ?? null, data.summary?.total ?? dungeons.length)}</>, panel: <div className="space-y-2">
        <p className="text-meta text-fg-2">{dungeonNote}</p>
        <ul aria-label="Tracked dungeons" className="grid grid-cols-2 items-start gap-2 md:grid-cols-3 xl:grid-cols-5">
          {dungeonRows.map(({ id, name, bosses, art, row }) => <InstanceCard key={id} name={name} meta={`${bosses.length} tracked bosses`}
            art={art} bosses={bosses} row={row} history={history(id)} href={links[id]} />)}
        </ul>
      </div> },
      { id: "progress-raids", label: <>Current-tier raids cleared {count(raidClears, OPENING_RAIDS.length)}</>, panel: <div className="space-y-2">
        <p className="text-meta text-fg-2">{raidNote}</p>
        <ul aria-label="Current raid tier" className="grid grid-cols-2 items-start gap-2 sm:grid-cols-3">
          {raidRows.map(({ name, players, bosses, counted, row, art }) => <InstanceCard key={name} name={name}
            meta={`${players} players · ${bosses} ${bosses === 1 ? "boss" : "bosses"}`} art={art}
            unavailable={!upcoming && !counted ? "Boss list unverified" : undefined}
            row={!upcoming && counted ? row : undefined} bosses={!upcoming && counted ? row?.bosses : undefined}
            history={row ? history(row.id) : undefined} href={row ? links[row.id] : undefined} />)}
        </ul>
      </div> },
    ]} />
    {[...dungeonRows, ...raidRows].some((r) => r.art) && <p className="text-meta text-muted">Loading art © Blizzard Entertainment</p>}
  </Card>;
}

export function CharacterCompletion({ character }: { character: ArmoryCharacter }) {
  const details = character.details;
  const rows = [
    { label: "Quests completed", count: details?.quests?.completed.length, href: "#quests" },
    { label: "Achievements earned", count: details?.achievements?.rows.length, href: "#achievements" },
    { label: "Exalted reputations", count: details?.reputations?.rows.filter((row) => row.standing.toLowerCase() === "exalted").length, href: "#reputations" },
    ...(details?.playHistory?.collections?.mounts !== undefined ? [{ label: "Mounts listed", count: details.playHistory.collections.mounts, href: "/database/mounts" }] : []),
    ...(details?.playHistory?.collections?.pets !== undefined ? [{ label: "Pet species listed", count: details.playHistory.collections.pets, href: "/database/pets" }] : []),
  ];
  return <Card as="section" padding="custom" className="space-y-2 px-3 py-2.5 sm:px-4" aria-labelledby="armory-completion-title" data-armory-completion>
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <h2 id="armory-completion-title" className="text-base font-semibold text-fg">Completionist</h2>
      <Link href="/tools/collections" className={`inline-flex min-h-11 items-center text-sm ${link}`}>Collections</Link>
    </div>
    <ul className="divide-y divide-line border-t border-line">
      {rows.map(({ label, count, href }) => <li key={href}>
        <a href={href} className={`flex min-h-11 items-center justify-between gap-2 text-sm ${link}`}>
          <span>{label}</span><span className="font-mono tabular-nums">{count?.toLocaleString("en-US") ?? "Not read"}</span>
        </a>
      </li>)}
    </ul>
    <OnyxiaAttunement character={character} />
  </Card>;
}
