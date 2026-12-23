import { auctionCut } from "@kb/auction-fees";
import Link from "@/components/Link";
import { Badge, DataTable, SectionHeading, type Column } from "@/components/ui";
import Coins from "@/components/ui/Coins";
import { farmVendorPrices, loadFarmMarket } from "@/lib/farm-market";
import { loadItemTips, loadSiteAssets, type ItemTip } from "@/lib/game-assets";
import { farmValue, farmValuePerHour, MIN_FARM_WINDOWS } from "@/lib/farm-value";
import { inLevels, type FarmMob, type Levels } from "@/lib/farming";
import { zoneMapHref } from "@/lib/zones";
import { listHref, rangeParam, type Search } from "../../database/list-parts";
import { FarmMarketSelect, LootValueMethod, type FarmValue } from "./loot-value";
import FarmItems, { type FarmItem } from "./farm-items";
import UnnamedLabel from "@/components/UnnamedLabel";
import { namedFirst, unnamed } from "@/lib/unnamed";

const PATH = "/tools/farming-routes";
const CONTROL = "ctl w-full min-w-0 border border-edge bg-panel px-3 text-fg";
const LINK = "underline decoration-edge underline-offset-4 hover:decoration-fg";
const RANK_LIMIT = 30;
const ITEM_LIMIT = 20;
const MAX_PACE = 3600;
const one = (v: unknown) => typeof v === "string" ? v : "";
const pace = (value: string) => /^[1-9]\d{0,3}$/.test(value) && Number(value) <= MAX_PACE ? Number(value) : 0;

type RankedMob = FarmMob & { value: FarmValue };

