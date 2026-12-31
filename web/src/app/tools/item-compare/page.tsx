import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ITEM_FACTS } from "@everloot/protocol";
import type { ItemFactName, ItemFactState } from "@kb/item-facts";
import { categoryOf } from "@kb/item-taxonomy";
import { edgesFrom } from "@kb/edges";
import { Container, PageHeader, SectionHeading } from "@/components/ui";
import { NAMES_UNREAD, SuggestField } from "@/components/ui/SearchBar";
import { QUALITY_TEXT, qualityOf } from "@/components/ui/quality";
import EntityLink from "@/components/EntityLink";
import Link from "@/components/Link";
import { GameCard } from "@/components/game/GameCard";
import { trailFor } from "@/lib/breadcrumbs";
import { pageMetadata } from "@/lib/seo";
import { loadShownNames, type ShownNames } from "@/lib/shown-item-names";
import { loadEdges } from "@/lib/edges";
import { loadItemSeen } from "@/lib/item-seen";
import { loadItemTips, loadSiteAssets, readItemLevels, type ItemTip } from "@/lib/game-assets";
import { loadReportedItemFacts } from "@/lib/rollup-compute";
import { CLIENT_TAXONOMY, shownItemName } from "@/lib/items";
import { FACT_WORD, withReported } from "@/lib/item-names";
import { itemTooltip } from "@/lib/item-tooltip";
import { itemText } from "@/lib/item-text";
import { loadPickNames, pickItem, type PickedItem } from "@/lib/pick-item";
import type { SearchShown } from "@/lib/shown-search-names";
import { unknownItem } from "@/app/database/unknown";
import CompareTable, { type CompareChange, type CompareRow, type CompareValue } from "./compare-table";
import { GearAcquisition } from "./gear-acquisition";
import { gearAlternatives, GearPicker } from "./gear-finder";

// The items live in the query string, so the page is rendered for each request.
export const dynamic = "force-dynamic";

const PATH = "/tools/item-compare";
const HEADING = "Compare items";
const lede = "Compare two items by level, slot, tooltip and stats reported by players.";
const ITEM_LEVEL = "Item Level ";
/** Two cloth headpieces the example link compares, offered only while the site shows both names and tooltips. */
const EXAMPLE = [22267, 18727] as const;

export const metadata: Metadata = pageMetadata({ title: "WoW Forever Item Compare", description: lede, path: PATH });

type Search = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
const idOf = (v: string) => (/^[1-9]\d{0,8}$/.test(v) ? Number(v) : null);

/** A number players' tooltips showed; fewer than 3 `reporters` is unconfirmed and says so wherever it is drawn. */
interface Stat { value: number; build: string; reporters: number }

/** One side of the comparison, read under the item page's rules: nothing the page would hold back is read or kept. */
interface Side {
  id: number;
  /** No upload or game file names the id: the item page is a 404. */
  missing: boolean;
  name: string;
  itemLevel: string | null;
  slot: string | null;
  card: ReturnType<typeof itemTooltip> | null;
  /** The numbers the tooltip shows, by fact, so the table never disagrees with it; empty when it may not be shown. */
  stats: Map<ItemFactName, Stat>;
  /** Facts installs disagree on: no number is shown. */
  contested: Set<ItemFactName>;
}

