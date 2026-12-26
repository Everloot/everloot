import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ChainEntry } from "@kb/completion";
import { Container, DataTable, DataTitle, FilterBar, ResultStrip, stripBelow } from "@/components/ui";
import { chainHref, loadCatalog, type Listed } from "@/lib/completion-lists";
import { chainListFacts, levelRange } from "@/lib/chain-facts";
import { npcNames } from "@/lib/names";
import { loadWorldFacts } from "@/lib/rollup-compute";
import EntityLink from "@/components/EntityLink";
import { byRank, nameMatches, Respelled,
  confirmedColumn, DASH, idColumn, listCaption, listColumns, listMetadata, listQuery, ListStatus, NameCell, nameOrder, nextSort, NoMatches, noneListed, NoObservations, paged, phoneLine, sortRows, Unreadable, type ListQuery, type Search,
} from "../list-parts";
import { QUEST_CHAIN_SORT_KEYS } from "@/lib/database-filters";
import { questChainListHref as href } from "../list-hrefs";

const META = { title: "WoW Forever Quest Chain List", description: "Quest chains in WoW: Forever by quest count and quest line ID. From the game files; confirmed once three installs report each the same way.", path: "/database/quest-chains" };
export const dynamic = "force-dynamic";

const SORTS = QUEST_CHAIN_SORT_KEYS;
type Sort = (typeof SORTS)[number];
const DEFAULT_SORT = { key: "name" as Sort, desc: false };


export async function generateMetadata(props: { searchParams?: Promise<Search> }): Promise<Metadata> {
  const q = listQuery((await props.searchParams) ?? {}, SORTS);
  return listMetadata(META, Boolean(q) && !q!.q && !q!.sort && !q!.per, q?.page);
}

export default async function QuestChainListPage(props: { searchParams?: Promise<Search> }) {
  const q = listQuery((await props.searchParams) ?? {}, SORTS);
  if (!q) notFound();
  const catalog = await loadCatalog();
  const confirmations = catalog?.confirmations ?? false;
  const all = catalog?.chains ?? [];
  const text = q.q?.toLowerCase();
  const id = text && /^#?\d+$/.test(text) ? Number(text.replace("#", "")) : null;
  const { ranked, respelled } = nameMatches(all, text, id, (x) => x.name);
  const matched = all.filter((x) => !text || (id !== null ? x.questLineId === id : ranked!.has(x)));
  const sort = q.sort ?? DEFAULT_SORT;
  const rows = byRank(sortRows(matched, (x) => (sort.key === "name" ? nameOrder(x.name) : sort.key === "quests" ? x.questIds.length : x.questLineId), sort.desc, (x) => x.questLineId), ranked, Boolean(q.sort));
  const { shown, pages, per } = paged(rows, q);
  const here = (over: Partial<ListQuery<Sort>>) => href({ ...q, page: 1, ...over });

  // A chain cut at 80 quests has more than it lists.
  const count = (x: ChainEntry) => (x.truncated ? `${x.questIds.length}+` : x.questIds.length);
  // The agreed levels and start NPC of every chain (lib/chain-facts.ts), so that a column no chain fills stays out on
  // every page alike; blank where three installs do not agree.
  const world = all.length ? await loadWorldFacts() : null;
  const known = chainListFacts(all, world);
  const npcs = world && !world.unreachable ? npcNames(world) : new Map<number, string>();
  const levelsOf = (x: ChainEntry) => { const l = known.get(x.questLineId)?.levels; return l ? levelRange(l) : null; };
  const startOf = (x: ChainEntry) => known.get(x.questLineId)?.startNpcId ?? null;
  const columns = listColumns<Listed<ChainEntry>>([
    { key: "name", header: "Name", sortable: true, cell: (x) => <NameCell linked href={chainHref(x.questLineId, x.name)}>{x.name}</NameCell> },
    { key: "quests", header: "Quests", numeric: true, sortable: true, cell: count, value: count, phone: (x) => `${count(x)} ${count(x) === 1 ? "quest" : "quests"}` },
    { key: "levels", header: "Levels", numeric: true, cell: (x) => levelsOf(x) ?? DASH, value: levelsOf, phone: (x) => (levelsOf(x) ? `Level ${levelsOf(x)}` : null) },
    { key: "start", header: "Start", value: startOf, cell: (x) => { const id = startOf(x); return id === null ? DASH : <EntityLink kind="npc" id={id} name={npcs.get(id)} />; },
      phone: (x) => { const name = npcs.get(startOf(x) ?? 0); return name ? `Starts at ${name}` : null; } },
    confirmedColumn(confirmations),
    idColumn((x) => x.questLineId),
  ], all);
  const keep = Object.fromEntries(new URLSearchParams(href({ ...q, q: undefined, page: 1 }).split("?")[1] ?? ""));
  const strip = <ResultStrip total={rows.length} noun={rows.length === 1 ? "quest chain" : "quest chains"} page={q.page} perPage={per} href={(page) => href({ ...q, page })} sizeHref={(n) => href({ ...q, per: n, page: 1 })} label="Quest chain pages" />;
  const chips = q.q ? [{ label: `Name: ${q.q}`, href: here({ q: undefined }) }] : [];
  const empty = !catalog ? <Unreadable />
    : q.q ? <NoMatches noun="quest chains" chips={chips} clearHref="/database/quest-chains" />
    : <NoObservations>{noneListed("quest chain")}</NoObservations>;

  return (
    <Container width="data">
      <article>
        <DataTitle inDatabase title="Quest chains" aside={strip} />
        {catalog && <ListStatus noun="quest chain" all={all} confirmations={confirmations} />}
        <FilterBar
          label="Quest chain filters"
          search={{ action: "/database/quest-chains", value: q.q, placeholder: "Name or id", label: "Filter by name or id", keep }}
          controls={[]}
          active={q.q ? 1 : 0}
          clearHref="/database/quest-chains"
        />
        {respelled && rows.length > 0 && <Respelled q={respelled} />}
        <div className="mt-2">
          <DataTable
            dense
            caption={listCaption("quest chains", rows, confirmations)}
            columns={columns}
            rows={shown}
            rowKey={(x) => String(x.questLineId)}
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
