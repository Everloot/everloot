import type { Metadata } from "next";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import type { QuestSide } from "@kb/world-pages";
import { GAME_NAME_TITLE } from "@/components/EntityRelations";
import GameIcon from "@/components/game/GameIcon";
import { Container, DataTable, DataTitle, filledColumns, FilterBar, ResultStrip, type FilterControl, type SparseColumn, stripBelow } from "@/components/ui";
import { loadItemTips, loadQuestNames, loadSiteAssets } from "@/lib/game-assets";
import { CLIENT_LAYER } from "@kb/client-layer-file";
import { shownItemName } from "@/lib/items";
import { npcNames } from "@/lib/names";
import { PAGE_SIZES } from "@/lib/page-size";
import { loadWorldFacts } from "@/lib/rollup-compute";
import { loadShownNames } from "@/lib/shown-item-names";
import { bareQuestRow, publicQuests, questTypeLabel, SIDE_LABEL, SIDE_TONE, type QuestRow } from "@/lib/world-lists";
import { LINK } from "../entity";
import { byRank, countBy, facetRows, FilterChips, nameMatches, Respelled, unrecordedNote,
  COUNTED_LEVEL_BRACKETS, flag, listHref, listMetadata, listQuery, NameCell, nextSort, NoMatches, NoObservations, paged, pageParams, range, rangeParam, sortRows, Unreadable,
  type ListQuery, type Search,
} from "../list-parts";

const META = { title: "WoW Forever Quest Lookup", description: "Look up a WoW: Forever quest by id. Title, level, giver, turn-in and rewards become public after three installs agree on them.", path: "/database/quests" };
export const dynamic = "force-dynamic";

const SORTS = ["name", "level", "category", "side", "group", "giver", "turnin", "rewards", "id"] as const;
type Sort = (typeof SORTS)[number];
// Lowest level first: the quests players agree on a level for lead, the ones with none (test and unreleased ids among
// them) follow in id order. The ID sort stays a header.
const DEFAULT_SORT = { key: "level" as Sort, desc: false };

const SIDES: Record<string, QuestSide> = { alliance: "alliance", horde: "horde", both: "both" };

interface QuestQuery extends ListQuery<Sort> { level?: { min: number; max: number }; rewards?: boolean; category?: string; side?: string }

/** The quest list's filters from the URL: `q`, `level=10-20`, `rewards=1`, `category=Elwynn Forest`, `side=alliance|horde|both`. */
function questQuery(search: Search): QuestQuery | null {
  const base = listQuery(search, SORTS);
  const level = range(search, "level"), rewards = flag(search, "rewards");
  const category = typeof search.category === "string" && search.category.trim() ? search.category.trim().slice(0, 60) : undefined;
  const side = typeof search.side === "string" ? search.side : undefined;
  if (!base || level === null || rewards === null) return null;
  if (side !== undefined && !SIDES[side]) return null;
  return { ...base, ...(level ? { level } : {}), ...(rewards ? { rewards } : {}), ...(category ? { category } : {}), ...(side ? { side } : {}) };
}

const href = (q: Partial<QuestQuery>) => listHref("/database/quests", [
  ["q", q.q], ["level", rangeParam(q.level)], ["rewards", q.rewards ? "1" : undefined], ["category", q.category], ["side", q.side], ...pageParams(q),
]);
const filters = (q: QuestQuery) => Number(Boolean(q.q)) + Number(Boolean(q.level)) + Number(Boolean(q.rewards)) + Number(Boolean(q.category)) + Number(Boolean(q.side));

export async function generateMetadata(props: { searchParams?: Promise<Search> }): Promise<Metadata> {
  const q = questQuery((await props.searchParams) ?? {});
  return listMetadata(META, Boolean(q) && filters(q!) === 0 && !q!.sort && !q!.per, q?.page);
}