async function loadPair(a: number, b: number, shown: ShownNames | null): Promise<[Side, Side]> {
  const [{ facts, agreed, matched, showsTip }, edges, seen] = await Promise.all([shown ?? loadShownNames(), loadEdges(), loadItemSeen()]);
  // The game file tooltip, its item level and slot, and players' numbers only where the item page shows the tooltip:
  // any id can be typed into the URL, and an item found only in the files may be unreleased (docs/DATA_POLICY.md).
  const all = [...edges.observed, ...edges.client];
  const known = (id: number) => !unknownItem(id, facts, edgesFrom(all, "item", id), seen);
  const visible = [...new Set([a, b])].filter((id) => known(id) && showsTip(id));
  const tips = visible.length ? await loadItemTips(await loadSiteAssets(), visible) : new Map<number, ItemTip>();
  const side = async (id: number): Promise<Side> => {
    const name = shownItemName(id, agreed, matched?.names)?.name ?? `Item ${id}`;
    const base: Side = { id, missing: !known(id), name, itemLevel: null, slot: null, card: null, stats: new Map(), contested: new Set() };
    const filesTip = tips.get(id);
    if (!filesTip) return base;
    const reported = await loadReportedItemFacts(id);
    const state: ItemFactState = reported.unreachable ? { shown: [], contested: [] } : reported;
    const tip = withReported(filesTip, state);
    const category = categoryOf(CLIENT_TAXONOMY, id);
    return {
      ...base,
      itemLevel: filesTip.lines.find((l) => l.startsWith(ITEM_LEVEL))?.slice(ITEM_LEVEL.length) || null,
      slot: category?.slot?.name ?? null,
      card: itemTooltip({ id, tip, name: shownItemName(id, agreed, matched?.names, tip), category, namesQuality: matched?.names.get(id)?.quality }),
      stats: new Map([...state.shown, ...(state.unconfirmed ?? [])].map((f) => [f.fact, { value: f.value, build: f.build, reporters: f.reporters }])),
      contested: new Set(state.contested),
    };
  };
  return Promise.all([side(a), side(b)]);
}

const number = (fact: ItemFactName, n: number) => (fact === "damage_per_second" ? n.toFixed(1) : n);
const seenBy = (n: number) => `unconfirmed, seen by ${n} ${n === 1 ? "player" : "players"}`;

/** B minus A with its sign, as a plain number: no weighting, no score. */
function difference(a: number, b: number, decimals = 0): CompareChange {
  const text = Math.abs(b - a).toFixed(decimals);
  if (Number(text) === 0) return { text: "0", better: null };
  return { text: `${b > a ? "+" : "-"}${text}`, better: b > a };
}

function statRow(fact: ItemFactName, a: Side, b: Side): CompareRow {
  const x = a.stats.get(fact), y = b.stats.get(fact);
  const shown = (v: Stat | undefined): CompareValue | null => v ? { text: number(fact, v.value), note: v.reporters < 3 ? seenBy(v.reporters) : undefined } : null;
  let change: CompareChange | null = null;
  if (x && y) {
    change = x.build === y.build ? difference(x.value, y.value, fact === "damage_per_second" ? 1 : 0) : { text: "Different builds", better: null };
    // A difference is only as good as the weaker of its two numbers: said in words, and left without a colour.
    if (x.build === y.build && Math.min(x.reporters, y.reporters) < 3) change = { ...change, better: null, note: "unconfirmed" };
  }
  return { key: fact, label: FACT_WORD[fact].replace(/^\w/, (c) => c.toUpperCase()), a: shown(x), b: shown(y), change };
}

function rows(a: Side, b: Side): CompareRow[] {
  const facts = ITEM_FACTS.filter((f) => a.stats.has(f) || b.stats.has(f) || a.contested.has(f) || b.contested.has(f));
  const plain = (v: string | null) => (v === null ? null : { text: v });
  const level = a.itemLevel && b.itemLevel ? difference(Number(a.itemLevel), Number(b.itemLevel)) : null;
  return [
    { key: "item-level", label: "Item level", a: plain(a.itemLevel), b: plain(b.itemLevel), change: level },
    { key: "slot", label: "Slot", a: plain(a.slot), b: plain(b.slot), change: null },
    ...facts.map((f) => statRow(f, a, b)),
  ];
}

const SIDES = { a: "Item A", b: "Item B" } as const;
type SideKey = keyof typeof SIDES;

