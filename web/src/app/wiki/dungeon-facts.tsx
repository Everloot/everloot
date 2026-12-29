import EntityLink from "@/components/EntityLink";
import Link from "@/components/Link";
import { Badge, Card, SectionHeading } from "@/components/ui";
import { bossLine, bossRows, instanceTitle, type InstancePlace } from "@/lib/instances";
import { lookHasCard, type ItemLook } from "@/lib/item-look";
import type { ShownItemName } from "@/lib/items";
import { mapHref } from "@/lib/map-view";
import { dayLabel } from "@/lib/report-labels";
import { STORAGE_UNREACHABLE } from "@/lib/upload-store";
import type { DungeonFacts } from "@/lib/wiki-dungeon";
import { zoneHref } from "@/lib/zones";
import { WORLD_MAP } from "@/lib/world-map";
import type { DungeonRecords } from "@/lib/wiki-dungeon-records";
import type { LoadingArt } from "@/lib/game-assets";

/** The line under a dungeon or raid page's "Before you go", which keeps the advice apart from the facts. */
export const ADVICE_NOTE = "Advice in Everloot's own words, not data from the game files or from players.";

const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";

/** A released zone and a spot in it: the zone's page, and the map at that spot. */
function Place({ place }: { place: InstancePlace }) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      <Link href={zoneHref(place.mapId, place.zoneName)} className={link}>{place.zoneName}</Link>
      <Link href={mapHref({ mapId: place.mapId, x: place.x, y: place.y })} className="font-mono text-xs text-muted hover:underline underline-offset-4">{place.x}, {place.y}</Link>
    </span>
  );
}

const placeKey = (p: InstancePlace) => `${p.mapId}-${p.x}-${p.y}`;

/**
 * The infobox of a dungeon or raid page. The level and entrance the game files give carry the unconfirmed marker; an
 * entrance 3 installs zoned in from says how many and when last. A fact no source gives has no row, and a box with no
 * row is not drawn.
 */
export function DungeonGlance({ facts }: { facts: DungeonFacts }) {
  const { row, level, unreachable } = facts;
  if (level === null && !row.files.length && !row.confirmed.length && !row.difficulties.length) return null;
  const difficulties = new Set(row.difficulties.map((id) => {
    const difficulty = WORLD_MAP.difficulties?.[id];
    const name = difficulty?.name ?? `Difficulty ${id}`;
    return difficulty?.maxPlayers && difficulty.maxPlayers > 0 ? `${name}, up to ${difficulty.maxPlayers} players` : name;
  }));
  return (
    <Card as="section" aria-labelledby="at-a-glance">
      <h2 id="at-a-glance" className="text-xl font-semibold tracking-tight text-fg">At a glance</h2>
      {unreachable && <p className="mt-2 text-meta text-warning">{STORAGE_UNREACHABLE} Players&apos; reports cannot be shown until it is back; what is here is from the game files.</p>}
      <dl data-wiki-facts className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        {level !== null && (
          <>
            <dt className="text-muted">Level</dt>
            <dd className="text-fg">{level} <Badge tone="files" /></dd>
          </>
        )}
        {difficulties.size > 0 && (
          <>
            <dt className="text-muted">Difficulties in the files</dt>
            <dd className="space-y-1">
              {[...difficulties].map((label) => <div key={label}>{label} <Badge tone="files" /></div>)}
            </dd>
          </>
        )}
        {row.files.length > 0 && (
          <>
            <dt className="text-muted">Entrance</dt>
            <dd className="space-y-1">
              {row.files.map((p) => <div key={placeKey(p)} className="flex flex-wrap items-center gap-2"><Place place={p} /><Badge tone="files" /></div>)}
            </dd>
          </>
        )}
        {row.confirmed.length > 0 && (
          <>
            <dt className="text-muted">Confirmed entrance</dt>
            <dd className="space-y-1">
              {row.confirmed.map((p) => (
                <div key={placeKey(p)} className="flex flex-wrap items-baseline gap-x-2"><Place place={p} /><span className="text-fg-2">from {p.installs} installs, last seen {dayLabel(p.lastSeen)}</span></div>
              ))}
            </dd>
          </>
        )}
      </dl>
      <p className="mt-4 border-t border-line pt-3 text-meta text-muted">Unconfirmed facts come from game files. An entrance is confirmed once 3 installs report zoning in there.</p>
      <p className="mt-3 text-sm"><Link href={facts.href} className={link}>{instanceTitle(row)} in the database</Link></p>
    </Card>
  );
}

/**
 * Confirmed bosses keep their evidence; file-only encounters stay unconfirmed, including when storage is down.
 */
