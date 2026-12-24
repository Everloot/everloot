import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { dropTierLabel } from "@kb/drop-rollup";
import { measureDropRate } from "@kb/drop-rate-settling";
import { computeRollups } from "@/lib/rollup-compute";
import { dataAgeLabel } from "@/lib/data-age";
import { loadItemTips, loadSiteAssets, readItemLevels } from "@/lib/game-assets";
import { loadDropSourceNames, loadNames } from "@/lib/names";
import EdgeDegraded from "@/components/EdgeDegraded";
import EntityLink, { entityHref } from "@/components/EntityLink";
import Link from "@/components/Link";
import ItemTip from "@/components/game/ItemTip";
import { Container, DataTable, DataTitle, FilterBar, ResultStrip, type Column, stripBelow } from "@/components/ui";
import { rateWithRange } from "../loot-tables";
import { listMetadata, listQuery, NoMatches, NoObservations, paged, PER_PAGE, sortParam, sortRows, Unreadable, type Search } from "../list-parts";
import { DROP_SORT_KEYS } from "@/lib/database-filters";
import { dropListHref as href } from "../list-hrefs";

const META = { title: "WoW Forever Loot Observations", description: "Observed item frequency per recorded WoW: Forever loot window, with observation and install counts. These are not kill-based drop probabilities.", path: "/database/drops" };
export const dynamic = "force-dynamic";

const SORTS = DROP_SORT_KEYS;
type Sort = (typeof SORTS)[number];

export async function generateMetadata(props: { searchParams?: Promise<Search> }): Promise<Metadata> {
  const q = listQuery((await props.searchParams) ?? {}, SORTS);
  return listMetadata(META, Boolean(q) && !q!.sort && !q!.q, q?.page);
}

/** An item seen in a source's loot, and how often. */
interface Seen { itemId: number; kills: number; drops: number; reporters: number }
/** One row: a creature or object, how often it was looted, and what it held (nothing, for a source seen empty). */
interface Source { key: string; kind: "npc" | "object"; id: number; name: string | undefined; windows: number; reporters: number; items: Seen[] }

/** The items a row names; the rest are on the source's own page. */
const SHOWN_ITEMS = 3;

type Rate = { sourceNpcId?: number; sourceObjectId?: number; kills: number; reporters: number };
/** The public rates and the sources seen empty, gathered by source; the items seen most often first. */
function bySource(rates: readonly (Rate & { itemId: number; drops: number })[], zeros: readonly Rate[], nameOf: (kind: Source["kind"], id: number) => string | undefined): Source[] {
  const sources = new Map<string, Source>();
  const at = (r: Rate): Source => {
    const kind = r.sourceNpcId !== undefined ? "npc" : "object", id = (r.sourceNpcId ?? r.sourceObjectId)!;
    const key = `${kind}-${id}`;
    let source = sources.get(key);
    if (!source) sources.set(key, source = { key, kind, id, name: nameOf(kind, id), windows: 0, reporters: 0, items: [] });
    source.windows = Math.max(source.windows, r.kills);
    source.reporters = Math.max(source.reporters, r.reporters);
    return source;
  };
  for (const r of rates) at(r).items.push({ itemId: r.itemId, kills: r.kills, drops: r.drops, reporters: r.reporters });
  for (const z of zeros) at(z);
  for (const s of sources.values()) s.items.sort((a, b) => b.drops / b.kills - a.drops / a.kills || b.drops - a.drops || a.itemId - b.itemId);
  return [...sources.values()];
}

/** Named sources first, then the ones with something in them, then the most looted. */
const usual = (a: Source, b: Source) =>
  Number(Boolean(b.name)) - Number(Boolean(a.name)) || Number(b.items.length > 0) - Number(a.items.length > 0) || b.windows - a.windows || a.key.localeCompare(b.key);

const looted = (n: number) => `looted ${n.toLocaleString("en-US")} ${n === 1 ? "time" : "times"}`;

