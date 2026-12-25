import { loadWikiEntityNames, shownNpcName } from "@/lib/wiki-entity-names";
import { NAME_FROM } from "@/lib/items";
import type { Metadata } from "next";
import AdSlot from "@/components/AdSlot";
import { pageMetadata } from "@/lib/seo";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { hasCard } from "@/lib/tooltip";
import { agreedNpc, NPC_CREATURE_TYPES, npcNameReporters, npcPage, vendorPage, type NpcPin, type NpcRank, type NpcRole } from "@kb/world-pages";
import { pendingLine } from "@kb/pending-loot";
import { auctionCut } from "@kb/auction-fees";
import { npcLootTable } from "@kb/loot-tables";
import { computeRollups, loadLootTables, loadWorldFacts } from "@/lib/rollup-compute";
import { pinLink, WORLD_MAP } from "@/lib/world-map";
import { publicZones, zoneByMapId, zoneHref } from "@/lib/zones";
import { killZones } from "@/lib/farming";
import { farmLootByNpc } from "@/lib/farm-loot";
import { farmVendorPrices, loadFarmMarket } from "@/lib/farm-market";
import { farmValue } from "@/lib/farm-value";
import { trailFor } from "@/lib/breadcrumbs";
import { Badge, DataTable, SectionHeading, Tabs, type SortDirection } from "@/components/ui";
import ItemTip from "@/components/game/ItemTip";
import { EMPTY, EmptyTab, EntityPage, known, LINK, ModelPicture, PinTable, Unreachable } from "../../entity";
import { loadRenders } from "@/lib/game-renders";
import EntityMap from "../../EntityMap";
import { entityMapZones } from "../../entity-map";
import { NPC_LOOT_SORTS, NpcLootPanel, lootPage } from "../../loot-tables";
import { listHref, nextSort, plural, sortParam, sortRows } from "../../list-parts";
import { VendorGoods } from "../../vendors/goods";
import { npcRelations, npcTypeParam } from "../relations";
import { npcReferences } from "../references";
import { NpcReferenceSections } from "../ReferenceSections";
import { unknownNpc } from "../../unknown";
import { entitySummary, observedLine } from "@/lib/evidence";
import { loadItemFacts } from "@/lib/rollup-compute";
import { itemNames } from "@/lib/names";
import { loreFor } from "@/lib/lore-links";
import { loadItemTips, loadSiteAssets } from "@/lib/game-assets";
import { loadItemLooks, lookHasCard } from "@/lib/item-look";
import EntityLink from "@/components/EntityLink";
import LoreSection from "@/components/LoreSection";
import { npcIndexable } from "@/lib/indexable";
import { entityTitle, npcDescription } from "@/lib/entity-meta";
import { dayLabel } from "@/lib/report-labels";
import EntityComments, { commentsOn } from "@/components/comments/EntityComments";
import EntityScreenshots, { screenshotsOn } from "@/components/screenshots/EntityScreenshots";
import NpcScreenshotPortrait from "@/components/screenshots/NpcScreenshotPortrait";
import { wrongDataUrl } from "@/lib/report-wrong-data";
import { bossesOfNpc, bossHref } from "@/lib/bosses";
import { instanceHref, instanceRows, instanceTitle, loadSightings } from "@/lib/instances";
import { NpcLootValue } from "../../../tools/farming-routes/loot-value";
import { loadStoredCreatureHeat } from "@/lib/creature-heat-store";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const params = await props.params;
  if (!/^[1-9]\d*$/.test(params.id)) return { robots: { index: false, follow: true } };
  const npcId = Number(params.id);
  const [facts, rollup] = await Promise.all([loadWorldFacts(), computeRollups()]);
  const wiki = await loadWikiEntityNames("npc");
  if (unknownNpc(npcId, facts, rollup)) notFound();
  const page = npcPage(npcId, facts);
  const name = shownNpcName(npcId, facts, wiki).name ?? `NPC ${npcId}`;
  return {
    ...pageMetadata({ title: entityTitle(name, "NPC"), description: npcDescription({ name, id: npcId, positions: facts.unreachable ? 0 : page.pins.length }), path: `/database/npcs/${npcId}`, image: `/database/npcs/${npcId}/opengraph-image` }),
    robots: { index: npcIndexable({ ...page, name: shownNpcName(npcId, facts, wiki).name ?? null }, facts.unreachable), follow: true },
  };
}