export default async function FarmRankings({ candidates, level, search }: { candidates: FarmMob[]; level?: Levels; search: Search }) {
  const query = one(search.q).trim().slice(0, 80);
  const needle = query.toLocaleLowerCase("en-US");
  const min = one(search.paceMin);
  const max = one(search.paceMax);
  const low = pace(min);
  const high = max ? pace(max) : low;
  const showPace = low > 0 && high >= low;
  const zones = new Map(candidates.flatMap((mob) => mob.zones.map((zone) => [String(zone.mapId), zone] as const)));
  const zoneId = one(search.zone);
  const possible = candidates.filter((mob) => (!level || inLevels(mob, level)) && (!zoneId || mob.zones.some((zone) => String(zone.mapId) === zoneId)));
  if (candidates.length === 0) return <section aria-labelledby="ranked-farms" className="space-y-2">
    <SectionHeading id="ranked-farms">Ranked mob farms</SectionHeading>
    <p className="text-cell text-fg-2">Rankings need {MIN_FARM_WINDOWS} recorded loot windows and an open-world zone reported by three installs.</p>
  </section>;

  const ids = [...new Set(possible.flatMap((mob) => mob.loot.items.map((item) => item.itemId)))];
  const [{ markets, selected, quotes }, tips] = await Promise.all([
    loadFarmMarket(search, ids),
    ids.length > 0 ? loadSiteAssets().then((assets) => loadItemTips(assets, ids)) : new Map<number, ItemTip>(),
  ]);
  const vendors = farmVendorPrices(tips);
  const mobName = (mob: FarmMob) => mob.name ?? unnamed("npc", mob.npcId);
  const itemName = (id: number) => tips.get(id)?.name ?? unnamed("item", id);
  const itemLink = (id: number) => <><Link href={`/database/items/${id}`} className={LINK}>{tips.get(id)?.name ?? <UnnamedLabel kind="item" id={id} />}</Link>{tips.has(id) && <> <Badge tone="files" /></>}</>;
  const mobHref = (id: number) => `${listHref(`/database/npcs/${id}`, [["market", selected?.key]])}#drops`;
  const ranked = possible.flatMap((mob): RankedMob[] => {
    if (needle && ![mobName(mob), ...mob.zones.map((zone) => zone.name), ...mob.loot.items.map((item) => itemName(item.itemId))]
      .some((name) => name.toLocaleLowerCase("en-US").includes(needle))) return [];
    const value = farmValue(mob.loot, quotes, vendors, auctionCut(selected?.house ?? null));
    return value && value.potential !== null ? [{ ...mob, value }] : [];
  }).sort((a, b) => b.value.potential! - a.value.potential! || a.npcId - b.npcId);
  // The best farms by value; among them, a creature with no name never leads the list.
  const visible = namedFirst(ranked.slice(0, RANK_LIMIT), (mob) => Boolean(mob.name));
  const columns: Column<RankedMob>[] = [
    { key: "mob", header: "Mob", cell: (mob) => <>
      <Link href={mobHref(mob.npcId)} className={LINK}>{mob.name ?? <UnnamedLabel kind="npc" id={mob.npcId} />}</Link>
      <span className="block text-meta text-muted">{mob.levels ? `Level ${mob.levels.min === mob.levels.max ? mob.levels.min : `${mob.levels.min}–${mob.levels.max}`}` : "Level unrecorded"}</span>
    </> },
    { key: "zone", header: "Zone and map", cell: (mob) => mob.zones.filter((zone) => !zoneId || String(zone.mapId) === zoneId).map((zone) =>
      <Link key={zone.mapId} href={zoneMapHref(zone.mapId)} className={`block ${LINK}`}>{zone.name}</Link>) },
    { key: "potential", header: "Potential / 100 windows", numeric: true, cell: (mob) => <Coins copper={mob.value.potential} /> },
    { key: "vendor", header: "Coin + known vendor", numeric: true, cell: (mob) => <Coins copper={mob.value.vendor} /> },
    ...(showPace ? [{ key: "hour", header: "Potential / hour", numeric: true, cell: (mob: RankedMob) => {
      const bounds = farmValuePerHour(mob.value.potential, low, high);
      return bounds && (low === high ? <Coins copper={bounds[0]} /> : <><Coins copper={bounds[0]} /> – <Coins copper={bounds[1]} /></>);
    } }] : []),
    { key: "drops", header: "Top quoted drops", cell: (mob) => mob.value.items.filter((item) => item.auction !== null).slice(0, 2).map((item) =>
      <div key={item.itemId}>{itemLink(item.itemId)}{item.quote && <time className="block text-meta text-muted" dateTime={item.quote.day}>{item.quote.day}</time>}</div>) },
    { key: "evidence", header: "Loot evidence", cell: (mob) => <>{mob.loot.windows} windows · {mob.loot.reporters} reporters<span className="block text-meta text-muted">{mob.value.quoted} of {mob.value.items.length} drops quoted</span></> },
  ];
  const compared = new Map<number, FarmItem>();
  for (const mob of ranked) for (const drop of mob.value.items) {
    if (drop.auction === null || drop.auction <= (drop.vendor ?? 0) || drop.quote === null) continue;
    const current = compared.get(drop.itemId);
    if (current && current.auction >= drop.auction) continue;
    compared.set(drop.itemId, { id: drop.itemId, name: itemName(drop.itemId), nameFromFiles: tips.has(drop.itemId), source: mobName(mob), href: mobHref(mob.npcId), auction: drop.auction,
      stock: drop.quote.quantity, unit: drop.quote.unit, day: drop.quote.day, change: drop.quote.change1d });
  }
  const items = [...compared.values()].sort((a, b) => b.auction - a.auction || a.id - b.id).slice(0, ITEM_LIMIT);

  return <section aria-labelledby="ranked-farms" className="space-y-3">
    <SectionHeading id="ranked-farms">Ranked mob farms</SectionHeading>
    <form action={`${PATH}#ranked-farms`} className="flex flex-wrap items-end gap-2">
      {one(search.category) && <input type="hidden" name="category" value={one(search.category)} />}
      {level && <input type="hidden" name="level" value={rangeParam(level)} />}
      <FarmMarketSelect markets={markets} selected={selected} />
      <label className="grid gap-1 text-meta text-fg-2">Mob, zone or drop<input className={CONTROL} type="search" name="q" maxLength={80} defaultValue={query} /></label>
      <label className="grid gap-1 text-meta text-fg-2">Zone<select className={CONTROL} name="zone" defaultValue={zones.has(zoneId) ? zoneId : ""}>
        <option value="">All zones</option>
        {[...zones].sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, zone]) => <option key={id} value={id}>{zone.name}</option>)}
      </select></label>
      <label className="grid gap-1 text-meta text-fg-2">Loot windows/hour<input className={`${CONTROL} w-24`} type="number" name="paceMin" min={1} max={MAX_PACE} defaultValue={min} /></label>
      <label className="grid gap-1 text-meta text-fg-2">Upper pace (optional)<input className={`${CONTROL} w-24`} type="number" name="paceMax" min={1} max={MAX_PACE} defaultValue={max} /></label>
      <button className="btn btn-primary btn-sm" type="submit">Apply</button>
    </form>
    {(min || max) && !showPace && <p className="text-cell text-fg-2">Enter a positive pace and an upper pace at least as high.</p>}
    {showPace && <p className="text-meta text-fg-2">Projection at {low}{low !== high ? `–${high}` : ""} looted corpses per hour. <Link href="/addon#gold-per-hour-title" className={LINK}>Measure a session in the addon</Link>.</p>}
    {selected && <p className="text-meta text-fg-2">{selected.label} · {visible.length === ranked.length ? `${ranked.length} ranked mobs` : `Top ${visible.length} of ${ranked.length} ranked mobs`}</p>}
    {visible.length ? <DataTable dense columns={columns} rows={visible} rowKey={(mob) => String(mob.npcId)} caption="Mob farming estimates by potential value" />
      : <p className="text-cell text-fg-2">{selected ? "No mobs match these filters with enough loot evidence and a recent auction quote." : "Choose an auction house with public prices to rank mobs."}</p>}
    <LootValueMethod />
    {items.length > 0 && <FarmItems items={items} market={selected?.key === "forever-us-pvp:horde" && !process.env.NEXT_PUBLIC_ADSENSE_CLIENT ? "forever.pvp.horde.us" : null} />}
  </section>;
}