function Picker({ values }: { values: Record<SideKey, string> }) {
  const field = "min-h-11 w-full min-w-0 scroll-mt-32 rounded-control border border-edge bg-canvas px-3 text-base text-fg placeholder:text-muted focus:border-accent";
  return <form action={PATH} method="get" className="mb-6 grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:gap-2">
    {(["a", "b"] as const).map((side) => (
      // Keyed by what it was drawn with, so picking from the list below the form changes the field too.
      <SuggestField key={`${side}-${values[side]}`} id={`compare-${side}`} name={side} label={`${SIDES[side]} (name or item ID)`} labelClassName="mb-1 block text-sm text-fg"
        placeholder="Type an item name" defaultValue={values[side]} scope="item" pick required className={field} />
    ))}
    <button type="submit" className="btn min-h-11">Compare</button>
  </form>;
}

/** What one side still needs before the two can be compared, with a way back to its field; nothing once an item is picked. */
function SideNote({ side, picked, href }: { side: SideKey; picked: PickedItem; href: (id: number) => string }) {
  if (picked.state === "empty" || picked.state === "item") return null;
  const field = <a href={`#compare-${side}`} className="lnk inline-flex min-h-11 items-center sm:min-h-0">{SIDES[side]}</a>;
  if (picked.state !== "choose") {
    return <p className="break-words text-fg-2">{field}: {picked.state === "unread" ? NAMES_UNREAD : `No item found for “${picked.text}”. Try another name or an item ID.`}</p>;
  }
  return <section aria-labelledby={`pick-${side}`} className="space-y-2">
    <h2 id={`pick-${side}`} className="break-words text-base text-fg">{`Pick ${SIDES[side].replace("Item", "item")} for “${picked.text}”`}</h2>
    <ul role="list" className="flex flex-wrap gap-2">
      {picked.choices.map((c) => <li key={c.id} className="min-w-0">
        <Link href={href(c.id)} className="inline-flex min-h-11 items-center gap-2 rounded-control border border-line bg-canvas px-3 text-sm hover:border-edge">
          <span className={`min-w-0 break-words ${typeof c.quality === "number" && c.quality <= 5 ? QUALITY_TEXT[qualityOf(c.quality)] : "text-fg"}`}>{c.label}</span>
          <span className="shrink-0 text-muted">{`Item ${c.id}`}</span>
        </Link>
      </li>)}
    </ul>
  </section>;
}

function Example({ names }: { names: SearchShown | null }) {
  const [a, b] = EXAMPLE.map((id) => (names?.showsTip(id) ? names.names.items.get(id) : undefined));
  if (!a || !b) return null;
  return <p className="text-fg-2">Example: <Link href={`${PATH}?a=${EXAMPLE[0]}&b=${EXAMPLE[1]}`} className="lnk">{`compare ${a} with ${b}`}</Link></p>;
}

function Heading({ side, label }: { side: Side; label: string }) {
  return <span className="inline-flex flex-col">
    <span className="text-meta text-fg-2">{label}</span>
    {side.missing ? <span>{`No item ${side.id}`}</span> : <EntityLink kind="item" id={side.id} name={side.name} />}
  </span>;
}