/** `UnitClassification` in words, as the game shows it. */
const RANK_LABELS: Record<NpcRank, string> = { normal: "Normal", elite: "Elite", rare: "Rare", rare_elite: "Rare elite", boss: "Boss" };
const REACTION_LABELS = { friendly: "Friendly", neutral: "Neutral", hostile: "Hostile" } as const;
const ROLE_LABELS: Record<NpcRole, string> = {
  vendor: "Vendor", trainer: "Trainer", questgiver: "Quest giver", flightmaster: "Flight master",
  banker: "Banker", auctioneer: "Auctioneer", stablemaster: "Stable master", innkeeper: "Innkeeper", repair: "Repairs",
};

type DropSort = { key: (typeof NPC_LOOT_SORTS)[number]; desc: boolean };
/** The loot table's own order: the most frequent item first. */
const DROP_DEFAULT: DropSort = { key: "rate", desc: true };
/** `?sort=item`, `?sort=-rate`: the drops table's order; anything else is the default. */
function dropSort(raw: unknown): DropSort {
  if (typeof raw !== "string") return DROP_DEFAULT;
  const key = raw.replace(/^-/, "");
  return (NPC_LOOT_SORTS as readonly string[]).includes(key) ? { key: key as DropSort["key"], desc: raw.startsWith("-") } : DROP_DEFAULT;
}

/**
 * A compact location cue beside the name. The full image and the coordinates live in the Map tab.
 */
