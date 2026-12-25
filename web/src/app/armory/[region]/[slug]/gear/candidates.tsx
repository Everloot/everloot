import GameIcon from "@/components/game/GameIcon";
import Link from "@/components/Link";
import { Card, DataTable, SectionHeading, type Column } from "@/components/ui";
import Icon from "@/components/ui/Icon";
import { QUALITY_TEXT, qualityOf } from "@/components/ui/quality";
import { realmHouseHref, realmHouseParams } from "@/app/tools/auctions/RealmHousePicker";
import { unreadText, type Candidate, type Gear } from "@/app/tools/item-compare/gear-finder";
import { GEAR_SLOTS } from "@/app/tools/item-compare/gear-slots";
import { houseSlug } from "@/lib/auction-house";
import { classLabel } from "@/lib/class-context";

/** The equipped item's level and who gave it: Blizzard's armory read, else the game files. Null when neither has one. */
export type WornLevel = { level: number; source: "armory" | "files" } | null;

const unknown = <span className="text-muted"><span aria-hidden="true">—</span><span className="sr-only">Unknown</span></span>;

/** The difference in item level: only where both levels are known, and with no word on which item is better. */
function change(level: number | null, worn: WornLevel) {
  if (level === null || worn === null) return unknown;
  const by = level - worn.level;
  return by > 0 ? `+${by}` : by < 0 ? `−${-by}` : "Same";
}

/** The items this class can wear in the picked slot, as rows with their item level beside the equipped one's. */
export function Candidates({ gear, wornLevel, icons, unknownIcon, search, path }: {
  gear: Gear;
  wornLevel: WornLevel;
  icons: ReadonlyMap<number, string>;
  unknownIcon: string | null;
  search: Record<string, string | string[] | undefined>;
  path: string;
}) {
  const { cls, slot, worn, candidates, chosen, query } = gear;
  const missing = unreadText(gear);
  const { realm, house } = realmHouseParams(search);
  const noun = GEAR_SLOTS[slot].noun;
  const label = classLabel(cls);
  const columns: Column<Candidate>[] = [
    { key: "item", header: "Item", cell: (item) => {
      const on = chosen?.id === item.id;
      const icon = icons.get(item.id) ?? unknownIcon;
      const quality = item.quality === null ? undefined : qualityOf(item.quality);
      return <Link href={realmHouseHref(path, { slot, b: String(item.id), q: query || undefined }, realm, realm ? house : null)}
        prefetch={false} aria-current={on ? "true" : undefined} className="group flex min-h-11 min-w-0 items-center gap-2 sm:min-h-8">
        {icon && <GameIcon src={icon} size={24} quality={quality} />}
        <span className={`min-w-0 underline decoration-edge underline-offset-4 [overflow-wrap:anywhere] group-hover:decoration-current ${quality ? QUALITY_TEXT[quality] : "text-fg"}`}>{item.name}</span>
        {on && <Icon name="check" className="shrink-0 text-accent" />}
      </Link>;
    } },
    { key: "level", header: "Item level", numeric: true, cell: (item) => item.level ?? unknown },
    { key: "change", numeric: true, cell: (item) => change(item.level, wornLevel),
      header: <><span className="sm:hidden">Change</span><span className="max-sm:hidden">Against equipped</span></> },
  ];
  return <Card as="section" padding="none" aria-labelledby="gear-candidates" className="sm:max-lg:col-span-2">
    <div className="space-y-3 p-3 sm:p-4">
      <SectionHeading id="gear-candidates" size="data">{GEAR_SLOTS[slot].title} a {label} can wear</SectionHeading>
      <p className="text-meta text-fg-2">
        Results use {label} class and level requirements. Some items need more than that: check the tooltip.
        Up to 8 items are listed. Search by name for others.
      </p>
      <form action={path} method="get" className="flex min-w-0 items-center gap-2">
        <input type="hidden" name="slot" value={slot} />
        {realm && <input type="hidden" name="realm" value={realm} />}
        {realm && house && <input type="hidden" name="house" value={houseSlug(house)} />}
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search {noun} by name</span>
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input type="search" name="q" maxLength={60} defaultValue={query} placeholder={`Search ${noun}`} className="ctl w-full min-w-0 border border-edge bg-panel !pl-9 placeholder:text-muted" />
        </label>
        <button type="submit" className="btn btn-sm shrink-0 max-sm:min-h-11">Search</button>
      </form>
    </div>
    {candidates.length ? <>
      {missing && <p className="px-3 pb-3 text-sm text-fg-2 sm:px-4">{missing}</p>}
      <DataTable dense stickyHeader={false} caption={`${label} ${noun} alternatives`} columns={columns} rows={candidates}
        rowKey={(item) => String(item.id)} rowClass={(item) => (chosen?.id === item.id ? "bg-accent/[0.14]" : undefined)} />
      <p data-level-note className="p-3 text-meta text-muted sm:px-4">
        Item levels come from the game files. {wornLevel
          ? <>Equipped: {worn.name}, item level {wornLevel.level}{wornLevel.source === "armory" ? " in Blizzard’s armory read" : " in the game files"}.</>
          : <>The item level of {worn.name} is unknown, so nothing is compared with it.</>}
      </p>
    </> : <p className="px-3 pb-3 text-sm text-fg-2 sm:px-4 sm:pb-4">{missing ?? `No matching ${noun} with known requirements. Try another name.`}</p>}
  </Card>;
}
