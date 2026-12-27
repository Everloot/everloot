import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ClientItemSet } from "@kb/client-item-sets";
import { Container, DataTable, DataTitle, FilterBar, ResultStrip, stripBelow } from "@/components/ui";
import { CLASS_TEXT } from "@/components/ui/class-colour";
import { classLabel, type ClassSlug } from "@/lib/class-context";
import { qualityNamed } from "@/components/ui/quality";
import { loadItemSetNames, loadSiteAssets, readItemTips } from "@/lib/game-assets";
import { loadIconItems } from "@/lib/item-view";
import { itemSetClasses, itemSetHref, ITEM_SETS, ITEM_SETS_BUILD, ITEM_SETS_PATH } from "@/lib/item-sets";
import { CLIENT_LAYER } from "@kb/client-layer-file";
import { CLIENT_LABEL } from "@kb/edges";
import { byRank, DASH, idColumn, listColumns, ListNote, listMetadata, listQuery, NameCell, nameOrder, nameMatches, nextSort, NoMatches, paged, phoneLine, plural, Respelled, sortRows, type ListQuery, type Search } from "../list-parts";
import { ITEM_SET_SORT_KEYS } from "@/lib/database-filters";
import { itemSetListHref as href } from "../list-hrefs";

const META = { title: "WoW Forever Item Set List", description: "Item sets in WoW: Forever by name and ID, with their pieces and set bonuses. From the game files: found in game files, unconfirmed.", path: ITEM_SETS_PATH };
export const dynamic = "force-dynamic";

const SORTS = ITEM_SET_SORT_KEYS;
type Sort = (typeof SORTS)[number];
const DEFAULT_SORT = { key: "name" as Sort, desc: false };


export async function generateMetadata(props: { searchParams?: Promise<Search> }): Promise<Metadata> {
  const q = listQuery((await props.searchParams) ?? {}, SORTS);
  return listMetadata(META, Boolean(q) && !q!.q && !q!.sort && !q!.per, q?.page);
}

/** Every item set the game files list (data/game-data/client-item-sets.json), named from the private set names file. */
export default async function ItemSetListPage(props: { searchParams?: Promise<Search> }) {
  const q = listQuery((await props.searchParams) ?? {}, SORTS);
  if (!q) notFound();
  const names = await loadItemSetNames(CLIENT_LAYER.build.version);
  const nameOf = (s: ClientItemSet) => names?.names.get(s.id) ?? `Item set ${s.id}`;
  const text = q.q?.toLowerCase();
  const id = text && /^#?\d+$/.test(text) ? Number(text.replace("#", "")) : null;
  const { ranked, respelled } = nameMatches(ITEM_SETS, text, id, nameOf);
  const matched = ITEM_SETS.filter((s) => !text || (id !== null ? s.id === id : ranked!.has(s)));
  const sort = q.sort ?? DEFAULT_SORT;
  const key = (s: ClientItemSet) => (sort.key === "name" ? nameOrder(names?.names.get(s.id)) : sort.key === "pieces" ? s.items.length : sort.key === "bonuses" ? s.bonuses.length : s.id);
  const rows = byRank(sortRows([...matched], key, sort.desc, (s) => s.id), ranked, Boolean(q.sort));
  const { shown, pages, per } = paged(rows, q);
  const here = (over: Partial<ListQuery<Sort>>) => href({ ...q, page: 1, ...over });

  // A set has no icon or quality of its own in the files: its first piece whose item page shows a tooltip lends its icon.
  // The icons are an extra, so they read the stored item view only, never the uploads behind it.
  const [{ showsTip }, assets] = await Promise.all([loadIconItems(), loadSiteAssets()]);
  const lends = new Map(shown.map((s) => [s.id, s.items.find(showsTip)]));
  const { tips, icons } = await readItemTips(assets, [...lends.values()].filter((x) => x !== undefined));
  const classesOf = (s: ClientItemSet) => { const c = itemSetClasses(s.items) as ClassSlug[] | null; return c?.length ? c : null; };
  const classWords = (s: ClientItemSet) => classesOf(s)?.map(classLabel).join(", ") ?? null;
  const columns = listColumns<ClientItemSet>([
    { key: "name", header: "Name", sortable: true, cell: (s) => <NameCell linked href={itemSetHref(s.id)} icon={icons.get(lends.get(s.id) ?? 0)} quality={qualityNamed(tips.get(lends.get(s.id) ?? 0)?.quality)}>{nameOf(s)}</NameCell> },
    // The classes a set is for, each in its class colour (a class's name is where class colour belongs).
    { key: "classes", header: "Classes", value: classWords, phone: classWords,
      cell: (s) => classesOf(s)?.map((c, i) => <span key={c}>{i > 0 && ", "}<span className={CLASS_TEXT[c]}>{classLabel(c)}</span></span>) ?? DASH },
    { key: "pieces", header: "Pieces", numeric: true, sortable: true, cell: (s) => s.items.length, value: (s) => s.items.length, phone: (s) => plural(s.items.length, "piece") },
    { key: "bonuses", header: "Bonuses", numeric: true, sortable: true, cell: (s) => s.bonuses.length, value: (s) => s.bonuses.length, phone: (s) => plural(s.bonuses.length, "bonus", "bonuses") },
    idColumn((s) => s.id),
  ], ITEM_SETS);
  const keep = Object.fromEntries(new URLSearchParams(href({ ...q, q: undefined, page: 1 }).split("?")[1] ?? ""));
  const strip = <ResultStrip total={rows.length} noun={rows.length === 1 ? "item set" : "item sets"} page={q.page} perPage={per} href={(page) => href({ ...q, page })} sizeHref={(n) => href({ ...q, per: n, page: 1 })} label="Item set pages" />;
  const chips = q.q ? [{ label: `Name: ${q.q}`, href: here({ q: undefined }) }] : [];

  return (
    <Container width="data">
      <article>
        <DataTitle inDatabase title="Item sets" aside={strip} />
        <ListNote files>
          Every item set the game files list, build {ITEM_SETS_BUILD}. A set&apos;s page lists its pieces and its bonuses
          with the pieces each needs. {CLIENT_LABEL}.
          {!names && " The set names could not be read just now, so the sets are listed by id."}
        </ListNote>
        <FilterBar
          label="Item set filters"
          search={{ action: ITEM_SETS_PATH, value: q.q, placeholder: "Name or id", label: "Filter by name or id", keep }}
          controls={[]}
          active={q.q ? 1 : 0}
          clearHref={ITEM_SETS_PATH}
        />
        {respelled && rows.length > 0 && <Respelled q={respelled} />}
        <div className="mt-2">
          <DataTable
            dense
            caption={`Item sets, ${rows.length} found in game files, unconfirmed`}
            columns={columns}
            rows={shown}
            rowKey={(s) => String(s.id)}
            sort={{ key: sort.key, direction: sort.desc ? "desc" : "asc" }}
            sortHref={(k, dir) => here({ sort: nextSort(k, dir, DEFAULT_SORT) })}
            meta={phoneLine(columns)}
            empty={<NoMatches noun="item sets" chips={chips} clearHref={ITEM_SETS_PATH} />}
          />
        </div>
        {pages > 1 && <div className="mt-2">{stripBelow(strip)}</div>}
      </article>
    </Container>
  );
}