export default async function DropsPage(props: { searchParams?: Promise<Search> }) {
  const q = listQuery((await props.searchParams) ?? {}, SORTS);
  if (!q) notFound();
  const { rates, measuredZeros, stats } = await computeRollups();
  const [names, dropNames] = await Promise.all([loadNames(), loadDropSourceNames()]);
  const all = bySource(rates.filter((r) => r.reporters > 0), measuredZeros.filter((z) => z.reporters > 0),
    (kind, id) => (kind === "npc" ? dropNames.npcs : dropNames.objects).get(id)?.name);

  // The search: a source's or an item's name, or an id of either.
  const text = q.q?.toLowerCase().replace(/^#/, "");
  const id = text && /^\d{1,9}$/.test(text) ? Number(text) : null;
  // Game icons and tooltips, only when the asset URL is set and the upload has the items.
  const assets = await loadSiteAssets();
  // The name a row prints: the agreed one, else the tooltip's. A search or sort by item name asks for the
  // tooltip name of every item without an agreed one; when some could not be read, the page says so (`partial`).
  const nameSearch = Boolean(text) && id === null;
  const tipNames = nameSearch || q.sort?.key === "item"
    ? await readItemLevels(assets, all.flatMap((s) => s.items.map((i) => i.itemId)).filter((itemId) => !names.items.has(itemId))) : null;
  const partial = Boolean(tipNames?.failed);
  const itemName = (itemId: number) => names.items.get(itemId) ?? tipNames?.levels.get(itemId)?.name;
  const itemHit = (itemId: number) => (id !== null ? itemId === id : Boolean(text) && Boolean(itemName(itemId)?.toLowerCase().includes(text!)));
  const sourceHit = (s: Source) => (id !== null ? s.id === id : Boolean(s.name?.toLowerCase().includes(text!)));
  const found = !text ? all : all.filter((s) => sourceHit(s) || s.items.some((i) => itemHit(i.itemId)))
    // The item asked for leads its row, so it is never behind "more".
    .map((s) => ({ ...s, items: [...s.items.filter((i) => itemHit(i.itemId)), ...s.items.filter((i) => !itemHit(i.itemId))] }));

  const sort = q.sort;
  /** A row sorts by its first item, the one it shows first. */
  const sortKey = (s: Source): string | number | null => {
    const top = s.items[0];
    if (sort!.key === "source") return s.name?.toLowerCase() ?? `~${s.kind} ${String(s.id).padStart(9, "0")}`;
    if (sort!.key === "windows") return s.windows;
    if (sort!.key === "installs") return s.reporters;
    if (!top) return null;
    if (sort!.key === "item") return itemName(top.itemId)?.toLowerCase() ?? `~${String(top.itemId).padStart(9, "0")}`;
    return sort!.key === "drops" ? top.drops : measureDropRate(top, stats.dataAsOf ?? "").interval?.lower ?? null;
  };
  const rows = sort ? sortRows(found, sortKey, sort.desc, (s) => s.id) : [...found].sort(usual);
  // While names are missing the list may be shorter than it is, so a later page shows the last one there is, not a 404.
  const page = partial ? Math.min(q.page, Math.max(1, Math.ceil(rows.length / PER_PAGE))) : q.page;
  const { shown, pages } = paged(rows, { page });
  const tips = await loadItemTips(assets, shown.flatMap((s) => s.items.slice(0, SHOWN_ITEMS).map((i) => i.itemId)));

  const more = (s: Source) => s.items.length > SHOWN_ITEMS && (
    <Link prefetch={false} href={entityHref(s.kind, s.id)} className="text-fg-2 underline decoration-edge underline-offset-4 hover:decoration-fg">
      {s.items.length - SHOWN_ITEMS} more {s.items.length - SHOWN_ITEMS === 1 ? "item" : "items"}
    </Link>
  );
  /** The row's items with how often each was seen; `cards` adds the icon and tooltip (the phone line goes without). */
  const items = (s: Source, cards: boolean) => (s.items.length === 0 ? <span className="text-muted">No items observed</span> : (
    <span className="flex flex-col gap-1">
      {s.items.slice(0, SHOWN_ITEMS).map((i) => {
        const tip = tips.get(i.itemId);
        const link = <EntityLink prefetch={false} kind="item" id={i.itemId} name={itemName(i.itemId) ?? tip?.name} />;
        return <span key={i.itemId} className="flex flex-wrap items-baseline gap-x-2">
          {cards ? <ItemTip tip={tip}>{link}</ItemTip> : link}
          <span className="tabular-nums text-fg-2">{rateWithRange(i.drops, i.kills, i.reporters)}</span>
        </span>;
      })}
      {more(s)}
    </span>
  ));

  const columns: Column<Source>[] = [
    { key: "source", header: "Creature or object", sortable: true, cell: (s) => <EntityLink prefetch={false} kind={s.kind} id={s.id} name={s.name} /> },
    { key: "rate", header: "Seen most often, share of lootings", sortable: true, cell: (s) => items(s, true) },
    { key: "windows", header: "Times looted", numeric: true, sortable: true, cell: (s) => s.windows.toLocaleString("en-US") },
    { key: "installs", header: "Reports", sortable: true, cell: (s) => dropTierLabel(s.reporters) },
  ];

  const strip = stats.unreachable ? null
    : <ResultStrip total={rows.length} noun={rows.length === 1 ? "source" : "sources"} page={page} perPage={PER_PAGE} href={(to) => href({ ...q, page: to })} label="Observation pages" />;
  const clear = href({ sort: q.sort });
  return (
    <Container width="data">
      <article>
        <DataTitle
          title="Loot observations"
          meta={!stats.unreachable && stats.lootWindows > 0 ? <span className="tabular-nums">{looted(stats.lootWindows)} · {dataAgeLabel(stats.dataAsOf)}</span> : undefined}
          aside={strip}
        />
        <EdgeDegraded when={partial} />
        {stats.unreachable ? <Unreadable /> : <>
        <FilterBar
          label="Loot search"
          search={{ action: META.path, value: q.q, placeholder: "Creature, object, item or id", label: "Find a creature, object or item", keep: q.sort ? { sort: sortParam(q.sort)! } : {} }}
          controls={[]}
          active={q.q ? 1 : 0}
          clearHref={clear}
        />
        {partial && <p className="mt-2 text-cell text-fg-2" role="status">Some item names could not be read just now, so this {nameSearch ? "search may miss items" : "order may be off"}. Try again in a minute{nameSearch ? ", or search by item id" : ""}.</p>}
        <div className="mt-2">
          <DataTable
            dense
            caption={`Loot observations by source: ${rows.length}`}
            columns={columns}
            rows={shown}
            rowKey={(s) => s.key}
            sort={sort ? { key: sort.key, direction: sort.desc ? "desc" : "asc" } : undefined}
            sortHref={(k, dir) => href({ q: q.q, sort: { key: k as Sort, desc: dir === "desc" } })}
            meta={(s) => <>{items(s, false)}<span className="block pt-1">{looted(s.windows)} · {dropTierLabel(s.reporters)}</span></>}
            empty={q.q && partial ? <Unreadable>Nothing found among the names that could be read.</Unreadable>
              : q.q ? <NoMatches noun="sources" chips={[{ label: `Search: ${q.q}`, href: clear }]} clearHref={META.path} />
              : <NoObservations>No frequencies yet; one shows here once a player reports a loot window from a creature or object.</NoObservations>}
          />
        </div>
        </>}
        {!stats.unreachable && shown.some((s) => s.items.length > 0) && <p className="py-2 text-meta text-fg-2">A share is how many of the recorded lootings held the item, not a drop chance per kill. The range beside it describes the recorded sample (95% Wilson); lootings may not be independent.</p>}
        {pages > 1 && <div className="mt-2">{stripBelow(strip)}</div>}
      </article>
    </Container>
  );
}
