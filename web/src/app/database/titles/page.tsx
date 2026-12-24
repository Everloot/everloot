import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Container, DataTable, DataTitle, FilterBar, ResultStrip, stripBelow } from "@/components/ui";
import TitleName from "@/components/game/TitleName";
import { loadCatalog, titleFilesName, titleHref, titlePlacement, titleRows, titleSide, titleWords, type TitleListRow } from "@/lib/completion-lists";
import { byRank, nameMatches, Respelled,
  confirmedColumn, DASH, idColumn, listCaption, listColumns, listMetadata, listQuery, ListStatus, NameCell, nameOrder, nextSort, NoMatches, noneListed, NoObservations, paged, phoneLine, sortRows, Unreadable, type ListQuery, type Search,
} from "../list-parts";
import { TITLE_SORT_KEYS } from "@/lib/database-filters";
import { titleListHref as href } from "../list-hrefs";

const META = { title: "WoW Forever Title List", description: "Player titles in WoW: Forever by name and ID. From the game files; confirmed once three installs report each the same way.", path: "/database/titles" };
export const dynamic = "force-dynamic";

const SORTS = TITLE_SORT_KEYS;
type Sort = (typeof SORTS)[number];
// Readers look a title up by its words, so the list reads alphabetically until a column is chosen.
const DEFAULT_SORT = { key: "name" as Sort, desc: false };


export async function generateMetadata(props: { searchParams?: Promise<Search> }): Promise<Metadata> {
  const q = listQuery((await props.searchParams) ?? {}, SORTS);
  return listMetadata(META, Boolean(q) && !q!.q && !q!.sort && !q!.per, q?.page);
}

export default async function TitleListPage(props: { searchParams?: Promise<Search> }) {
  const q = listQuery((await props.searchParams) ?? {}, SORTS);
  if (!q) notFound();
  const catalog = await loadCatalog();
  // One row per title: a confirmed title and its game-files row merge (titleRows).
  const all = titleRows(catalog?.titles ?? []);
  const confirmations = catalog?.confirmations ?? false;
  const text = q.q?.toLowerCase();
  const id = text && /^#?\d+$/.test(text) ? Number(text.replace("#", "")) : null;
  const { ranked, respelled } = nameMatches(all, text, id, (x) => x.name);
  const matched = all.filter((x) => !text || (id !== null ? x.titleId === id : ranked!.has(x)));
  const sort = q.sort ?? DEFAULT_SORT;
  const rows = byRank(sortRows(matched, (x) => (sort.key === "name" ? nameOrder(titleWords(x.name)) : x.titleId), sort.desc, (x) => x.titleId), ranked, Boolean(q.sort));
  const { shown, pages, per } = paged(rows, q);
  const here = (over: Partial<ListQuery<Sort>>) => href({ ...q, page: 1, ...over });

  const placement = (x: TitleListRow) => {
    const p = titlePlacement(x.name.includes("%s") ? x.name : titleFilesName(x.titleId) ?? "");
    return p === "prefix" ? "Prefix" : p === "suffix" ? "Suffix" : null;
  };
  const side = (x: TitleListRow) => titleSide(x.filesId);
  const columns = listColumns<TitleListRow>([
    { key: "name", header: "Name", sortable: true, cell: (x) => <NameCell linked href={titleHref(x.titleId, x.name)}><TitleName name={x.name} /></NameCell> },
    { key: "kind", header: "Kind", cell: (x) => placement(x) ?? DASH, value: placement, phone: placement },
    { key: "side", header: "Side", cell: (x) => side(x) ?? DASH, value: side, phone: side },
    confirmedColumn(confirmations),
    idColumn((x) => x.titleId),
  ], all);
  const keep = Object.fromEntries(new URLSearchParams(href({ ...q, q: undefined, page: 1 }).split("?")[1] ?? ""));
  const strip = <ResultStrip total={rows.length} noun={rows.length === 1 ? "title" : "titles"} page={q.page} perPage={per} href={(page) => href({ ...q, page })} sizeHref={(n) => href({ ...q, per: n, page: 1 })} label="Title pages" />;
  const chips = q.q ? [{ label: `Name: ${q.q}`, href: here({ q: undefined }) }] : [];
  const empty = !catalog ? <Unreadable />
    : q.q ? <NoMatches noun="titles" chips={chips} clearHref="/database/titles" />
    : <NoObservations>{noneListed("title")}</NoObservations>;

  return (
    <Container width="data">
      <article>
        <DataTitle inDatabase title="Titles" aside={strip} />
        {catalog && <ListStatus noun="title" all={all} confirmations={confirmations} />}
        <FilterBar
          label="Title filters"
          search={{ action: "/database/titles", value: q.q, placeholder: "Name or id", label: "Filter by name or id", keep }}
          controls={[]}
          active={q.q ? 1 : 0}
          clearHref="/database/titles"
        />
        {respelled && rows.length > 0 && <Respelled q={respelled} />}
        <div className="mt-2">
          <DataTable
            dense
            caption={listCaption("titles", rows, confirmations)}
            columns={columns}
            rows={shown}
            rowKey={(x) => String(x.titleId)}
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
