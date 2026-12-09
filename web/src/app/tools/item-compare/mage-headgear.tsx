import { filterItems } from "@kb/item-taxonomy";
import Link from "@/components/Link";
import EntityLink from "@/components/EntityLink";
import { SectionHeading } from "@/components/ui";
import { CLIENT_CLASS_GEAR } from "@/data/game-data/client-class-gear";
import { classUse } from "@/lib/class-gear";
import { CLIENT_TAXONOMY, listItems } from "@/lib/items";
import type { ShownNames } from "@/lib/shown-item-names";
import { houseSlug } from "@/lib/auction-house";
import { realmHouseHref, realmHouseParams } from "@/app/tools/auctions/RealmHousePicker";

const PATH = "/tools/item-compare";
const MODE = "mage-head";
const LIMIT = 8;
const mageUse = classUse(CLIENT_CLASS_GEAR, "mage", 60);
const mageHeads = filterItems(CLIENT_TAXONOMY, { slot: "head" }).filter((row) => mageUse(row) === "yes");

type Candidate = { id: number; name: string };
type Headgear = { worn: Candidate; candidates: Candidate[]; chosen: Candidate | undefined; query: string };

export async function mageHeadgear(
  wornId: number, candidateId: number | null, query: string, names: ShownNames,
  loadLevels: (ids: readonly number[]) => Promise<ReadonlyMap<number, { required: number }>>,
  // Only the Armory route supplies this, from its visible stored character's equipped head slot.
  armoryWornName?: string,
): Promise<Headgear | null> {
  const name = (id: number) => names.agreed.get(id) ?? names.matched?.names.get(id)?.name;
  const wornName = armoryWornName ?? name(wornId);
  if (!wornName) return null;
  if (armoryWornName === undefined && (!names.showsTip(wornId) || !mageHeads.some(([id]) => id === wornId))) return null;

  const publicRows = mageHeads.filter(([id]) => id !== wornId && names.showsTip(id) && name(id));
  // Default to items with reported loot when the player hasn't yet searched for a name.
  const seen = new Set(names.facts.rates.filter((r) => r.public && r.drops > 0).map((r) => r.itemId));
  const available = listItems(publicRows, { q: query || undefined, page: 1 }, { name, seen })
    .slice(0, LIMIT * 3);
  const ids = available.map(([id]) => id);
  const selectedId = candidateId !== null && publicRows.some(([id]) => id === candidateId) ? candidateId : null;
  if (selectedId !== null) ids.push(selectedId);
  const levels = ids.length ? await loadLevels([...new Set(ids)]) : null;
  const eligible = (id: number) => {
    const required = levels?.get(id)?.required;
    return required !== undefined && required <= 60;
  };
  const candidates = available.filter(([id]) => eligible(id)).slice(0, LIMIT).map(([id]) => ({ id, name: name(id)! }));
  const chosen = selectedId !== null && eligible(selectedId) ? { id: selectedId, name: name(selectedId)! } : undefined;
  return { worn: { id: wornId, name: wornName }, candidates, chosen, query };
}

export function MageHeadgearPicker({ gear, search, path = PATH }: {
  gear: Headgear;
  search: Record<string, string | string[] | undefined>;
  path?: string;
}) {
  const { worn, candidates, chosen, query } = gear;
  const standalone = path === PATH;
  const context = standalone ? { mode: MODE, a: String(worn.id) } : {};
  const { realm, house } = realmHouseParams(search);
  return <section aria-labelledby="headgear-picker" className={standalone ? "mb-6 space-y-3" : "space-y-3"}>
    <SectionHeading id="headgear-picker">{standalone ? "Fire Mage headgear" : "Find an alternative"}</SectionHeading>
    <p className="text-sm text-fg-2">
      {standalone && <>Equipped <EntityLink kind="item" id={worn.id} name={worn.name} />. </>}
      Results use Mage class and level requirements. Some items have additional requirements in their tooltip.
    </p>
    <form action={path} method="get" className="flex flex-wrap items-end gap-2">
      {Object.entries(context).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
      {realm && <input type="hidden" name="realm" value={realm} />}
      {realm && house && <input type="hidden" name="house" value={houseSlug(house)} />}
      <label className="grid min-w-0 max-w-full gap-1 text-sm text-fg">
        Search headgear by name
        <input type="search" name="q" maxLength={60} defaultValue={query} className="ctl min-w-0 max-w-full" />
      </label>
      <button type="submit" className="btn">Search</button>
    </form>
    {candidates.length ? <ul aria-label="Mage headgear alternatives" className="flex flex-wrap gap-2">
      {candidates.map(({ id, name }) => <li key={id}>
        <Link className="btn" prefetch={false} aria-current={chosen?.id === id ? "true" : undefined}
          href={realmHouseHref(path, { ...context, b: String(id), q: query || undefined }, realm, realm ? house : null)}>
          {name}
        </Link>
      </li>)}
    </ul> : <p className="text-sm text-fg-2">No matching headgear with known requirements. Try another name.</p>}
  </section>;
}