export default async function QuestListPage(props: { searchParams?: Promise<Search> }) {
  const q = questQuery((await props.searchParams) ?? {});
  if (!q) notFound();
  const facts = await loadWorldFacts();
  const reported = facts.unreachable ? [] : publicQuests(facts);
  const npcs = facts.unreachable ? new Map<number, string>() : npcNames(facts);
  // A title players agree on; else the Warcraft Wiki's, for a quest the game files list (docs/DATA_POLICY.md).
  const wikiTitles = await loadQuestNames(CLIENT_LAYER.build.version);
  // Every quest a page can title is listed, as the item lists do: the ones players have not reported read "—".
  const known = new Set(reported.map((x) => x.questId));
  const all = [...reported, ...[...(wikiTitles?.names.keys() ?? [])].filter((n) => !known.has(n)).map(bareQuestRow)];
  const titleOf = (x: QuestRow) => x.title ?? wikiTitles?.names.get(x.questId)?.name ?? null;
  const text = q.q?.toLowerCase();
  const id = text && /^#?\d+$/.test(text) ? Number(text.replace("#", "")) : null;
  const { ranked, respelled } = nameMatches(all, text, id, titleOf);
  const inLevel = (x: QuestRow, r: { min: number; max: number }) => x.level !== null && x.level >= r.min && x.level <= r.max;
  // Each menu counts what the list would hold with every other filter on (facetRows), so no choice empties the list.
  const { matched, without } = facetRows(all, {
    q: text ? (x: QuestRow) => (id !== null ? x.questId === id : ranked!.has(x)) : null,
    level: q.level ? (x: QuestRow) => inLevel(x, q.level!) : null,
    rewards: q.rewards ? (x: QuestRow) => x.rewards.length > 0 : null,
    category: q.category ? (x: QuestRow) => x.category === q.category : null,
    side: q.side ? (x: QuestRow) => x.side === SIDES[q.side!] : null,
  });
  const sort = q.sort ?? DEFAULT_SORT;
  const npcKey = (n: number | null) => (n === null ? null : npcs.get(n)?.toLowerCase() ?? `~${String(n).padStart(9, "0")}`);
  const key = (x: QuestRow): string | number | null => sort.key === "name" ? titleOf(x)?.toLowerCase() ?? null : sort.key === "level" ? x.level
    : sort.key === "category" ? x.category?.toLowerCase() ?? null : sort.key === "side" ? x.side : sort.key === "group" ? x.suggestedGroup
    : sort.key === "giver" ? npcKey(x.giverNpcId) : sort.key === "turnin" ? npcKey(x.turnInNpcId) : sort.key === "rewards" ? x.rewards.length : x.questId;
  const rows = byRank(sortRows(matched, key, sort.desc, (x) => x.questId), ranked, Boolean(q.sort));
  const { shown, pages, per } = paged(rows, q);
  const here = (over: Partial<QuestQuery>) => href({ ...q, page: 1, ...over });

  // Reward icons and names under the item lists' rule: art only for items players reported or the wiki names.
  const rewardIds = [...new Set(shown.flatMap((x) => x.rewards))];
  const shownNames = rewardIds.length ? await loadShownNames() : null;
  const withArt = shownNames ? rewardIds.filter(shownNames.showsTip) : [];
  const tips = await loadItemTips(withArt.length ? await loadSiteAssets() : null, withArt);
  const itemName = (rid: number) => (shownNames ? shownItemName(rid, shownNames.agreed, shownNames.matched?.names, tips.get(rid))?.name : undefined) ?? `Item ${rid}`;

  const dash = <span className="text-muted">—</span>;
  const npc = (n: number | null) => (n === null ? dash : <Link prefetch={false} href={`/database/npcs/${n}`} className={LINK}>{npcs.get(n) ?? `NPC ${n}`}</Link>);
  const columns: SparseColumn<QuestRow>[] = [
    { key: "name", header: "Name", sortable: true, cell: (x) => {
      const title = titleOf(x);
      const wiki = !x.title && title;
      // Where a title comes from is in the link's hover card (and words for a screen reader), never a printed label.
      // The screen reader words follow the link, so its text is the title alone.
      return (
        <NameCell href={`/database/quests/${x.questId}`} tone={title ? "text-tip-yellow" : undefined} after={wiki && <span className="sr-only"> ({GAME_NAME_TITLE.wiki.toLowerCase()})</span>}>
          {title ?? `Quest ${x.questId}`}
        </NameCell>
      );
    } },
    { key: "level", header: "Level", numeric: true, sortable: true, cell: (x) => x.level ?? dash, blank: (x) => x.level === null },
    { key: "side", header: "Side", sortable: true, cell: (x) => (x.side ? <span className={SIDE_TONE[x.side]}>{SIDE_LABEL[x.side]}</span> : dash), blank: (x) => !x.side },
    { key: "category", header: "Category", sortable: true, cell: (x) => x.category ?? dash, blank: (x) => x.category === null },
    { key: "group", header: "Group", sortable: true, cell: (x) => questTypeLabel(x) || dash, blank: (x) => !questTypeLabel(x) },
    { key: "giver", header: "Giver", sortable: true, cell: (x) => npc(x.giverNpcId), blank: (x) => x.giverNpcId === null },
    { key: "turnin", header: "Turn-in", sortable: true, cell: (x) => npc(x.turnInNpcId), blank: (x) => x.turnInNpcId === null },
    {
      key: "rewards", header: "Rewards", sortable: true, blank: (x) => x.rewards.length === 0, cell: (x) => x.rewards.length === 0 ? dash : (
        <span className="flex flex-wrap items-center gap-1">
          {x.rewards.map((rid) => {
            const icon = tips.get(rid)?.icon;
            return icon
              ? <Link prefetch={false} key={rid} href={`/database/items/${rid}`} aria-label={itemName(rid)}><GameIcon src={icon} size={24} /></Link>
              // A name with no icon wears its quality colour where the tooltip facts give one.
              : <Link prefetch={false} key={rid} href={`/database/items/${rid}`} className={`${LINK} mr-2`} style={tips.get(rid) ? { color: tips.get(rid)!.color } : undefined}>{itemName(rid)}</Link>;
          })}
        </span>
      ),
    },
    { key: "id", header: "ID", numeric: true, sortable: true, cell: (x) => <span className="text-muted">{x.questId}</span> },
  ];

  const anyRewards = all.some((x) => x.rewards.length > 0);
  const categories = [...new Set(all.map((x) => x.category).filter((c): c is string => c !== null))].sort((a, b) => a.localeCompare(b));
  const inCategory = countBy(without.category, (x) => x.category), onSide = countBy(without.side, (x) => x.side);
  const controls: FilterControl[] = [
    {
      type: "menu", key: "level", label: "Level",
      options: [{ label: "Any level", href: here({ level: undefined }), on: !q.level, reset: true }, ...COUNTED_LEVEL_BRACKETS.map((b) => ({
        label: b.label, href: here({ level: b }), on: q.level?.min === b.min && q.level?.max === b.max, count: without.level.filter((x) => inLevel(x, b)).length,
      }))],
      // The rows no option holds, so the options adding to less than the list says why.
      note: unrecordedNote(without.level, (x) => x.level !== null),
    },
    {
      type: "menu", key: "category", label: "Category",
      options: [{ label: "Any category", href: here({ category: undefined }), on: !q.category, reset: true }, ...categories.map((c) => ({
        label: c, href: here({ category: c }), on: q.category === c, count: inCategory.get(c) ?? 0,
      }))],
      note: unrecordedNote(without.category, (x) => x.category !== null),
    },
    {
      type: "menu", key: "side", label: "Side",
      options: [{ label: "Any side", href: here({ side: undefined }), on: !q.side, reset: true }, ...Object.entries(SIDES).map(([k, s]) => ({
        label: SIDE_LABEL[s], href: here({ side: k }), on: q.side === k, count: onSide.get(s) ?? 0,
      }))],
      note: unrecordedNote(without.side, (x) => x.side !== null),
    },
    // Offered once some quest has agreed rewards (3 installs report the same item); until then it could only empty the list.
    ...(anyRewards || q.rewards ? [{ type: "toggle" as const, key: "rewards", label: "Has rewards", href: here({ rewards: q.rewards ? undefined : true }), on: Boolean(q.rewards) }] : []),
  ];
  const keep = Object.fromEntries(new URLSearchParams(href({ ...q, q: undefined, page: 1 }).split("?")[1] ?? ""));
  const noun = rows.length === 1 ? "quest" : "quests";
  const strip = <ResultStrip total={rows.length} noun={noun} page={q.page} perPage={per} href={(page) => href({ ...q, page })} sizeHref={(n) => href({ ...q, per: n, page: 1 })} label="Quest pages" />;
  const chips = [
    ...(q.q ? [{ label: `Name: ${q.q}`, href: here({ q: undefined }) }] : []),
    ...(q.level ? [{ label: `Level ${rangeParam(q.level)}`, href: here({ level: undefined }) }] : []),
    ...(q.category ? [{ label: q.category, href: here({ category: undefined }) }] : []),
    ...(q.side ? [{ label: SIDE_LABEL[SIDES[q.side]!], href: here({ side: undefined }) }] : []),
    ...(q.rewards ? [{ label: "Has rewards", href: here({ rewards: undefined }) }] : []),
  ];
  const empty = facts.unreachable ? <Unreadable />
    : filters(q) > 0 ? <>
        <NoMatches noun="quests" chips={chips} clearHref="/database/quests" />
        {q.rewards && !anyRewards && <p className="pb-4 text-cell text-fg-2">No quest has agreed rewards yet: a reward shows once 3 installs report the same item.</p>}
        {id !== null && <p className="pb-4 text-cell"><Link prefetch={false} href={`/database/quests/${id}`} className={LINK}>Open quest {id}</Link></p>}
      </>
    : <NoObservations>No quest has agreed facts yet; each shows here once 3 installs report it.</NoObservations>;

  return (
    <Container width="data">
      <article>
        {/* What the total holds: the hub counts the confirmed quests, the list adds the ones the files list with a wiki title. */}
        <DataTitle
          title="Quests"
          meta={facts.unreachable ? undefined : `${reported.length.toLocaleString("en-US")} confirmed by players · ${(all.length - reported.length).toLocaleString("en-US")} from game files and the Warcraft Wiki`}
          aside={rows.length > 0 && <div className="hidden sm:block">{strip}</div>}
        />
        <FilterBar
          label="Quest filters"
          search={{ action: "/database/quests", value: q.q, placeholder: "Quest name or ID", label: "Filter by name or id", keep, visibleOnMobile: true, submitLabel: "Search" }}
          controls={controls}
          active={filters(q)}
          clearHref="/database/quests"
        />
        {rows.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-2 sm:hidden">
          <p className="text-meta tabular-nums text-muted">{rows.length.toLocaleString("en-US")} {noun}</p>
          {chips.length > 0 && <div role="group" aria-label="Active quest filters" className="flex min-w-0 flex-wrap gap-2"><FilterChips chips={chips} /></div>}
        </div>}
        {/* With nothing to list at all, the one line says so without a row of column headers over it. */}
        {respelled && rows.length > 0 && <Respelled q={respelled} />}
        <div className="mt-2">{all.length === 0 ? empty : (
          <DataTable
            dense
            caption={`Quests: ${rows.length}`}
            // A column no quest in the result has a value for (before players report any) is left out.
            columns={filledColumns(columns, rows)}
            rows={shown}
            rowKey={(x) => String(x.questId)}
            sort={{ key: sort.key, direction: sort.desc ? "desc" : "asc" }}
            sortHref={(k, dir) => here({ sort: nextSort(k, dir, DEFAULT_SORT) })}
            meta={(x) => [x.side && SIDE_LABEL[x.side], x.level !== null && `Level ${x.level}`, x.category, x.giverNpcId !== null && `From ${npcs.get(x.giverNpcId) ?? `NPC ${x.giverNpcId}`}`, x.rewards.length > 0 && `${x.rewards.length} reward${x.rewards.length === 1 ? "" : "s"}`, `ID ${x.questId}`].filter(Boolean).join(" · ")}
            empty={empty}
          />
        )}</div>
        {rows.length > PAGE_SIZES[0] && <div className={`mt-2 ${pages === 1 ? "sm:hidden" : ""}`}>{stripBelow(strip)}</div>}
      </article>
    </Container>
  );
}