function MapThumb({ pin, art }: { pin: NpcPin; art: string }) {
  const shape = WORLD_MAP.zones.find((z) => z.uiMapId === pin.mapId);
  if (!shape) return null;
  const ratio = `${Math.abs(shape.bounds.left - shape.bounds.right)} / ${Math.abs(shape.bounds.top - shape.bounds.bottom)}`;
  return (
    <span data-map-thumb aria-hidden="true" className="relative block h-10 shrink-0 overflow-hidden rounded-control border border-line bg-panel" style={{ aspectRatio: ratio }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={art} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full" />
      <span className="absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-1 ring-black/60" style={{ left: `${pin.x}%`, top: `${pin.y}%` }} />
    </span>
  );
}

export default async function NpcPage(props: { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await props.params;
  const search = await props.searchParams;
  const drops = dropSort(search?.sort);
  const dropPage = lootPage(search?.drops);
  if (!/^[1-9]\d*$/.test(params.id)) notFound();
  const npcId = Number(params.id);
  const facts = await loadWorldFacts();
  const rollup = await computeRollups();
  const wiki = await loadWikiEntityNames("npc");
  if (unknownNpc(npcId, facts, rollup)) notFound();
  const unreachable = facts.unreachable || rollup.stats.unreachable;
  const page = npcPage(npcId, facts);
  const references = npcReferences(npcId);
  const goods = vendorPage(npcId, facts).offers;
  const now = Date.now();
  const { quests, goodsEvidence, goodsReported, questsReported } = npcRelations(npcId, facts, now);
  const starts = quests.filter((q) => q.role === "starts"), ends = quests.filter((q) => q.role === "ends");
  // The same traits as the NPC list, each shown when 3 installs agree.
  const traits = unreachable ? null : agreedNpc(npcId, facts);
  const level = traits?.level ?? (traits?.levelRange ? `${traits.levelRange.min}–${traits.levelRange.max}` : null);
  const pending = !unreachable && page.pendingLoot ? <p className="py-2 text-meta text-fg-2">{pendingLine(page.pendingLoot)}</p> : null;
  const shown = shownNpcName(npcId, { ...facts, unreachable }, wiki);
  const title = shown.name ?? `NPC ${page.npcId}`;
  const zero = rollup.measuredZeros.find((row) => row.reporters > 0 && row.sourceNpcId === npcId);
  const dropped = rollup.rates.filter((row) => row.reporters > 0 && row.sourceNpcId === npcId);
  const pins = unreachable ? [] : page.pins;
  const firstPin = pins.find((p) => zoneByMapId(p.mapId)) ?? pins[0];
  const zone = firstPin ? zoneByMapId(firstPin.mapId) : undefined;
  const firstPinHref = firstPin ? pinLink(firstPin.mapId, firstPin.x, firstPin.y) : null;
  const pinDate = traits?.pinDates.find(([mapId]) => mapId === firstPin?.mapId)?.[1];
  // With no agreed position, the zones where 3 installs looted its kills (the farming routes' rule).
  const killedIn = zone || unreachable ? [] : killZones((facts.kills ?? []).filter((k) => k.npcId === npcId), publicZones()).get(npcId) ?? [];
  const zoneLinks = (zones: { mapId: number; name: string }[]) => zones.map((z, i) => (
    <span key={z.mapId}>{i > 0 && ", "}<Link href={zoneHref(z.mapId, z.name)} className={LINK}>{z.name}</Link></span>
  ));
  // Item names (and icons, when the game files have them) for the goods list; an item nobody named stays "Item N".
  const itemFacts = unreachable || goods.length === 0 ? null : await loadItemFacts();
  const names = itemFacts && !itemFacts.unreachable ? itemNames(itemFacts) : new Map<number, string>();
  // Where players met it (#1838), from the stored heat file only: no file, no layer.
  const heat = unreachable ? [] : (await loadStoredCreatureHeat())?.byNpc.get(npcId) ?? [];
  const assets = dropped.length > 0 || goods.length > 0 || pins.length > 0 || heat.length > 0 || references?.outfit?.length ? await loadSiteAssets() : null;
  const tips = await loadItemTips(goods.length ? assets : null, goods.map((o) => o.itemId));
  // The Map tab keeps the illustrated map and its accessible coordinates together.
  const mapZones = entityMapZones(pins.map((p) => ({ kind: "npc", mapId: p.mapId, x: p.x, y: p.y, label: title, agreed: true })), assets?.maps, heat);
  const art = zone ? assets?.maps.find((m) => m.kind === "zone" && m.uiMapId === zone.mapId && !m.heldBack) : undefined;
  const lore = !unreachable && page.name ? await loreFor("npc", npcId, page.name) : null;
  // The loot table with each number's windows, installs and dates; its public rows are the rates above.
  const loot = await loadLootTables();
  const table = npcLootTable(loot.tables, npcId);
  // The drop rows name, colour and draw each item as its own page and hover card do (lib/item-look.ts).
  const lookIds = [...table.rows.map((r) => r.itemId), ...(references?.outfit?.map((r) => r.itemId) ?? [])];
  const look = lookIds.length ? await loadItemLooks(assets, lookIds) : null;
  const item = (id: number) => {
    const x = look?.(id);
    // The item tooltip already draws its icon. Icon-only items draw it in the link.
    return <ItemTip tip={x?.tip}><EntityLink kind="item" id={id} name={x?.name?.name} quality={x?.quality} icon={x?.tip ? null : x?.icon} unconfirmed={x?.name?.source === "files"} noCard={!x || !lookHasCard(x)} /></ItemTip>;
  };
  const itemName = (itemId: number) => look?.(itemId).name?.name ?? null;
  const farmLoot = unreachable ? undefined : farmLootByNpc(dropped, rollup.sources ?? []).get(npcId);
  const valuation = farmLoot ? await (async () => {
    const ids = farmLoot.items.map((drop) => drop.itemId);
    const [market, itemTips] = await Promise.all([loadFarmMarket(search ?? {}, ids), loadItemTips(assets, ids)]);
    return { ...market, value: farmValue(farmLoot, market.quotes, farmVendorPrices(itemTips), auctionCut(market.selected?.house ?? null)) };
  })() : null;
  const marketFilter: [string, string | undefined][] = typeof search?.market === "string" ? [["market", search.market]] : [
    ["realm", typeof search?.realm === "string" ? search.realm : undefined], ["house", typeof search?.house === "string" ? search.house : undefined],
  ];
  const lootTable = { ...table, rows: sortRows([...table.rows], (r) => drops.key === "item" ? itemName(r.itemId)?.toLowerCase() ?? null : drops.key === "with" ? r.withItem : r.rate, drops.desc, (r) => r.itemId) };
  const dropHref = (key: string, dir: SortDirection) => {
    const sort = sortParam(nextSort(key, dir, DROP_DEFAULT));
    return `${listHref(`/database/npcs/${npcId}`, [["sort", sort], ...marketFilter])}#drops`;
  };
  // A page of a long table keeps its sort; a new sort starts at the first page.
  const dropPageHref = (page: number | "all") => {
    const sort = sortParam(nextSort(drops.key, drops.desc ? "desc" : "asc", DROP_DEFAULT));
    return `${listHref(`/database/npcs/${npcId}`, [["sort", sort], ["drops", page === 1 ? undefined : String(page)], ...marketFilter])}#drops`;
  };
  const type = NPC_CREATURE_TYPES.find((type) => type === traits?.creatureType);
  const trail = [
    ...trailFor("/database/npcs")!,
    ...(type ? [{ name: type, path: `/database/npcs?type=${npcTypeParam(type)}` }] : []),
    { name: title, path: `/database/npcs/${npcId}` },
  ];
  const named = title !== `NPC ${npcId}`;
  // The model picture only where the page names the NPC; renders.json lists only NPCs the site lists.
  const picture = named && !unreachable ? (await loadRenders())?.npcs.get(npcId) : undefined;
  // The bosses 3 installs tie this creature to, each linked to its page and its instance's.
  const seen = unreachable ? null : await loadSightings();
  const bosses = seen && !seen.unreachable ? bossesOfNpc(npcId, instanceRows(seen)) : [];
  const roles = unreachable ? [] : [...new Set([
    ...(bosses.length ? ["Boss encounter"] : []),
    ...(goods.length ? ["Vendor"] : []),
    ...(starts.length ? ["Quest giver"] : []),
    ...(ends.length ? ["Quest turn-in"] : []),
    ...(traits?.roles ?? []).map((role) => ROLE_LABELS[role]),
  ])];
  const reportHref = wrongDataUrl({ type: "NPC", id: npcId, path: `/database/npcs/${npcId}` });
  const showScreenshots = screenshotsOn();
  const showCommunity = commentsOn() || showScreenshots;
  // Shareable hashes still override this order in Tabs. Published positions take precedence over pending loot.
  const firstTab = unreachable || search?.sort || search?.drops || (valuation && marketFilter.some(([, value]) => value)) ? "drops" : bosses.length ? "boss" : goods.length ? "sells"
    : starts.length ? "starts" : ends.length ? "ends" : dropped.length || lootTable.rows.length ? "drops" : pins.length ? "map" : "drops";
  // The page in three lines: where it is, what players reported, and where the name came from.
  const summary = unreachable ? undefined : entitySummary({
    identity: zone
      ? `Seen in ${zone.name}`
      : killedIn.length
        ? `Killed in ${killedIn.map((z) => z.name).join(", ")}`
        : firstPin
        ? `Seen at map ${firstPin.mapId}, ${firstPin.x}, ${firstPin.y}`
        : "No map position has been confirmed yet",
    observed: observedLine(
      [dropped.length ? `${dropped.length} ${dropped.length === 1 ? "item drop" : "item drops"}` : null, page.pins.length ? `${page.pins.length} ${page.pins.length === 1 ? "map position" : "map positions"}` : null, goods.length ? `${goods.length} goods` : null, quests.length ? ((n) => `${n} ${n === 1 ? "quest" : "quests"}`)(new Set(quests.map((q) => q.questId)).size) : null],
      null,
      now,
      ([[level !== null, "level"], [Boolean(traits?.creatureType), "type"], [Boolean(traits?.reaction), "reaction"], [Boolean(traits?.rank), "rank"]] as const)
        .filter(([on]) => on).map(([, word]) => word),
      page.name ? 0 : npcNameReporters(npcId, facts),
    ),
    nameFrom: shown.fromWiki ? "wiki" : page.name ? "players" : "none",
  });

  return (
    <EntityPage
      name={title}
      collapseDetails
      degraded={unreachable || seen?.unreachable === true}
      jsonLd={{ name: title, path: `/database/npcs/${npcId}`, identifier: `npc:${npcId}` }}
      header={{
        trail,
        showTrail: true,
        icon: picture ? <ModelPicture picture={picture} name={title} thumbnail />
          : named && !unreachable && showScreenshots ? <NpcScreenshotPortrait key={npcId} id={npcId} name={title} /> : undefined,
        title: shown.fromWiki ? <a href={shown.wikiPage} title={NAME_FROM.wiki}>{title}<span className="sr-only">. {NAME_FROM.wiki}</span></a> : title,
        aside: <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-control">
          {firstPin && firstPinHref && <Link href={firstPinHref} className={`inline-flex min-h-10 items-center gap-2 ${LINK}`}>
            {art?.smallUrl && <MapThumb pin={firstPin} art={art.smallUrl} />}
            <span>Show on the world map <span className="tabular-nums text-muted">· {firstPin.x}, {firstPin.y}</span></span>
          </Link>}
          {showCommunity && <a href="#npc-community" className={`inline-flex min-h-10 items-center ${LINK}`}>Community</a>}
          <a href={reportHref} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-10 items-center ${LINK}`}>Report wrong data</a>
        </div>,
        // What it is, from the traits 3 installs agree on: level, rank (a badge unless normal), type, reaction, zone.
        meta: [
          roles[0] ?? "NPC",
          level !== null ? <span key="level" className="tabular-nums">Level {level}</span> : null,
          traits?.rank && traits.rank !== "normal" ? <Badge key="rank" tone="neutral">{RANK_LABELS[traits.rank]}</Badge> : null,
          traits?.creatureType,
          traits?.reaction ? REACTION_LABELS[traits.reaction] : null,
          zone ? <Link key="zone" href={zoneHref(zone.mapId, zone.name)} className={LINK}>{zone.name}</Link> : killedIn.length ? <span key="zone">{zoneLinks(killedIn)}</span> : null,
          named ? <span key="id" className="tabular-nums">ID {npcId}</span> : null,
        ],
      }}
      facts={!unreachable && [
        { label: "Reported name", value: known(page.name, npcNameReporters(npcId, facts)) },
        { label: "Level", value: known(level), numeric: true },
        { label: "Type", value: known(traits?.creatureType) },
        { label: "Reaction", value: known(traits?.reaction && REACTION_LABELS[traits.reaction]) },
        { label: "Rank", value: known(traits?.rank && RANK_LABELS[traits.rank]) },
        ...(roles.length ? [{ label: "Roles", value: roles.join(", ") }] : []),
        ...(bosses.length ? [{ label: "Boss", value: <span>{bosses.map((b, i) => (
          <span key={b.id}>{i > 0 && "; "}<Link href={bossHref(b.id, b.row.name)} className={LINK}>{b.name}</Link> in <Link href={instanceHref(b.instance.instanceMapId, b.instance.name)} className={LINK}>{instanceTitle(b.instance)}</Link></span>
        ))}</span> }] : []),
        { label: "Zone", value: zone ? <Link href={zoneHref(zone.mapId, zone.name)} className={LINK}>{zone.name}</Link>
          : killedIn.length ? <>{zoneLinks(killedIn)}<span className="block text-muted">Player reports: where 3 installs looted its kills</span></>
          : known(null) },
        { label: "Estimated position", value: firstPin ? <>
          {firstPinHref
            ? <Link href={firstPinHref} className={LINK}>{firstPin.x}, {firstPin.y}</Link>
            : <span>{firstPin.x}, {firstPin.y}</span>}
          <span className="block text-meta text-muted">{plural(firstPin.reporters, "install")} reported this map</span>
          {pinDate && <span className="block text-meta text-muted">Latest report <time dateTime={pinDate}>{dayLabel(pinDate)}</time></span>}
          {pins.length > 1 && <span className="block text-meta text-muted">{pins.length} positions</span>}
        </> : known(null), numeric: true },
        // Drop rows show from one install; their table labels the agreement tier.
        { label: "Drops", value: known(zero ? `None in ${zero.kills} windows` : dropped.length ? plural(dropped.length, "item") : null, lootTable.state === "short" ? lootTable.span.installs : 0) },
        ...(facts.dataAsOf ? [{
          label: "Data source",
          value: <><Link href="/database#reading" className={LINK}>Player reports</Link><span className="block text-meta text-muted">Data as of <time dateTime={facts.dataAsOf}>{dayLabel(facts.dataAsOf)}</time></span></>,
        }] : []),
      ]}
      summary={summary}
      main={<Tabs
        key={npcId}
        label={`${title}: relations`}
        empty={<EmptyTab message={EMPTY.npc} />}
        tabs={([
          {
            // No rates yet but loot windows on record (short of 3 installs, none with an item, or outside the rates):
            // no count, so the tab and its line stay.
            id: "drops", label: "Drops", count: unreachable || (!dropped.length && (lootTable.state !== "none" || pending)) ? undefined : dropped.length,
            panel: unreachable ? <Unreachable />
              : <>
                <NpcLootPanel
                  table={lootTable}
                  title={title}
                  dataAsOf={loot.dataAsOf}
                  item={item}
                  itemFromFiles={(itemId) => look?.(itemId)?.name?.source === "files"}
                  sort={{ key: drops.key, direction: drops.desc ? "desc" : "asc" }}
                  sortHref={dropHref}
                  pages={{ page: dropPage, href: dropPageHref }}
                />
                {farmLoot && valuation && <NpcLootValue value={valuation.value} windows={farmLoot.windows} reporters={farmLoot.reporters}
                  markets={valuation.markets} market={valuation.selected} item={item}
                  filters={{ sort: typeof search?.sort === "string" ? search.sort : undefined, drops: typeof search?.drops === "string" ? search.drops : undefined }} />}
                {pending}
              </>,
          },
          {
            // Reports short of 3 installs fill the meter: no count, so the tab and its meter stay.
            // One row per item (goodsRows): an item seen at two prices is one row.
            id: "sells", label: "Sells", count: unreachable || (!goods.length && goodsReported) ? undefined : new Set(goods.map((o) => o.itemId)).size,
            panel: unreachable ? <Unreachable />
              : goods.length ? <>
                <VendorGoods title={title} offers={goods} tips={tips} items={names} evidence={goodsEvidence} compact />
                <p className="mt-2 text-meta"><Link href={`/database/vendors/${npcId}`} className={LINK}>Open the vendor page</Link></p>
              </>
              : <EmptyTab reported={goodsReported} message={EMPTY.goods} />,
          },
          ...([["starts", "Starts", starts, questsReported.giverNpcId, "gives"], ["ends", "Ends", ends, questsReported.turnInNpcId, "takes"]] as const).map(([id, label, rows, reported, verb]) => ({
            // Reports short of 3 installs fill the meter: no count, so the tab and its meter stay.
            id, label, count: unreachable || (!rows.length && reported) ? undefined : rows.length,
            panel: unreachable ? <Unreachable />
              : rows.length ? <DataTable
                dense
                caption={`Quests ${title} ${verb}`}
                columns={[
                  { key: "quest", header: "Quest", cell: (q) => <EntityLink kind="quest" id={q.questId} name={q.title} /> },
                  { key: "reported", header: "Reported", cell: (q) => q.reported },
                ]}
                rows={rows}
                rowKey={(q) => String(q.questId)}
              />
              : <EmptyTab reported={reported} message={EMPTY.quests} />,
          })),
          {
            // The encounters 3 installs tie this creature to; no tab for any other NPC.
            id: "boss", label: "Boss", count: bosses.length || 0,
            panel: <DataTable
              dense
              caption={`Boss encounters ${title} is part of`}
              columns={[
                { key: "boss", header: "Boss", cell: (b) => <Link href={bossHref(b.id, b.row.name)} className={LINK}>{b.name}</Link> },
                { key: "instance", header: "Instance", cell: (b) => <Link href={instanceHref(b.instance.instanceMapId, b.instance.name)} className={LINK}>{instanceTitle(b.instance)}</Link> },
              ]}
              rows={bosses}
              rowKey={(b) => String(b.id)}
            />,
          },
          {
            // A heat layer with no agreed position keeps the tab, with no count of positions.
            id: "map", label: "Map", count: unreachable || (!pins.length && mapZones.length) ? undefined : page.pins.length,
            panel: unreachable ? <Unreachable />
              : pins.length || mapZones.length ? <>
                {mapZones.length > 0 && <EntityMap name={title} zones={mapZones} />}
                {pins.length > 0 && <PinTable caption={`Where ${title} stands`} rows={pins} rowKey={(p) => `${p.mapId}-${p.x}-${p.y}`} />}
              </>
              : <EmptyTab message={EMPTY.position} />,
          },
        ]).sort((a, b) => Number(b.id === firstTab) - Number(a.id === firstTab))}
      />}
      related={<>
        {references && <NpcReferenceSections references={references} item={item} />}
        <LoreSection match={lore} />
        {!unreachable && (page.name !== null || dropped.length > 0 || zero !== undefined) && <AdSlot slot="inContent" />}
      </>}
      community={showCommunity && <section aria-labelledby="npc-community" className="mt-6 border-t border-line pt-4">
        <SectionHeading id="npc-community" size="data">Community</SectionHeading>
        <div className="[&>section]:mt-3">
          <EntityScreenshots type="npc" id={npcId} name={title} />
          <EntityComments type="npc" id={npcId} />
        </div>
      </section>}
      openData={{
        text: [`${title} (npc ${npcId})`, ...(summary ?? []), `Source: https://everloot.app/database/npcs/${npcId}`].join("\n"),
        jsonHref: !facts.unreachable && hasCard.npc(page) ? `/api/tooltip/npc/${npcId}` : undefined,
      }}
    />
  );
}
