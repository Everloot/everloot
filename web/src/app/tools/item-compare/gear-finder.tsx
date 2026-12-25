import { filterItems, type ItemRow } from "@kb/item-taxonomy";
import Link from "@/components/Link";
import EntityLink from "@/components/EntityLink";
import { SectionHeading } from "@/components/ui";
import { CLIENT_CLASS_GEAR } from "@/data/game-data/client-class-gear";
import { classUse } from "@/lib/class-gear";
import { classLabel, type ClassSlug } from "@/lib/class-context";
import { CLIENT_TAXONOMY, listItems } from "@/lib/items";
import type { ShownNames } from "@/lib/shown-item-names";
import Icon from "@/components/ui/Icon";
import { houseSlug } from "@/lib/auction-house";
import { realmHouseHref, realmHouseParams } from "@/app/tools/auctions/RealmHousePicker";
import { GEAR_SLOTS, type GearSlot } from "./gear-slots";

const PATH = "/tools/item-compare";
const MODE = "mage-head";
const LIMIT = 8;

// Built once per class and slot: the rows the files say that class can use at level 60.
const usable = new Map<string, ItemRow[]>();
function usableRows(cls: ClassSlug, slot: GearSlot): ItemRow[] {
  const key = `${cls}:${slot}`;
  let rows = usable.get(key);
  if (!rows) {
    const use = classUse(CLIENT_CLASS_GEAR, cls, 60);
    rows = filterItems(CLIENT_TAXONOMY, { slot }).filter((row) => use(row) === "yes");
    usable.set(key, rows);
  }
  return rows;
}

/** `level` is the game files' item level and `quality` their quality number; null for one they do not give. */
export type Candidate = { id: number; name: string; level: number | null; quality: number | null };
export type Gear = {
  cls: ClassSlug; slot: GearSlot; worn: { id: number; name: string }; candidates: Candidate[]; chosen: Candidate | undefined; query: string;
  /** How many matching items may be missing from the list because their requirements could not be read: none, some or all. */
  unread: "none" | "some" | "all";
  /** True when the asked-for item is one of those, so it is not said to be unsuitable. */
  chosenUnread: boolean;
};

export async function gearAlternatives(
  cls: ClassSlug, slot: GearSlot, wornId: number, candidateId: number | null, query: string, names: ShownNames,
  loadLevels: (ids: readonly number[]) => Promise<{ levels: ReadonlyMap<number, { required: number; level?: number }>; unread: ReadonlySet<number> }>,
  // Only the Armory route supplies this, from its visible stored character's equipped item in that slot.
  armoryWornName?: string,
): Promise<Gear | null> {
  const rows = usableRows(cls, slot);
  const name = (id: number) => names.agreed.get(id) ?? names.matched?.names.get(id)?.name;
  const wornName = armoryWornName ?? name(wornId);
  if (!wornName) return null;
  if (armoryWornName === undefined && (!names.showsTip(wornId) || !rows.some(([id]) => id === wornId))) return null;

  const publicRows = rows.filter(([id]) => id !== wornId && names.showsTip(id) && name(id));
  // Default to items with reported loot when the player hasn't yet searched for a name.
  const seen = new Set(names.facts.rates.filter((r) => r.public && r.drops > 0).map((r) => r.itemId));
  const available = listItems(publicRows, { q: query || undefined, page: 1 }, { name, seen })
    .slice(0, LIMIT * 3);
  const ids = available.map(([id]) => id);
  const selectedId = candidateId !== null && publicRows.some(([id]) => id === candidateId) ? candidateId : null;
  if (selectedId !== null) ids.push(selectedId);
  const read = ids.length ? await loadLevels([...new Set(ids)]) : null;
  const levels = read?.levels;
  const eligible = (id: number) => {
    const required = levels?.get(id)?.required;
    return required !== undefined && required <= 60;
  };
  const candidate = ([id, , , , quality]: ItemRow): Candidate => ({ id, name: name(id)!, level: levels?.get(id)?.level || null, quality });
  const candidates = available.filter(([id]) => eligible(id)).slice(0, LIMIT).map(candidate);
  // Only the rows a full list would have reached: an unread item after its last one changes nothing.
  const reached = candidates.length === LIMIT ? available.slice(0, available.findIndex(([id]) => id === candidates[LIMIT - 1].id)) : available;
  const missed = reached.filter(([id]) => read?.unread.has(id)).length;
  const chosenRow = selectedId !== null && eligible(selectedId) ? publicRows.find(([id]) => id === selectedId) : undefined;
  return {
    cls, slot, worn: { id: wornId, name: wornName }, candidates, chosen: chosenRow && candidate(chosenRow), query,
    unread: !missed ? "none" : missed === available.length ? "all" : "some",
    chosenUnread: selectedId !== null && !!read?.unread.has(selectedId),
  };
}

