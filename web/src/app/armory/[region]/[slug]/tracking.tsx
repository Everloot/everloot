import Link from "@/components/Link";
import { Card, Disclosure } from "@/components/ui";
import { trackedDungeons, type CharacterProgress } from "@kb/progression";
import type { ArmoryCharacter } from "@/lib/armory-store";
import type { DungeonsAndRaidsData } from "@/lib/dungeon-clears";
import { link } from "../../parts";

const dungeonTotal = trackedDungeons().length;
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

export function ProgressionSummary({ data, instances, now }: {
  data: DungeonsAndRaidsData;
  instances: readonly CharacterProgress[];
  now: Date;
}) {
  const upcoming = now.toISOString().slice(0, 10) < OPENING_DAY;
  const raidRows = OPENING_RAIDS.map((raid) => {
    const row = instances.find((r) => r.group === "Raids" && ("id" in raid ? r.id === raid.id : r.name.replace(/^The /, "") === raid.name));
    return { ...raid, row, counted: row?.total === raid.bosses };
  });
  const completeCatalog = raidRows.every((raid) => raid.counted);
  const raidClears = !upcoming && data.synced && completeCatalog ? raidRows.filter((raid) => raid.row?.state === "cleared").length : null;
  const counters = [
    { label: "Dungeons cleared", cleared: data.summary?.cleared ?? null, total: data.summary?.total ?? dungeonTotal,
      note: data.synced ? (data.summary ? "Tracked dungeons" : "Dungeon checklist unavailable") : "No public kill history" },
    { label: "Current-tier raids cleared", cleared: raidClears, total: OPENING_RAIDS.length,
      note: upcoming ? "Opens Dec 9" : !data.synced ? "No public kill history" : !completeCatalog ? "Some boss lists are unverified" : "Lifetime clears" },
  ];
  return <Card as="section" padding="custom" className="space-y-2 px-3 py-2.5 sm:px-4" aria-labelledby="armory-tracking" data-armory-progression-summary>
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <h2 id="armory-tracking" className="text-base font-semibold text-fg">Progression</h2>
      <a href="#progress" className={`inline-flex min-h-11 items-center text-sm ${link}`}>Dungeon &amp; boss history</a>
    </div>
    <dl className="grid grid-cols-2 gap-2">
      {counters.map(({ label, cleared, total, note }) => <div key={label} className="min-w-0 rounded-control border border-line px-2 py-1.5">
        <dt className="text-meta text-muted">{label}</dt>
        <dd className="font-mono text-lg tabular-nums text-fg">
          {cleared ?? "—"} / {total || "—"}
          {cleared !== null && total > 0 && <progress aria-hidden="true" className="mb-1 block h-1 w-full accent-accent" value={cleared} max={total} />}
          <span className="block font-sans text-meta text-fg-2">{note}</span>
        </dd>
      </div>)}
    </dl>
    <ul aria-label="Current raid tier" className="divide-y divide-line border-t border-line">
      {raidRows.map(({ name, players, bosses, counted, row }) => <li key={name} className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 py-1 text-sm">
        <span className="font-medium text-fg">{name} <span className="font-normal text-muted">· {players} players</span></span>
        <span className="font-mono text-meta tabular-nums text-fg-2">{upcoming ? `${bosses} ${bosses === 1 ? "boss" : "bosses"}` : !counted ? "Boss list unverified" : row?.killed == null ? "No public kill history" : `${row.killed} / ${bosses} bosses`}</span>
      </li>)}
    </ul>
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
