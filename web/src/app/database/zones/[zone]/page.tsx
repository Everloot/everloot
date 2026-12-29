import type { Metadata } from "next";
import { trailFor } from "@/lib/breadcrumbs";
import Link from "@/components/Link";
import { notFound, permanentRedirect } from "next/navigation";
import AdSlot from "@/components/AdSlot";
import EntityLink from "@/components/EntityLink";
import ZonePreview from "./ZonePreview";
import EntityMap from "../../EntityMap";
import { entityMapZones, type MapMark } from "../../entity-map";
import {
  AgreementMeter, Badge, Card, DataTable, Disclosure, ResultStrip, SectionHeading, Tabs,
  filledColumns, type Column, type SparseColumn, type TabItem,
} from "@/components/ui";
import { observedLine, reportedLine } from "@/lib/evidence";
import { GAME_NAME_TITLE } from "@/components/EntityRelations";
import { loadItemSetNames, loadQuestNames, loadSiteAssets, loadSpellNames } from "@/lib/game-assets";
import { CLIENT_LAYER } from "@kb/client-layer-file";
import { computeRollups, loadLootTables, loadWorldFacts } from "@/lib/rollup-compute";
import { zoneCoverageHref } from "@/lib/coverage-view";
import { gatheredObjects, zoneFarmLinks } from "@/lib/farming";
import { loadItemLooks, lookHasCard } from "@/lib/item-look";
import ItemTip from "@/components/game/ItemTip";
import { loadProfessions } from "@/lib/profession-store";
import { loadStoredMapCells } from "@/lib/map-cells-store";
import { mapCellsEmpty, zoneBandCells } from "@/lib/map-cells";
import { bandLabel } from "@/lib/map-view";
import { rateWithRange } from "../../loot-tables";
import { METHOD_LINE } from "@kb/loot-tables";
import { zoneItems, type ZoneItem, type ZoneItemSource } from "@/lib/zone-items";
import { wikiHref, zoneWikiPage } from "@/lib/wiki";
import { bossLine, entranceLinks, instanceHref, loadSightings } from "@/lib/instances";
import { confirmedLine, dayLabel } from "@/lib/report-labels";
import { pageMetadata } from "@/lib/seo";
import { STORAGE_UNREACHABLE } from "@/lib/upload-store";
import { pinLink, WORLD_MAP } from "@/lib/world-map";
import {
  hasConfirmed, hasContent, parseZoneSegment, ZONE_LEVELS_NOTE, zoneByMapId, zoneContents, zoneFlightPins, zoneFlightsFrom, zoneHref, zoneLevelRanges, zoneLevelsText, zoneMapHref,
  type ZoneEntrance, type ZoneFaction, type ZoneFlight, type ZoneNpc, type ZoneQuest, type ZoneTreasure,
} from "@/lib/zones";
import { aboutTime, FLIGHT_SPEED } from "@/lib/flight-routes";
import { pinHref } from "@/lib/map-view";
import Coins from "@/components/ui/Coins";
import { SIDE_LABEL, SIDE_TONE } from "@/lib/world-lists";
import type { NpcRank } from "@kb/world-pages";
import type { Fact } from "@/components/ui/Facts";
import { zoneLore } from "@/lib/zone-lore";
import { gearFor, TERRAIN_BUILD, TERRAIN_PATH, zoneTerrain } from "@/lib/terrain";
import TerrainGearTable from "@/components/TerrainGearTable";
import { instanceRows } from "@/lib/instances";
import { zonePlaces, type ZonePoi } from "@/lib/places";
import { CLIENT_LABEL } from "@kb/edges";
import { UNAVAILABLE } from "@/lib/lore";
import { EMPTY, EmptyTab, EntityPage, FREQUENCY } from "../../entity";
import { EntityIcon } from "@/components/game/EntityIcon";
import { listQuery, PER_PAGE, type Search } from "../../list-parts";
import EntityComments from "@/components/comments/EntityComments";
import EntityScreenshots from "@/components/screenshots/EntityScreenshots";
import EntityChanges, { changesFor } from "../../entity-changes";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ zone: string }>; searchParams?: Promise<Search> };

const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";

/** Resolves the segment to a released zone, or null; a held-back zone is the same as one that does not exist. */
function find(segment: string) {
  const id = parseZoneSegment(segment);
  return id === null ? null : zoneByMapId(id) ?? null;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { zone: segment } = await props.params;
  const zone = find(segment);
  if (!zone) return { robots: { index: false, follow: true } };
  const [facts, seen] = await Promise.all([loadWorldFacts(), loadSightings()]);
  const here = facts.unreachable ? undefined : zoneContents(facts, undefined, seen).get(zone.mapId);
  // Indexed once there is something on it (a player-confirmed NPC or quest, or an entrance), and as the sitemap lists it.
  // Storage down: noindex rather than cache a thin page.
  const indexable = !facts.unreachable && hasContent(here);
  // The title names the lists the page has (an empty tab is hidden), and always the map.
  const topics = [here?.quests.length ? "Quests" : null, here?.npcs.some((n) => !n.vendor) ? "NPCs" : null].filter(Boolean);
  return {
    ...pageMetadata({
      title: `${zone.name} – WoW Forever Zone: ${topics.length ? `${topics.join(", ")} and Map` : "Map"}`,
      description: `${zone.name} in WoW: Forever (${zone.continentName}): the map, the dungeon and raid entrances, and the NPCs, vendors and quests players have confirmed.`,
      path: zoneHref(zone.mapId, zone.name),
      image: `${zoneHref(zone.mapId, zone.name)}/opengraph-image`,
    }),
    robots: { index: indexable, follow: true },
  };
}

