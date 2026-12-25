import { dropTier, INDEPENDENT_INSTALLS } from "@kb/drop-rollup";
import { edgesFrom } from "@kb/edges";
import { itemPage, type ItemFacts, type MapPin } from "@kb/item-page";
import { formatCopper, marketHouses, reportersText } from "@kb/market";
import { pendingLine } from "@kb/pending-loot";
import EntityLink from "@/components/EntityLink";
import Link from "@/components/Link";
import { CopyButton, DataTable, type Column } from "@/components/ui";
import { CoinText } from "@/components/ui/Coins";
import { phoneFacts } from "@/components/ui/phone-facts";
import { ScansPausedNotice } from "@/app/tools/auctions/parts";
import { RealmHousePicker, realmHouseHref, realmHouseParams } from "@/app/tools/auctions/RealmHousePicker";
import { RealmName } from "@/app/tools/auctions/RealmName";
import { houseSlug, itemHref, itemRows, money, realmForSlug, realmSlug, scanDayText, scansPaused, type MarketRow } from "@/lib/auction-house";
import { loadEdges } from "@/lib/edges";
import { loadDropSourceNames } from "@/lib/names";
import { craftingLinks } from "@/lib/professions";
import { uploadStore } from "@/lib/upload-store";
import { zoneByMapId } from "@/lib/zones";

const PATH = "/tools/item-compare";
const MARKET_ID = "gear-market";
/** Comparison context. The realm and house are the panel's own choice. */
const CONTEXT = ["mode", "a", "slot", "b", "q"] as const;
const LINK = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
const NOTE = "text-meta text-fg-2";
/** Sources listed before the rest are left to the item page. */
const MAX_SOURCES = 5;

type Search = Record<string, string | string[] | undefined>;
type Names = Awaited<ReturnType<typeof loadDropSourceNames>>;

/** The Armory gets the worn item from the character, so only standalone links carry its ID and mode. */
function contextOf(search: Search, standalone: boolean): Search {
  const out: Search = {};
  for (const key of CONTEXT) {
    if (!standalone && (key === "mode" || key === "a")) continue;
    const value = Array.isArray(search[key]) ? search[key][0] : search[key];
    if (value) out[key] = value;
  }
  return out;
}

async function sourceNames(): Promise<Names> {
  try {
    return await loadDropSourceNames();
  } catch {
    return { npcs: new Map(), objects: new Map() };
  }
}

/** Whether the item has a created_by relation (players' or the game files'), as the item page decides to offer its recipe links. */
async function hasRecipe(itemId: number): Promise<boolean> {
  try {
    const edges = await loadEdges();
    return edgesFrom([...edges.observed, ...edges.client], "item", itemId).some((e) => e.rel === "created_by");
  } catch {
    return false;
  }
}

/** One map position 3 installs agree on, in a zone the site shows, with its copyable TomTom line. Null for any other. */
function Pin({ pin, name }: { pin: MapPin; name: string }) {
  const zone = zoneByMapId(pin.mapId);
  if (!zone) return null;
  const command = `/way ${zone.name} ${pin.x} ${pin.y} ${name.replace(/\s+/g, " ").trim()}`;
  return (
    <div data-pin className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className={NOTE}>{zone.name} {pin.x}, {pin.y} · agreed by {pin.reporters} installs</span>
      <code data-way className="font-mono text-meta text-fg-2">{command}</code>
      <CopyButton text={command} label="Copy /way" className="btn min-h-11 px-4 text-sm" />
    </div>
  );
}

function Sources({ itemId, facts, names }: { itemId: number; facts: ItemFacts; names: Names }) {
  const page = itemPage(itemId, facts);
  const unreachable = "unreachable" in facts && Boolean((facts as { unreachable?: boolean }).unreachable);
  if (unreachable) return <p className={NOTE}>Player reports are unavailable, so no source is listed.</p>;
  if (!page.drops.length) {
    return <>
      <p className={NOTE}>No drops reported in a loot window yet.</p>
      {page.pendingLoot && <p className={NOTE}>{pendingLine(page.pendingLoot, true)}</p>}
    </>;
  }
  const shown = page.drops.slice(0, MAX_SOURCES);
  return <>
    <ul className="space-y-3">
      {shown.map((d) => {
        const npc = d.sourceNpcId !== undefined;
        const id = (npc ? d.sourceNpcId : d.sourceObjectId)!;
        const reportedName = (npc ? names.npcs : names.objects).get(id);
        const named = reportedName?.tier === "confirmed" ? reportedName.name : undefined;
        const pins = npc ? page.pins.filter((p) => p.npcId === id && zoneByMapId(p.mapId)) : [];
        return (
          <li key={`${npc ? "npc" : "object"}-${id}`} data-source={`${npc ? "npc" : "object"}-${id}`} data-tier={dropTier(d.reporters)} className="space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <EntityLink kind={npc ? "npc" : "object"} id={id} name={named} />
              <span className={NOTE}>{d.drops} of {d.kills} observed loot windows · {dropTier(d.reporters)} by {d.reporters} {d.reporters === 1 ? "install" : "installs"}</span>
            </div>
            {pins.map((p) => <Pin key={`${p.npcId}-${p.mapId}`} pin={p} name={p.name ?? named ?? `NPC ${id}`} />)}
            {npc && !pins.length && <p className={NOTE}>No agreed map position yet. A position needs {INDEPENDENT_INSTALLS} installs on the same map.</p>}
            {!npc && <p className={NOTE}>Object positions are on its page when players have reported them.</p>}
          </li>
        );
      })}
    </ul>
    {page.drops.length > shown.length && <p className={NOTE}>{page.drops.length - shown.length} more sources are on the item page.</p>}
    {page.pendingLoot && <p className={NOTE}>{pendingLine(page.pendingLoot, true)}</p>}
  </>;
}