/** What to say about matching items whose requirements could not be read; null when every one was read. */
export function unreadText({ unread, candidates }: Pick<Gear, "unread" | "candidates">): string | null {
  if (unread === "none") return null;
  if (unread === "all") return "The item requirements could not be read, so nothing is listed. Try again later.";
  return candidates.length ? "Some matching items are not listed because their requirements could not be read. Try again later."
    : "The requirements of some matching items could not be read, so nothing is listed. Try again later.";
}

/** The item-compare page's own picker. The Armory lists the same candidates as rows (gear/candidates.tsx there). */
export function GearPicker({ gear, search }: {
  gear: Gear;
  search: Record<string, string | string[] | undefined>;
}) {
  const { cls, slot, worn, candidates, chosen, query } = gear;
  const context: Record<string, string> = { mode: MODE, a: String(worn.id) };
  const { realm, house } = realmHouseParams(search);
  const noun = GEAR_SLOTS[slot].noun;
  const missing = unreadText(gear);
  return <section aria-labelledby="gear-picker" className="mb-6 space-y-3">
    <SectionHeading id="gear-picker">Fire Mage headgear</SectionHeading>
    <p className="text-sm text-fg-2">
      Equipped <EntityLink kind="item" id={worn.id} name={worn.name} />. Results use {classLabel(cls)} class and level requirements. Some items have additional requirements in their tooltip.
    </p>
    <form action={PATH} method="get" className="flex flex-wrap items-end gap-2">
      {Object.entries(context).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
      {realm && <input type="hidden" name="realm" value={realm} />}
      {realm && house && <input type="hidden" name="house" value={houseSlug(house)} />}
      <label className="grid min-w-0 max-w-full gap-1 text-sm text-fg">
        Search {noun} by name
        <input type="search" name="q" maxLength={60} defaultValue={query} className="ctl min-w-0 max-w-full" />
      </label>
      <button type="submit" className="btn btn-sm max-sm:min-h-11">Search</button>
    </form>
    {candidates.length ? <ul aria-label={`${classLabel(cls)} ${noun} alternatives`} className="flex flex-wrap gap-2">
      {candidates.map(({ id, name }) => <li key={id}>
        <Link className={`ctl inline-flex items-center gap-1.5 border px-3 ${chosen?.id === id ? "border-accent bg-accent/[0.14] text-fg" : "border-edge text-fg-2 hover:border-fg-2 hover:text-fg"}`} prefetch={false} aria-current={chosen?.id === id ? "true" : undefined}
          href={realmHouseHref(PATH, { ...context, b: String(id), q: query || undefined }, realm, realm ? house : null)}>
          {chosen?.id === id && <Icon name="check" className="shrink-0 text-accent" />}{name}
        </Link>
      </li>)}
    </ul> : !missing && <p className="text-sm text-fg-2">No matching {noun} with known requirements. Try another name.</p>}
    {missing && <p className="text-sm text-fg-2">{missing}</p>}
  </section>;
}