/** One decimal each, so 55.0 lines up with 55.7 instead of reading 55. */
const position = (x: number, y: number) => `${x.toFixed(1)}, ${y.toFixed(1)}`;

/** Whose land the game files say the zone is; contested stays plain, as a quest for both sides does. */
const TERRITORY: Record<ZoneFaction, { label: string; tone: string }> = {
  alliance: { label: "Alliance territory", tone: "text-faction-alliance" },
  horde: { label: "Horde territory", tone: "text-faction-horde" },
  contested: { label: "Contested territory", tone: "text-fg-2" },
};
/** A rank badge for anything above normal, as on the NPC page. */
const RANK_LABELS: Record<NpcRank, string> = { normal: "Normal", elite: "Elite", rare: "Rare", rare_elite: "Rare elite", boss: "Boss" };

export default async function ZonePage(props: Props) {
  const { zone: segment } = await props.params;
  const zone = find(segment);
  if (!zone) notFound();
  const canonical = zoneHref(zone.mapId, zone.name);
  if (`/database/zones/${segment}` !== canonical) permanentRedirect(canonical);
  // The Items tab pages like the database lists: ?page=2, a malformed or past-the-end page is a 404. Nothing else is read.
  const query = listQuery({ page: (await props.searchParams)?.page }, []);
  if (!query) notFound();

  const [facts, seen, loot, { rates }] = await Promise.all([loadWorldFacts(), loadSightings(), loadLootTables(), computeRollups()]);
  // Entrances come from the game files, so they show even when storage is down; player reports do not.
  const here = zoneContents(facts.unreachable ? { npcs: [], quests: [], vendors: [] } : facts, undefined, facts.unreachable ? {} : seen).get(zone.mapId);
  const lore = await zoneLore(zone.mapId, zone.name);
  const shape = WORLD_MAP.zones.find((z) => z.uiMapId === zone.mapId)!;
  // The zone's own map changes, build by build (by its map id); the slot stays out when it never changed.
  const changes = changesFor({ kind: "zone", id: zone.mapId });
  const assets = await loadSiteAssets();
  const art = assets?.maps.find((m) => m.kind === "zone" && m.uiMapId === zone.mapId && !m.heldBack) ?? null;

  const npcs = (here?.npcs ?? []).filter((n) => !n.vendor);
  const vendors = (here?.npcs ?? []).filter((n) => n.vendor);
  const quests = here?.quests ?? [];
  const wikiTitles = quests.some((q) => !q.title) ? await loadQuestNames(CLIENT_LAYER.build.version) : null;
  const entrances = here?.entrances ?? [];
  const treasures = here?.treasures ?? [];
  // Items need the loot tables as well as the pins; a failed read of either is unavailable, never an empty list.
  const itemsDown = facts.unreachable || loot.unreachable;
  // Gathering reads the stored professions view the profession pages read, not the corpus.
  const gathering = facts.unreachable ? null : await loadProfessions();
  const gatherRows = gathering && !gathering.unreachable ? gathering.sightings : [];
  const gathered = gatherRows.length ? gatheredObjects(zone.mapId, gatherRows).map((id) => ({ id, name: seen.objectNames?.get(id) ?? null })) : [];
  const items = itemsDown ? [] : zoneItems(here, loot.tables, gathered);
  const itemPages = Math.max(1, Math.ceil(items.length / PER_PAGE));
  // While the loot read is down there are no rows to page, so a link to a later page still answers.
  if (!itemsDown && query.page > itemPages) notFound();
  const shownItems = items.slice((query.page - 1) * PER_PAGE, query.page * PER_PAGE);
  const itemsHref = (page: number) => `${canonical}${page > 1 ? `?page=${page}` : ""}#items`;
  // What the game files say of the ground here, and the gear whose effect works here (data/game-data/client-terrain.json).
  const terrain = zoneTerrain(zone.mapId);
  const gear = gearFor({ zone: zone.mapId });
  const gearIds = gear.flatMap((g) => g.set?.pieces ?? [g.itemId]);
  // Each gear row's name, quality and icon as the item's own page and hover card show them (lib/item-look.ts).
  const gearLook = gearIds.length ? await loadItemLooks(assets, gearIds) : null;
  const [spellNames, setNames] = gear.length
    ? await Promise.all([loadSpellNames(CLIENT_LAYER.build.version), gear.some((g) => g.set) ? loadItemSetNames(CLIENT_LAYER.build.version) : null])
    : [null, null];
  // The Items rows name, colour and draw each item as its own page, hover card and the drop tables do (lib/item-look.ts).
  const itemLookOf = shownItems.length ? await loadItemLooks(assets, shownItems.map((i) => i.itemId)) : null;
  const farmLinks = !gathering ? [] : zoneFarmLinks(zone, (here?.npcs ?? []).map((n) => n.npcId), rates, gatherRows, facts.kills);
  // Where the mobs are: the fullest squares of each level band, from the stored map cells (lib/map-cells-store.ts), a
  // few hundred KB of counts; none until the job has written them.
  const mobCells = facts.unreachable ? [] : zoneBandCells((await loadStoredMapCells())?.cells ?? mapCellsEmpty(), zone.mapId);
  const cellCentre = (i: number) => Math.round((i + 0.5) * 2 * 10) / 10;
  const wiki = zoneWikiPage(zone.mapId);
  const nameOf = (n: ZoneNpc) => n.name ?? `NPC ${n.npcId}`;
  // The page in a few lines, from the lists below only: what it is, what players reported with its agreement and date,
  // and what the game files give. Storage down: the player line says unrecorded, never zero.
  // The NPC, vendor and quest counts come from the uploads, so the snapshot's date labels them ("last upload"); the
  // treasures keep their own last-seen date. Neither borrows the other's.
  const now = Date.now();
  const count = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : null);
  const uploadDate = seen.asOf?.toISOString() ?? null;
  const treasureSeen = treasures.map((x) => x.lastSeen).filter((t): t is string => t !== null).sort().at(-1) ?? null;
  const fromUploads = [count(npcs.length, "NPC position", "NPC positions"), count(vendors.length, "vendor", "vendors"), count(quests.length, "quest", "quests"), count(items.length, "looted item", "looted items")];
  const treasureCount = count(treasures.length, "treasure", "treasures");
  const reportedParts = [fromUploads.some(Boolean) ? reportedLine(fromUploads, uploadDate, now) : null, treasureCount ? observedLine([treasureCount], treasureSeen, now) : null].filter(Boolean);
  const observed = reportedParts.length ? `${reportedParts.join(" ")} Each has three installs agreeing.` : observedLine([], null, now);
  const fromFiles = entrances.filter((e) => e.files).length, zonedIn = entrances.filter((e) => e.confirmed !== null).length;
  // No entrance is not "none exists": the game files may not place one and the player reports may not have been readable.
  const noEntrance = facts.unreachable || seen.unreachable
    ? "No entrance recorded yet in the game files; player reports could not be read just now."
    : "No entrance recorded yet: the game files place none here and players have not confirmed one.";
  const summary = [
    `A zone in ${zone.continentName}; its name and outline are from the game files.`,
    facts.unreachable ? STORAGE_UNREACHABLE : seen.unreachable ? `${observed} Treasure and entrance reports could not be read just now.` : observed,
    entrances.length
      ? `${entrances.length} ${entrances.length === 1 ? "dungeon or raid entrance" : "dungeon and raid entrances"}${fromFiles ? `, ${fromFiles} read from the game files` : ""}${zonedIn ? `, ${zonedIn} confirmed by three installs zoning in` : ""}.`
      : noEntrance,
  ];
  // An empty list is one muted line. The addon call is made once, in the notice above the tabs.
  const empty = (message: string) => <div className="px-4 sm:px-6"><EmptyTab message={message} players={false} action={null} /></div>;

  const npcColumns = (kind: "npcs" | "vendors"): Column<ZoneNpc>[] => [
    { key: "name", header: "Name", cell: (n) => (
      <span className="inline-flex flex-wrap items-center gap-x-2">
        <Link href={`/database/${kind}/${n.npcId}`} className={link}>{nameOf(n)}</Link>
        {n.rank && n.rank !== "normal" && <Badge tone="neutral">{RANK_LABELS[n.rank]}</Badge>}
      </span>
    ) },
    { key: "level", header: "Level", numeric: true, cell: (n) => n.level ?? "–" },
    { key: "at", header: "Position", numeric: true, cell: (n) => position(n.x, n.y) },
    { key: "installs", header: "Installs", cell: (n) => <AgreementMeter count={n.reporters} /> },
  ];
  // A giver or turn-in NPC that stands here goes by its agreed name; one elsewhere keeps its id.
  const npcNameHere = new Map((here?.npcs ?? []).filter((n) => n.name).map((n) => [n.npcId, n.name!]));
  const npcLink = (id: number | null) => (id === null ? "unrecorded" : <Link href={`/database/npcs/${id}`} className={link}>{npcNameHere.get(id) ?? `NPC ${id}`}</Link>);
  const allQuestColumns: SparseColumn<ZoneQuest>[] = [
    { key: "title", header: "Quest", cell: (q) => {
      // A title players agree on; else the Warcraft Wiki's, with its source in the link's hover card.
      const wiki = q.title ? undefined : wikiTitles?.names.get(q.questId)?.name;
      // The screen reader words follow the link, so its text is the title alone.
      return <>
        <Link href={`/database/quests/${q.questId}`} className={link}>{q.title ?? wiki ?? `Quest ${q.questId}`}</Link>
        {wiki && <span className="sr-only"> ({GAME_NAME_TITLE.wiki.toLowerCase()})</span>}
      </>;
    } },
    { key: "level", header: "Level", numeric: true, cell: (q) => q.level ?? "–" },
    // The side 3 installs agree it is offered to, in its faction's colour; a dash while unagreed.
    { key: "side", header: "Side", cell: (q) => (q.side ? <span className={SIDE_TONE[q.side]}>{SIDE_LABEL[q.side]}</span> : "–") },
    // Left out when no row has one (QA round 15: "unrecorded" on every row), and said once under the table.
    { key: "giver", header: "Giver", cell: (q) => npcLink(q.giverNpcId), blank: (q) => q.giverNpcId === null },
    { key: "turnin", header: "Turn-in", cell: (q) => npcLink(q.turnInNpcId), blank: (q) => q.turnInNpcId === null },
  ];
  const questColumns = filledColumns(allQuestColumns, quests);
  const shownNpc = (id: number) => npcNameHere.get(id) ?? `NPC ${id}`;
  // On a phone the quest name keeps the row; the other columns' facts go on one line under it.
  const questMeta = (q: ZoneQuest) => [
    q.level !== null ? `Level ${q.level}` : null,
    q.side ? SIDE_LABEL[q.side] : null,
    q.giverNpcId !== null ? `Giver ${shownNpc(q.giverNpcId)}` : null,
    q.turnInNpcId !== null ? `Turn-in ${shownNpc(q.turnInNpcId)}` : null,
  ].filter(Boolean).join(" · ");
  const missingNpcs = ["giver", "turnin"].filter((k) => !questColumns.some((c) => c.key === k));
  const questNote = quests.length > 0 && missingNpcs.length > 0
    ? `No quest here has an agreed ${missingNpcs.length === 2 ? "giver or turn-in" : missingNpcs[0] === "giver" ? "giver" : "turn-in"} NPC yet.`
    : null;
  const sourceLink = (s: ZoneItemSource) => <EntityLink kind={s.from.kind} id={s.from.id} name={s.from.name} />;
  // One source: its numbers are the row's. Several: the row counts the distinct sources and each source's frequency and likely range,
  // and each source's own windows, frequency and installs open under it (the numbers of two sources are never added).
  const manySources = (i: ZoneItem) => i.sources.length > 1;
  const rateRange = (i: ZoneItem) => i.sources.map((s) => rateWithRange(s.withItem, s.windows, s.installs)).join("; ");
  const sourceNumbers = (s: ZoneItemSource) => `${rateWithRange(s.withItem, s.windows, s.installs)} · ${s.withItem} of ${s.windows} ${s.windows === 1 ? "loot" : "loots"} · ${s.installs} installs`;
  const sourceDetail = (i: ZoneItem) => (
    <details data-item-sources className="group">
      <summary className="flex min-h-6 cursor-pointer list-none items-center gap-2 text-fg [&::-webkit-details-marker]:hidden">
        {i.sources.length} sources
        <span aria-hidden="true" className="shrink-0 font-mono text-muted transition-transform group-open:rotate-45">+</span>
      </summary>
      <ul className="mt-1 space-y-1 pb-1 text-meta text-fg-2">
        {i.sources.map((s) => (
          <li key={`${s.from.kind}-${s.from.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            {sourceLink(s)}
            <span className="font-mono tabular-nums">{sourceNumbers(s)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
  // On a phone the item keeps the row: its one source and that source's numbers go under it, or the sources to open.
  const itemMeta = (i: ZoneItem) => (manySources(i) ? sourceDetail(i) : <>{sourceLink(i.sources[0])} <span className="tabular-nums">· {sourceNumbers(i.sources[0])}</span></>);
  const itemColumns: Column<ZoneItem>[] = [
    { key: "item", header: "Item", cell: (i) => {
      const x = itemLookOf!(i.itemId);
      // The tooltip draws its own icon in front; an item the files give only an icon for draws it in the link.
      return <ItemTip tip={x.tip}><EntityLink kind="item" id={i.itemId} name={x.name?.name} quality={x.quality} icon={x.tip ? null : x.icon} unconfirmed={x.name?.source === "files"} noCard={!lookHasCard(x)} /></ItemTip>;
    } },
    { key: "from", header: "From", cell: (i) => (manySources(i) ? sourceDetail(i) : sourceLink(i.sources[0])) },
    { key: "with", header: "Times seen", numeric: true, cell: (i) => (manySources(i) ? "–" : i.sources[0].withItem) },
    { key: "windows", header: "Times looted", numeric: true, cell: (i) => (manySources(i) ? "–" : i.sources[0].windows) },
    { key: "rate", header: FREQUENCY, numeric: true, cell: (i) => rateRange(i) },
    { key: "installs", header: "Installs", numeric: true, cell: (i) => (manySources(i) ? "–" : <AgreementMeter count={i.sources[0].installs} />) },
  ];
  const entranceColumns: Column<ZoneEntrance>[] = [
    // Each instance entered here links to its own page.
    { key: "name", header: "Name", cell: (e) => entranceLinks(e).map(({ name, id }, i) => (
      <span key={name}>{i > 0 && ", "}{id ? <Link href={instanceHref(id, name)} className={link}>{name}</Link> : name}</span>
    )) },
    { key: "kind", header: "Type", cell: (e) => <Badge tone="neutral">{e.raid ? "Raid" : "Dungeon"}</Badge> },
    { key: "at", header: "Entrance", numeric: true, cell: (e) => position(e.x, e.y) },
    { key: "bosses", header: "Bosses", cell: (e) => (e.bosses.length ? e.bosses.map(bossLine).join("; ") : "–") },
    { key: "src", header: "Source", cell: (e) => (
      <span className="inline-flex flex-wrap items-center gap-1">
        {e.files && <Badge tone="files" />}
        {e.confirmed !== null && <Badge tone="confirmed">{confirmedLine(e.confirmed, e.lastSeen)}</Badge>}
      </span>
    ) },
  ];
  const treasureColumns: Column<ZoneTreasure>[] = [
    { key: "name", header: "Name", cell: (t) => <Link href={`/database/objects/${t.objectId}`} className={link}>{t.name ?? `Object ${t.objectId}`}</Link> },
    { key: "at", header: "Position", numeric: true, cell: (t) => position(t.x, t.y) },
    { key: "installs", header: "Installs", cell: (t) => <AgreementMeter count={t.reporters} /> },
    { key: "seen", header: "Last seen", cell: (t) => dayLabel(t.lastSeen) },
  ];

  // Most useful first: what to do here, who is here, who sells; a tab with no rows is left out (Tabs).
  const all: TabItem[] = [
    { id: "quests", label: "Quests", count: quests.length, panel: <>
      <DataTable dense caption={missingNpcs.length === 2 ? `Quests players reported in ${zone.name}` : `Quests given or turned in at confirmed NPCs in ${zone.name}`} columns={questColumns} rows={quests} rowKey={(q) => String(q.questId)} meta={questMeta} empty={empty(EMPTY.zoneQuests)} />
      {questNote && <p data-quest-npcs-note className="px-4 py-2 text-meta text-fg-2 sm:px-6">{questNote}</p>}
    </> },
    { id: "npcs", label: "NPCs", count: npcs.length, panel: <DataTable dense caption={`NPCs players placed in ${zone.name}`} columns={npcColumns("npcs")} rows={npcs} rowKey={(n) => String(n.npcId)} empty={empty(EMPTY.zoneNpcs)} /> },
    { id: "vendors", label: "Vendors", count: vendors.length, panel: <DataTable dense caption={`Vendors players placed in ${zone.name}`} columns={npcColumns("vendors")} rows={vendors} rowKey={(n) => String(n.npcId)} empty={empty(EMPTY.zoneVendors)} /> },
    // The loot tables could not be read (the world facts could): the tab says so, with no count and no empty-list copy.
    loot.unreachable
      ? { id: "items", label: "Items", panel: <p data-items-unreadable className="px-4 py-3 text-meta text-fg-2 sm:px-6">Items could not be read right now. They are unrecorded here, not none. Try again in a minute.</p> }
      : { id: "items", label: "Items", count: items.length, panel: <>
        {items.length > 0 && <div className="px-4 pb-2 sm:px-6"><ResultStrip total={items.length} noun={items.length === 1 ? "item" : "items"} page={query.page} perPage={PER_PAGE} href={itemsHref} label="Item pages" /></div>}
        <DataTable dense caption={`Items players looted from confirmed NPCs and objects in ${zone.name}`} columns={itemColumns} rows={shownItems} rowKey={(i) => String(i.itemId)} fromFiles={(i) => itemLookOf!(i.itemId).name?.source === "files"} meta={itemMeta} empty={empty(EMPTY.zoneItems)} />
        {itemPages > 1 && <div className="px-4 pt-2 sm:px-6"><ResultStrip total={items.length} noun={items.length === 1 ? "item" : "items"} page={query.page} perPage={PER_PAGE} href={itemsHref} label="Item pages" below /></div>}
        {items.length > 0 && <p className="px-4 py-2 text-meta text-fg-2 sm:px-6">{METHOD_LINE} The range in brackets is the statistical margin for the loots recorded so far, which may not all be independent.{loot.dataAsOf ? ` Data as of ${loot.dataAsOf.slice(0, 10)}.` : ""}</p>}
      </> },
    { id: "objects", label: "Objects", count: treasures.length, panel: <DataTable dense caption={`Treasures players saw on the minimap in ${zone.name}`} columns={treasureColumns} rows={treasures} rowKey={(t) => `${t.objectId}-${t.x}-${t.y}`} empty={empty(EMPTY.zoneTreasures)} /> },
    { id: "dungeons", label: "Dungeons and raids", count: entrances.length, panel: <DataTable dense caption={`Dungeon and raid entrances in ${zone.name}`} columns={entranceColumns} rows={entrances} fromFiles={(e) => Boolean(e.files)} rowKey={(e) => `${e.names.join("|")}-${e.x}-${e.y}`} empty={empty(noEntrance)} /> },
  ];
  // The named places the game files list in the zone: points of interest at their spot, then the subzones.
  const places = zonePlaces(zone.mapId);
  const flights = zoneFlightPins(zone.mapId);
  // The map slot: everything the tabs place, on the zone's art. Agreed pins filled; entrances only the game files
  // place, the flight masters and the places they name, hollow.
  const marks: MapMark[] = [
    ...(here?.npcs ?? []).map((n): MapMark => ({ kind: n.vendor ? "vendor" : "npc", mapId: zone.mapId, x: n.x, y: n.y, label: nameOf(n), agreed: true })),
    ...treasures.map((t): MapMark => ({ kind: "object", mapId: zone.mapId, x: t.x, y: t.y, label: t.name ?? `Object ${t.objectId}`, agreed: true })),
    ...entrances.map((e): MapMark => ({ kind: "entrance", mapId: zone.mapId, x: e.x, y: e.y, label: e.names.join(", "), agreed: e.confirmed !== null })),
    ...flights.flatMap((f): MapMark[] => (f.at ? [{ kind: "flight", mapId: zone.mapId, x: f.at.x, y: f.at.y, label: f.name, agreed: false }] : [])),
    ...(places?.pois ?? []).flatMap((p): MapMark[] => (p.x !== null && p.y !== null ? [{ kind: "place", mapId: zone.mapId, x: p.x, y: p.y, label: p.name, agreed: false }] : [])),
  ];
  const mapZones = entityMapZones(marks, assets?.maps);
  // Flights from here: each direct flight the game files sell from the zone's flight masters, with its time and cost.
  const flightsFrom = zoneFlightsFrom(zone.mapId);
  if (flightsFrom.length) {
    const sideOf = (n: { faction?: "alliance" | "horde" | "both" }) =>
      (n.faction === "alliance" || n.faction === "horde") ? <span> (<span className={SIDE_TONE[n.faction]}>{SIDE_LABEL[n.faction]}</span>)</span> : null;
    const manyMasters = new Set(flightsFrom.map((f) => f.from.id)).size > 1;
    const flightColumns: Column<ZoneFlight>[] = [
      ...(manyMasters ? [{ key: "from", header: "From", cell: (f: ZoneFlight) => <>{f.from.name}{sideOf(f.from)}</> }] : []),
      { key: "to", header: "To", cell: (f) => <><Link prefetch={false} href={pinHref(f.to.continentId, `f${f.to.id}`)} className={link}>{f.to.name}</Link>{sideOf(f.to)}</> },
      { key: "time", header: "Time", numeric: true, cell: (f) => aboutTime(f.seconds) },
      { key: "cost", header: "Cost", numeric: true, cell: (f) => <Coins copper={f.cost} /> },
    ];
    all.push({ id: "flights", label: "Flights", count: flightsFrom.length, panel: <>
      <p data-flights-note className="px-4 py-2 text-meta text-muted sm:px-6">
        Flights from here: the direct flights the game files sell from {zone.name}&apos;s flight masters, timed at {FLIGHT_SPEED} yards a second as the addon&apos;s flight clock counts them.
        For a flight with stops, pick two flight masters on the <Link href={zoneMapHref(zone.mapId)} className={link}>world map</Link>. {CLIENT_LABEL}.
      </p>
      <DataTable dense caption={`Flights from ${zone.name}`} columns={flightColumns} rows={flightsFrom} rowKey={(f) => `${f.from.id}-${f.to.id}`} />
    </> });
  }
  if (places && (places.pois.length || places.subzones.length)) {
    const poiColumns: Column<ZonePoi>[] = [
      { key: "name", header: "Name", cell: (p) => p.name },
      { key: "at", header: "Position", numeric: true, cell: (p) => (p.x !== null && p.y !== null ? position(p.x, p.y) : "–") },
      { key: "show", header: <span className="sr-only">Map link</span>, cell: (p) => {
        const href = p.x !== null && p.y !== null ? pinLink(zone.mapId, p.x, p.y) : null;
        return href ? <Link href={href} className={link}>Show on the map<span className="sr-only">: {p.name}</span></Link> : null;
      } },
    ];
    all.push({ id: "places", label: "Places", count: places.pois.length + places.subzones.length, panel: <>
      <p data-places-note className="px-4 py-2 text-meta text-muted sm:px-6">The places the game files name in {zone.name}, build {places.build}. {CLIENT_LABEL}.</p>
      {places.pois.length > 0 && <DataTable dense caption={`Points of interest the world map labels in ${zone.name}`} columns={poiColumns} rows={places.pois} rowKey={(p) => String(p.id)} />}
      {places.subzones.length > 0 && (
        <section aria-label={`Subzones of ${zone.name}`} className="px-4 py-3 sm:px-6">
          <h3 className="text-meta font-semibold text-fg">Subzones ({places.subzones.length})</h3>
          <p data-subzones className="mt-1 text-cell text-fg-2">{places.subzones.map((s) => s.name).join(" · ")}</p>
        </section>
      )}
    </> });
  }
  // Storage down: an empty list would read as "nobody has seen anything", so only the game-file lists stay.
  const tabs = facts.unreachable ? all.filter((t) => t.id === "dungeons" || t.id === "flights" || t.id === "places") : all;

  // The zone at a glance. The game files give its entrances and flight masters; the counts are what 3 installs agreed on,
  // a row only for a kind with one (no row is not "none"), and none at all while storage is down.
  // Every NPC whose sightings place it in the zone, pinned or not: a mob seen only while fighting still has an agreed level.
  const levels = facts.unreachable ? null : zoneLevelRanges(facts).get(zone.mapId) ?? null;
  const counted = facts.unreachable ? [] : ([["NPCs", npcs.length], ["Vendors", vendors.length], ["Quests", quests.length], ["Objects", treasures.length]] as const).filter(([, n]) => n > 0);
  const quickFacts: Fact[] = [
    ...(entrances.length ? [{ label: "Dungeons and raids", value: (
      <span data-zone-instances>
        {entrances.flatMap((e) => entranceLinks(e)).map(({ name, id }, i) => (
          <span key={`${name}-${i}`}>{i > 0 && ", "}{id ? <Link href={instanceHref(id, name)} className={link}>{name}</Link> : name}</span>
        ))}
      </span>
    ) }] : []),
    ...(flights.length ? [{ label: "Flight masters", value: (
      // One master a line, each opening its spot on the world map: two Booty Bays side by side wrapped into one run.
      <span data-zone-flights className="flex flex-col gap-1">
        {flights.map((n) => {
          const href = n.at ? pinLink(zone.mapId, n.at.x, n.at.y) : null;
          return <span key={n.id}>
            {href ? <Link prefetch={false} href={href} className={link}>{n.name}</Link> : <span>{n.name}</span>}
            {(n.faction === "alliance" || n.faction === "horde") && <span> (<span className={SIDE_TONE[n.faction]}>{SIDE_LABEL[n.faction]}</span>)</span>}
          </span>;
        })}
      </span>
    ) }] : []),
    ...counted.map(([label, n]) => ({ label, value: n, numeric: true })),
    ...(farmLinks.length ? [{ label: "Farming and gathering", value: (
      <span data-farm-links>{farmLinks.map((l, i) => <span key={l.href}>{i > 0 && " · "}<Link href={l.href} className={link}>{l.label}</Link></span>)}</span>
    ) }] : []),
  ];

  return (
    <EntityPage
      name={zone.name}
      degraded={facts.unreachable || seen.unreachable || loot.unreachable || gathering?.unreachable === true || lore === UNAVAILABLE}
      jsonLd={{ name: zone.name, path: canonical, identifier: `zone:${zone.mapId}` }}
      // The entity title row: name, continent, and the map link as a quiet control (the header keeps the one filled button).
      header={{
        title: zone.name,
        icon: <EntityIcon src={art?.smallUrl ?? art?.url} cover />,
        meta: [
          <span key="continent" className="inline-flex items-center gap-x-2">{zone.continentName}<Badge tone="files">Zone outline · from game files</Badge></span>,
          zone.faction ? <span key="territory" className={TERRITORY[zone.faction].tone}>{TERRITORY[zone.faction].label}</span> : null,
          // The game files give a zone no level range; this is the creatures' levels players agree on, and says so.
          // Storage down: no range and no "unknown yet", which would read as nobody having seen one.
          facts.unreachable ? null : (
            <span key="levels" data-zone-levels title={ZONE_LEVELS_NOTE}>
              {zoneLevelsText(levels)}
              {levels && <span className="text-muted">{` (from ${levels.count} ${levels.count === 1 ? "creature" : "creatures"} seen)`}</span>}
            </span>
          ),
          <Link key="coverage" href={zoneCoverageHref(zone)} className={link}>Coverage</Link>,
          wiki ? <Link key="wiki" href={wikiHref(wiki.slug)} className={link}>Wiki</Link> : null,
        ],
        trail: [
          ...trailFor("/database/zones")!,
          { name: zone.name, path: canonical },
        ],
        aside: <Link href={zoneMapHref(zone.mapId)} className="ctl inline-flex items-center border border-edge px-3 text-control text-fg-2 hover:text-fg">Open on the map</Link>,
      }}
      facts={quickFacts.length > 0 && quickFacts}
      notices={facts.unreachable && <p className="mb-3 text-meta text-warning">{STORAGE_UNREACHABLE} The lists below cannot be shown until it is back.</p>}
      // Without map art for the map slot, the zone's box: its outline with the pins on it, first in the side column
      // (under the title on a phone).
      media={mapZones.length === 0 &&
        <div className="entity-box mb-6">
          <ZonePreview
            name={zone.name}
            width={shape.bounds.left - shape.bounds.right}
            height={shape.bounds.top - shape.bounds.bottom}
            art={art?.url ?? null}
            npcs={here?.npcs ?? []}
            entrances={entrances}
          />
        </div>
      }
      summary={summary}
      map={mapZones.length > 0 && <EntityMap name={zone.name} zones={mapZones} />}
      main={
        <section aria-labelledby="known">
          <SectionHeading id="known" size="data" note="Positions, quests, bosses and treasures are public once 3 installs agree. Entrances are read from the game files and confirmed once 3 installs zoned in.">
            What we know here
          </SectionHeading>
          {/* Confirmed items and gathering spots are things players confirmed too (a herb spot is no treasure, NPC or quest). */}
          {!facts.unreachable && !hasConfirmed(here) && items.length === 0 && gathered.length === 0 && (
            <div className="mb-4">
              <EmptyTab
                message={`Players have not confirmed anything in ${zone.name} yet.${entrances.length ? " The dungeon and raid entrances here are read from the game files." : ""} A fact appears when 3 installs agree on it, and until then the lists below stay empty on purpose.`}
              />
            </div>
          )}
          <Tabs label={`Known in ${zone.name}`} tabs={tabs} empty={empty(noEntrance)} />
        </section>
      }
      related={<>
        {lore && lore !== UNAVAILABLE && (
          <section aria-labelledby="lore">
            <SectionHeading id="lore" size="data">Lore</SectionHeading>
            <Card as="div">
              <p className="max-w-prose text-cell text-fg">{lore.text}</p>
              <p className="mt-3 text-meta text-muted">
                From the archive of the Warcraft Wiki, 2023; it may describe later expansions, not WoW: Forever · {lore.licence} ·{" "}
                <Link href={lore.href} className={link}>Read {lore.name} in the lore archive</Link>
              </p>
            </Card>
          </section>
        )}

        {mobCells.length > 0 && (
          <section aria-labelledby="mobs-where" data-zone-mob-cells>
            <SectionHeading id="mobs-where" size="data" note="Counted in squares 2% of the map wide, each shown once 3 sightings from 2 installs fall in it. The three fullest squares of each level band.">
              Where the mobs are
            </SectionHeading>
            <Card as="div">
              <ul className="space-y-2 text-cell text-fg">
                {mobCells.map(({ band, cells }) => (
                  <li key={band} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-medium">{bandLabel(band)}</span>
                    <span className="text-fg-2">
                      {cells.map((c, k) => {
                        const x = cellCentre(c.i), y = cellCentre(c.j);
                        const names = c.top.map((t) => t.name ?? `NPC ${t.id}`).join(", ");
                        const href = pinLink(zone.mapId, x, y);
                        return (
                          <span key={`${c.i}-${c.j}`}>
                            {k > 0 && "; "}
                            {href ? <Link href={href} className={link}>{position(x, y)}</Link> : position(x, y)}
                            {` (${c.count} sightings${names ? `: ${names}` : ""})`}
                          </span>
                        );
                      })}
                    </span>
                    <Link href={`${zoneMapHref(zone.mapId)}&layer=mobs${band === "all" ? "" : `&band=${band}`}`} className={link}>Show on the map<span className="sr-only">: {bandLabel(band)}</span></Link>
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        )}

        {(terrain.length > 0 || gear.length > 0) && (
          <section aria-label="Terrain" data-zone-terrain>
            {/* Closed until asked for: what players confirmed here comes first, the game files' gear list after. A list of
                3 rows or fewer is open, as it takes less room than the question. */}
            <Disclosure as="h2" id="terrain" wide open={gear.length <= 3} summary={gear.length ? `Terrain: ${gear.length} ${gear.length === 1 ? "item whose effect works" : "items whose effect works"} here` : "Terrain"}>
              <p className="text-meta text-fg-2">Read from the game files, build {TERRAIN_BUILD}: the kinds of ground some item effects need, and the gear whose effect works here. Found in game files, unconfirmed.</p>
              {terrain.length > 0 && (
                <p className="flex flex-wrap items-center gap-2 text-meta text-fg-2">
                  {terrain.map(({ type, parts }) => (
                    <Link prefetch={false} key={type.slug} href={`${TERRAIN_PATH}#${type.slug}`} className="inline-flex h-6 items-center rounded-full border border-line px-2.5 font-mono text-xs text-fg-2 hover:text-fg">
                      {type.name}{parts ? ` · ${parts.join(", ")}` : ""}
                    </Link>
                  ))}
                </p>
              )}
              {gear.length > 0 && (
                <TerrainGearTable
                  gear={gear}
                  zone={zone.mapId}
                  caption={`Gear whose effect works in ${zone.name}`}
                  names={{
                    item: (id) => gearLook!(id),
                    spell: (id) => spellNames?.names.get(id),
                    set: (id) => setNames?.names.get(id),
                    instances: new Map([...instanceRows()].map(([id, r]) => [id, r.name])),
                  }}
                />
              )}
            </Disclosure>
          </section>
        )}
        {!facts.unreachable && hasContent(here) && <AdSlot slot="inContent" />}
      </>}
      changes={changes.length ? <EntityChanges changes={changes} name={zone.name} /> : undefined}
      screenshots={<EntityScreenshots type="zone" id={zone.mapId} name={zone.name} />}
      comments={<EntityComments type="zone" id={zone.mapId} />}
      // No per-zone JSON is served, so no Raw JSON link: the copy text is the record.
      openData={{ report: { type: "Zone", id: zone.mapId, path: canonical }, text: [`${zone.name} (zone ${zone.mapId})`, ...summary, `Source: https://everloot.app${canonical}`].join("\n") }}
    />
  );
}
