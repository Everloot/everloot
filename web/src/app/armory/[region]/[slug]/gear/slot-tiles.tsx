import GameIcon from "@/components/game/GameIcon";
import Link from "@/components/Link";
import Icon from "@/components/ui/Icon";
import { QUALITY_TEXT, qualityNamed } from "@/components/ui/quality";
import type { GearSlot } from "@/app/tools/item-compare/gear-slots";
import { slotLabel } from "@/lib/armory";

type Worn = { itemId: number; slot: string; name: string; quality: string | null };

const itemName = (item: Worn) => item.name || `Item ${item.itemId}`;
const nameColor = (item: Worn) => {
  const quality = qualityNamed(item.quality);
  return quality ? QUALITY_TEXT[quality] : "text-fg";
};

/**
 * The equipped armor slots as tiles: three across on a phone, one row on a wide screen. Once a slot is picked, a phone
 * shows the icon and the slot only, with the picked item's name in a line under the tiles; the other names stay in
 * the links for screen readers. `icons` holds only the equipped items' icons, and none when the asset files are away.
 */
export function SlotTiles({ slots, picked, icons, unknownIcon, href }: {
  slots: readonly (readonly [GearSlot, Worn])[];
  picked: GearSlot | undefined;
  icons: ReadonlyMap<number, string>;
  unknownIcon: string | null;
  href: (slot: GearSlot) => string;
}) {
  const chosen = slots.find(([slot]) => slot === picked)?.[1];
  return <div className="space-y-2">
    <nav aria-label="Equipped slots" className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
      {slots.map(([slot, item]) => {
        const on = slot === picked;
        const icon = icons.get(item.itemId) ?? unknownIcon;
        return <Link key={slot} href={href(slot)} prefetch={false} data-slot-tile={slot} aria-current={on ? "page" : undefined}
          className={`flex min-h-11 min-w-0 flex-col gap-1 rounded-control border p-2 ${picked ? "max-sm:justify-center" : ""} ${on ? "border-accent bg-accent/[0.14]" : "border-line bg-panel hover:border-fg-2"}`}>
          <span className="flex min-w-0 items-center gap-1.5 text-cell-2 text-fg">
            {icon && <GameIcon src={icon} size={20} quality={qualityNamed(item.quality)} />}
            <span className="min-w-0 [overflow-wrap:anywhere]">{slotLabel(item.slot)}</span>
            {on && <Icon name="check" className="ml-auto shrink-0 text-accent" />}
          </span>
          <span className={`text-cell-2 [overflow-wrap:anywhere] ${nameColor(item)} ${picked ? "max-sm:sr-only" : ""}`}>{itemName(item)}</span>
        </Link>;
      })}
    </nav>
    {chosen && <p data-picked-slot className="text-cell text-fg-2 sm:hidden">
      {slotLabel(chosen.slot)}: <span className={nameColor(chosen)}>{itemName(chosen)}</span>
    </p>}
  </div>;
}