export default async function ItemComparePage(props: { searchParams: Promise<Search> }) {
  const s = await props.searchParams;
  const rawA = first(s.a), rawB = first(s.b);
  const pilot = first(s.mode) === "mage-head";
  const names = pilot ? null : await loadPickNames();
  const pickedA = await pickItem(pilot ? "" : rawA, names), pickedB = await pickItem(pilot ? "" : rawB, names);
  const idFrom = (raw: string, picked: PickedItem) => (pilot ? idOf(raw) : picked.state === "item" ? picked.id : null);
  const ia = idFrom(rawA, pickedA), ib = idFrom(rawB, pickedB);
  /** This page with these two sides, each an ID or the text still to be settled, on the same realm. */
  const pairHref = (a: string, b: string) => `${PATH}?${new URLSearchParams(Object.entries({ a, b, realm: first(s.realm), house: first(s.house) }).filter(([, v]) => v))}`;
  // A comparison keeps its short address, by ID, whatever was typed: an item's name can change, its ID cannot.
  if (!pilot && ia !== null && ib !== null && (rawA !== String(ia) || rawB !== String(ib))) redirect(pairHref(String(ia), String(ib)));
  const shown = ia !== null && (pilot || ib !== null) ? await loadShownNames() : null;
  const gear = pilot && shown && ia !== null
    ? await gearAlternatives("mage", "head", ia, ib, first(s.q).slice(0, 60), shown, async (ids) => readItemLevels(await loadSiteAssets(), ids))
    : null;
  const compareB = pilot ? gear?.chosen?.id ?? null : ib;
  const fieldText = (raw: string, picked: PickedItem) => (picked.state === "item" ? itemText(picked.id, picked.name) : raw);
  const [a, b] = ia !== null && compareB !== null ? await loadPair(ia, compareB, shown) : [null, null];
  const trail = trailFor(PATH)!;

  return (
    <Container width="data">
      <PageHeader trail={trail} title={HEADING} lede={lede} />
      {pilot ? <>
        {gear
          ? <GearPicker gear={gear} search={s} />
          : <p className="text-sm text-fg-2">This headpiece is unavailable for the Mage pilot. <Link href={ia === null ? PATH : `${PATH}?a=${ia}`} className="underline">Open item compare</Link></p>}
        {gear && rawB && !gear.chosen && <p className="text-sm text-fg-2">{gear.chosenUnread
          ? "The requirements of the picked item could not be read. Try again later." : "Choose an eligible Mage headpiece from the results."}</p>}
      </> : <>
        <Picker values={{ a: fieldText(rawA, pickedA), b: fieldText(rawB, pickedB) }} />
        {(!a || !b) && <div className="space-y-4">
          {(pickedA.state !== "item" || pickedB.state !== "item") && <div role="status" className="space-y-4">
            <SideNote side="a" picked={pickedA} href={(id) => pairHref(String(id), ib === null ? rawB : String(ib))} />
            <SideNote side="b" picked={pickedB} href={(id) => pairHref(ia === null ? rawA : String(ia), String(id))} />
          </div>}
          {!rawA && !rawB && <Example names={names} />}
          <p className="text-meta"><Link href="/database/items" className="lnk">Browse the item list</Link></p>
        </div>}
      </>}
      {a && b && <div className="space-y-8">
        <CompareTable
          caption={`${a.name} compared with ${b.name}`}
          a={<Heading side={a} label={pilot ? "Equipped" : "A"} />}
          b={<Heading side={b} label={pilot ? "Alternative" : "B"} />}
          change={pilot ? "Change" : "B - A"}
          rows={rows(a, b)}
        />
        <p className="text-meta text-fg-2">A stat is confirmed once 3 installs agree on it; until then it is marked unconfirmed. Differences use values from the same game build. The tooltips show the remaining item stats.</p>
        <section aria-labelledby="compare-tooltips" className="space-y-3">
          <SectionHeading id="compare-tooltips">Tooltips</SectionHeading>
          <div className="grid gap-4 sm:grid-cols-[repeat(2,minmax(0,theme(maxWidth.tip)))]">
            {[a, b].map((side, i) => <div key={i} className="grid content-start gap-2 sm:row-span-2 sm:grid-rows-subgrid">
              <Heading side={side} label={pilot ? (i === 0 ? "Equipped" : "Alternative") : (i === 0 ? "A" : "B")} />
              {side.card
                ? <GameCard card={side.card.card} links={side.card.links} label={`${side.card.card.title}, from the game files`} />
                : <p className="text-meta text-fg-2">{side.missing ? "No upload or game file names this ID." : "No tooltip to show yet: nobody has reported this item."}</p>}
            </div>)}
          </div>
        </section>
        {shown && !b.missing && shown.showsTip(b.id) && a.id !== b.id && (
          <GearAcquisition itemId={b.id} facts={shown.facts}
            search={{ mode: pilot ? "mage-head" : undefined, a: String(a.id), b: String(b.id), q: gear?.query || undefined, realm: s.realm, house: s.house }} />
        )}
      </div>}
    </Container>
  );
}
