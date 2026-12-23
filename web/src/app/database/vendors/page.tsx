import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Container, DataTable, DataTitle, FilterBar, ResultStrip, stripBelow } from "@/components/ui";
import { itemNames } from "@/lib/names";
import { loadItemFacts, loadWorldFacts } from "@/lib/rollup-compute";
import { npcRows, publicVendors } from "@/lib/world-lists";
import { LINK } from "../entity";
import { DASH, idColumn, listColumns, ListNote, listMetadata, listQuery, NameCell, nameOrder, nextSort, NoMatches, NoObservations, paged, phoneLine, plural, sortRows, Unreadable, type ListQuery, type Search } from "../list-parts";
import { VENDOR_SORT_KEYS } from "@/lib/database-filters";
import { vendorListHref as href } from "../list-hrefs";

const META = { title: "WoW Forever Vendor Lookup", description: "Look up a WoW: Forever vendor by id. A price is shown only after three installs agree on the item and the price in copper.", path: "/database/vendors" };
export const dynamic = "force-dynamic";

const SORTS = VENDOR_SORT_KEYS;
type Sort = (typeof SORTS)[number];
const DEFAULT_SORT = { key: "name" as Sort, desc: false };


export async function generateMetadata(props: { searchParams?: Promise<Search> }): Promise<Metadata> {
  const q = listQuery((await props.searchParams) ?? {}, SORTS);
  return listMetadata(META, Boolean(q) && !q!.q && !q!.sort && !q!.per, q?.page);
}

interface VendorRow { id: number; name: string | null; zone: string | null; reaction: string | null; items: number; sells: string | null }

/** Up to three of the goods by their agreed names, A to Z, and how many more there are; null while none has one. */
function sellsLine(itemIds: ReadonlySet<number>, names: ReadonlyMap<number, string>): string | null {
  const named = [...itemIds].flatMap((id) => names.get(id) ?? []).sort((a, b) => a.localeCompare(b)).slice(0, 3);
  return named.length ? named.join(", ") + (itemIds.size > named.length ? ` +${itemIds.size - named.length}` : "") : null;
}

const REACTION_LABELS = { friendly: "Friendly", neutral: "Neutral", hostile: "Hostile" } as const;

export default async function VendorListPage(props: { searchParams?: Promise<Search> }) {
  const q = listQuery((await props.searchParams) ?? {}, SORTS);
  if (!q) notFound();
  const facts = await loadWorldFacts();
  const npcs = new Map((facts.unreachable ? [] : npcRows(facts, [])).map((n) => [n.npcId, n]));
  const vendors = facts.unreachable ? [] : publicVendors(facts);
  const itemFacts = vendors.length ? await loadItemFacts() : null;
  const goods = itemFacts && !itemFacts.unreachable ? itemNames(itemFacts) : new Map<number, string>();
  const all: VendorRow[] = vendors.map((v) => {
    const npc = npcs.get(v.vendorNpcId), items = new Set(v.offers.map((o) => o.itemId));
    return {
      id: v.vendorNpcId, name: npc?.name ?? null, zone: npc?.zone?.name ?? null,
      reaction: npc?.reaction ? REACTION_LABELS[npc.reaction] : null, items: items.size, sells: sellsLine(items, goods),
    };
  });
  const text = q.q?.toLowerCase();
  const id = text && /^#?\d+$/.test(text) ? Number(text.replace("#", "")) : null;
  const matched = all.filter((v) => !text || (id !== null ? v.id === id : Boolean(v.name?.toLowerCase().includes(text))));
  const sort = q.sort ?? DEFAULT_SORT;
  const rows = sortRows(matched, (v) => (sort.key === "name" ? nameOrder(v.name) : sort.key === "zone" ? v.zone : sort.key === "reaction" ? v.reaction : sort.key === "items" ? v.items : v.id), sort.desc, (v) => v.id);
  const { shown, pages, per } = paged(rows, q);
  const here = (over: Partial<ListQuery<Sort>>) => href({ ...q, page: 1, ...over });

  const columns = listColumns<VendorRow>([
    { key: "name", header: "Vendor", sortable: true, cell: (v) => <NameCell linked href={`/database/vendors/${v.id}`}>{v.name ?? `Vendor NPC ${v.id}`}</NameCell> },
    { key: "reaction", header: "Reaction", sortable: true, cell: (v) => v.reaction ?? DASH, value: (v) => v.reaction, phone: (v) => v.reaction },
    { key: "sells", header: "Sells", cell: (v) => (v.sells ? <span className="text-fg-2">{v.sells}</span> : DASH), value: (v) => v.sells, phone: (v) => v.sells },
    { key: "items", header: "Items", numeric: true, sortable: true, cell: (v) => v.items, value: (v) => v.items, phone: (v) => plural(v.items, "item") },
    { key: "zone", header: "Zone", sortable: true, cell: (v) => v.zone ?? DASH, value: (v) => v.zone, phone: (v) => v.zone },
    idColumn((v) => v.id),
  ], all);
  const keep = Object.fromEntries(new URLSearchParams(href({ ...q, q: undefined, page: 1 }).split("?")[1] ?? ""));
  const strip = <ResultStrip total={rows.length} noun={rows.length === 1 ? "vendor" : "vendors"} page={q.page} perPage={per} href={(page) => href({ ...q, page })} sizeHref={(n) => href({ ...q, per: n, page: 1 })} label="Vendor pages" />;
  const empty = facts.unreachable ? <Unreadable />
    : q.q ? <NoMatches noun="vendors" chips={[{ label: `Name: ${q.q}`, href: here({ q: undefined }) }]} clearHref="/database/vendors" />
    : <NoObservations>No vendor has an agreed price yet; each shows here once 3 installs agree on an item and its copper.</NoObservations>;

  return (
    <Container width="data">
      <article>
        <DataTitle inDatabase title="Vendors" aside={strip} />
        {!facts.unreachable && (
          <ListNote>
            A vendor is listed once 3 installs agree on an item and its price. <Link prefetch={false} href="/addon" className={LINK}>Get the addon</Link>.
          </ListNote>
        )}
        <FilterBar
          label="Vendor filters"
          search={{ action: "/database/vendors", value: q.q, placeholder: "Name or id", label: "Filter by name or id", keep }}
          controls={[]}
          active={q.q ? 1 : 0}
          clearHref="/database/vendors"
        />
        <div className="mt-2">
          <DataTable
            dense
            caption={`Vendors with agreed prices: ${rows.length}`}
            columns={columns}
            rows={shown}
            rowKey={(v) => String(v.id)}
            sort={{ key: sort.key, direction: sort.desc ? "desc" : "asc" }}
            sortHref={(k, dir) => here({ sort: nextSort(k, dir, DEFAULT_SORT) })}
            meta={phoneLine(columns)}
            empty={empty}
          />
        </div>
        {pages > 1 && <div className="mt-2">{stripBelow(strip)}</div>}
      </article>
    </Container>
  );
}