export function DungeonBosses({ facts }: { facts: DungeonFacts }) {
  const bosses = bossRows(facts.unreachable ? { bosses: [], encounters: facts.row.encounters } : facts.row);
  if (!bosses.length) return null;
  return (
    <section aria-labelledby="bosses" className="mt-12">
      <SectionHeading id="bosses" note="Encounters from the game files are unconfirmed. Player reports appear once 3 installs report an encounter ending here. Kills count every install's kills together; wipes are not kills.">
        Bosses
      </SectionHeading>
      <ul className="divide-y divide-line rounded-card border border-line bg-panel text-sm text-fg-2">
        {bosses.map((b) => (
          <li key={b.encounterId} className="px-4 py-3">
            {b.boss ? bossLine({ ...b.boss, name: b.name }) : b.name ?? `Encounter ${b.encounterId}`}
            {!b.boss && b.reported > 0 && ` · ${b.reported} of 3 installs reported`} {b.filesName && <Badge tone="files" />}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The name printed for an item and where it is from: the one these records agree on, else its look's (which can be read from an older view). */
function printedName(agreed: string | null | undefined, look: ItemLook | undefined): Pick<ShownItemName, "name" | "source"> | null {
  return agreed ? { name: agreed, source: "players" } : look?.name ?? null;
}

/** An item by its printed name, with the quality and icon its own page shows; "Item N" only where no source names it. */
function RecordedItem({ id, name, look }: { id: number; name: string | null; look?: (id: number) => ItemLook }) {
  const x = look?.(id);
  const printed = printedName(name, x);
  return <EntityLink kind="item" id={id} name={printed?.name} icon={x?.icon} quality={x?.quality} unconfirmed={printed?.source === "files"} noCard={x ? !printed && !lookHasCard(x) : undefined} />;
}

/** The loot one boss was seen to drop, in the order the records give it. */
function lootByBoss(loot: DungeonRecords["loot"]) {
  const bosses = new Map<number, { encounterId: number; boss: string; drops: DungeonRecords["loot"] }>();
  for (const drop of loot) {
    const entry = bosses.get(drop.encounterId) ?? { encounterId: drop.encounterId, boss: drop.boss, drops: [] };
    entry.drops.push(drop);
    bosses.set(drop.encounterId, entry);
  }
  return [...bosses.values()];
}

export function DungeonRecordedFacts({ records, look }: { records: DungeonRecords; look?: (id: number) => ItemLook }) {
  if (records.unavailable) return <p className="mt-8 text-sm text-warning">Player reports are unavailable. Recorded loot and quests are unknown until storage is back.</p>;
  const sources = new Set([
    ...records.loot.map((drop) => printedName(drop.itemName, look?.(drop.itemId))?.source),
    ...records.quests.flatMap((quest) => quest.rewards.map((id, i) => printedName(quest.rewardNames[i], look?.(id))?.source)),
  ]);
  return (
    <div className="mt-12 space-y-10">
      <p className="text-meta text-muted">
        {records.dataAsOf ? `Player reports up to ${dayLabel(records.dataAsOf)}.` : "The date of the newest player report is not recorded."} Some may be from earlier builds.
        {sources.has("wiki") && (sources.has("files")
          ? <> Item names players have not confirmed yet are from the Warcraft Wiki, except the ones marked <Badge tone="files" />, which are from the game files.</>
          : " Item names players have not confirmed yet are from the Warcraft Wiki.")}
      </p>
      <section aria-labelledby="recorded-loot">
        <SectionHeading id="recorded-loot" note="What players looted from the bosses confirmed above. It is not a full loot table, and it does not tell difficulties apart. A loot window is a recorded loot, not a verified kill.">Recorded boss loot</SectionHeading>
        {records.loot.length ? <ul className="divide-y divide-line rounded-card border border-line bg-panel text-sm text-fg-2">{lootByBoss(records.loot).map(({ encounterId, boss, drops }) => (
          <li key={encounterId} className="px-4 py-3">
            <h3 className="font-semibold text-fg">{boss}</h3>
            <ul className="mt-2 space-y-2">{drops.map((drop) => (
              <li key={`${drop.sourceNpcId}-${drop.itemId}`} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <RecordedItem id={drop.itemId} name={drop.itemName} look={look} />
                <span className="text-meta text-muted">dropped {drop.drops} {drop.drops === 1 ? "time" : "times"} in {drop.kills} loot {drop.kills === 1 ? "window" : "windows"}, from {drop.reporters} installs</span>
              </li>
            ))}</ul>
          </li>
        ))}</ul> : <p className="text-sm text-muted">No public boss loot observations yet. Unrecorded does not mean a boss drops nothing.</p>}
      </section>
      <section aria-labelledby="recorded-quests">
        <SectionHeading id="recorded-quests" note="Quests that players' reports agree belong to this dungeon.">Recorded dungeon quests</SectionHeading>
        {records.quests.length ? <ul className="divide-y divide-line rounded-card border border-line bg-panel text-sm text-fg-2">{records.quests.map((quest) => (
          <li key={quest.questId} className="px-4 py-3">
            <p>
              <Link href={`/database/quests/${quest.questId}`} className={quest.title ? "text-tip-yellow underline decoration-edge underline-offset-4 hover:decoration-fg" : link}>{quest.title ?? `Quest ${quest.questId}`}</Link>
              {quest.side && ` · ${quest.side}`}
              {quest.giverNpcId !== null && <> · given by <EntityLink inline kind="npc" id={quest.giverNpcId} name={quest.giverName} /></>}
            </p>
            {quest.rewards.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="text-meta text-muted">{quest.rewards.length === 1 ? "Reward" : "Rewards"}</span>
                {quest.rewards.map((id, i) => <RecordedItem key={id} id={id} name={quest.rewardNames[i] ?? null} look={look} />)}
              </div>
            )}
          </li>
        ))}</ul> : <p className="text-sm text-muted">No public dungeon quest reports yet. This does not mean there are no quests here.</p>}
      </section>
      <p className="text-sm text-muted">After your run, <Link href="/upload" className={link}>upload the addon&apos;s saved data</Link> to help confirm what is here. Gameplay facts appear once three separate installs agree.</p>
    </div>
  );
}

export function DungeonLoadingArt({ art }: { art: LoadingArt | null }) {
  if (!art) return null;
  return (
    <figure className="min-w-0">
      {/* Approved loading-screen art; never an interior map or evidence of an encounter. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={art.small?.url ?? art.url} width={art.small?.width ?? art.width} height={Math.round((art.small?.width ?? art.width) * 9 / 16)} alt="" className="aspect-video h-auto w-full rounded-card object-cover" />
      <figcaption className="mt-2 text-meta text-muted">Loading-screen artwork from the game files. <Link href="/methodology#credits" className={link}>Blizzard artwork credits</Link>. This is not an interior map.</figcaption>
    </figure>
  );
}