async function readMarket(itemId: number, now: Date, realm: string | null, house: ReturnType<typeof realmHouseParams>["house"]) {
  try {
    const { state } = await uploadStore.loadMarket();
    if (!state) return null;
    const chosen = realm && house ? realmForSlug(state, now, realm) : null;
    const row = chosen ? itemRows(state, now, itemId).find((r) => r.realm.key === chosen.key && r.house === house) : undefined;
    const realms = new Map<string, string>();
    for (const name of Object.keys(marketHouses(state, now)).sort((a, b) => a.localeCompare(b))) {
      const slug = realmSlug(name);
      realms.set(slug, realms.has(slug) ? realmForSlug(state, now, slug)?.name ?? name : name);
    }
    return {
      row,
      realms: [...realms].map(([slug, name]) => ({ slug, name })),
      paused: scansPaused(state, now),
    };
  } catch {
    return null;
  }
}

/** The price of the one realm and house asked for, from the last public scan: no other house or realm ever stands in. */
function Price({ itemId, row, paused }: { itemId: number; row: MarketRow; paused: boolean }) {
  const day = row.points.find((p) => p.day === row.value.day);
  const columns: Column<MarketRow>[] = [
    { key: "realm", header: "Realm", nowrap: true, cell: (r) => <RealmName name={r.realm.name} /> },
    { key: "house", header: "House", nowrap: true, cell: (r) => r.house },
    { key: "market", header: "Market value", numeric: true, cell: (r) => <span className={r.value.market === null ? "text-muted" : undefined}><CoinText text={money(r.value.market)} /></span> },
    { key: "min", header: "Min buyout", numeric: true, cell: (r) => <CoinText text={formatCopper(r.value.min)} /> },
    { key: "day", header: "Last public scan", nowrap: true, cell: (r) => <time dateTime={r.value.day}>{scanDayText(r.value.day)}</time> },
  ];
  return <>
    {paused && <ScansPausedNotice className="mb-2" />}
    <DataTable dense caption={`Public scan price, ${row.house} house`} columns={columns} meta={phoneFacts(columns)} rows={[row]} rowKey={(r) => `${r.realm.key}:${r.house}`} />
    <p className={NOTE}>{day && <>{reportersText(day.reporters)}. </>}<Link href={itemHref(row.realm, itemId, row.house)} className={LINK}>Open this price for {row.house} on its realm page</Link></p>
  </>;
}

/**
 * What one picked alternative needs to be obtained: where players got it (each source with its tier, and the map
 * positions 3 installs agree on, as a copyable /way line), a link to the item's database page, the recipe shopping
 * list when a recipe makes it, and the price on the one realm and house the reader chose (`?realm=&house=`). Nothing
 * is inferred or borrowed: no realm, no house, no price from another house or realm, no source or position nobody
 * reported. The caller checks item visibility before rendering it.
 */
export async function GearAcquisition({ itemId, facts, search, path = PATH }: { itemId: number; facts: ItemFacts; search: Search; path?: string }) {
  const { realm, house } = realmHouseParams(search);
  const scoped = realm !== null && house !== null;
  const [names, recipe, market] = await Promise.all([sourceNames(), hasRecipe(itemId), readMarket(itemId, new Date(), realm, house)]);
  const recipes = recipe ? craftingLinks(itemId, scoped ? { realm, house: houseSlug(house) } : undefined).slice(0, 3) : [];
  const context = contextOf(search, path === PATH);
  const row = market?.row;

  return (
    <section aria-labelledby={`gear-acquisition-${itemId}`} data-gear-acquisition={itemId} className="space-y-6">
      <div className="space-y-2">
        <h3 id={`gear-acquisition-${itemId}`} className="text-control font-medium text-fg">How to get it</h3>
        <Sources itemId={itemId} facts={facts} names={names} />
        <p className="text-meta">
          <Link href={`/database/items/${itemId}#dropped-by`} className={LINK}>Open the item page</Link>
          <span className="text-fg-2"> for every source, including vendors, recipes and quest rewards.</span>
        </p>
        {recipes.length > 0 && <div className="flex flex-wrap gap-2">
          {recipes.map((r) => <Link key={r.key} href={r.href} className="btn">Open {r.profession} shopping list</Link>)}
        </div>}
      </div>

      <div id={MARKET_ID} className="space-y-2">
        <h3 className="text-control font-medium text-fg">Auction House price</h3>
        {market && market.realms.length > 0 && (
          <RealmHousePicker realms={market.realms} realm={realm} house={house}
            href={(r, h) => realmHouseHref(path, context, r, h, `#${MARKET_ID}`)} remember="save" />
        )}
        <section data-gear-market aria-label="Price for the chosen realm and house" className="space-y-2">
          {!market ? <p className={NOTE}>Auction prices are unavailable.</p>
            : !scoped ? <p className={NOTE}>Choose a realm and a house to see a price. Prices are never mixed across houses or realms.</p>
            : row ? <Price itemId={itemId} row={row} paused={market.paused} />
            : <p className={NOTE}>No public price for this item on that realm and house.</p>}
        </section>
      </div>
    </section>
  );
}
