import type { ItemFilesRead } from "@kb/item-files";
import type { ItemFacts } from "@kb/item-page";
import { loadSiteAssets, readItemTips, type ItemTip, type SiteAssets } from "@/lib/game-assets";
import { loadShownNames, shownNamesFromFacts } from "@/lib/shown-item-names";

const UNSHOWN = { label: null, itemLevel: null, requiredLevel: null, binding: null, sellPriceCopper: null, stackSize: null } as const;
const STACKS_TO = "Stacks to ";

/** The facts beside the item page's tooltip box, from the same tooltip: 0 for a level is none. */
export function itemFilesFromTip(tip: ItemTip): ItemFilesRead {
  const stack = tip.lines.find((l) => l.startsWith(STACKS_TO));
  return {
    status: "shown",
    label: tip.label,
    itemLevel: tip.level > 0 ? tip.level : null,
    requiredLevel: tip.required > 0 ? tip.required : null,
    binding: tip.lines.find((l) => l.startsWith("Binds ")) ?? null,
    sellPriceCopper: tip.vendorSellCopper ?? null,
    stackSize: stack ? Number(stack.slice(STACKS_TO.length)) || null : null,
  };
}

interface Readers {
  showsTip: (id: number) => Promise<boolean>;
  assets: () => Promise<SiteAssets | null>;
  tips: typeof readItemTips;
}

const SITE: Readers = {
  showsTip: async (id) => (await loadShownNames()).showsTip(id),
  assets: () => loadSiteAssets(),
  tips: readItemTips,
};

/**
 * item_page's game-file facts under the item page's own rule: the tooltip only for an item players reported or whose
 * name passes the item name rule, since any other id may be unreleased (docs/DATA_POLICY.md). "Not in the files" only
 * after a whole read of this build's item index; any failed or broken read is unread, never a missing item.
 */
export async function itemFilesFor(itemId: number, readers: Readers = SITE): Promise<ItemFilesRead> {
  if (!(await readers.showsTip(itemId))) return { status: "withheld", ...UNSHOWN };
  const assets = await readers.assets();
  const read = await readers.tips(assets, [itemId]);
  const tip = read.tips.get(itemId);
  if (tip) return itemFilesFromTip(tip);
  const whole = assets && read.indexed && !read.unreachable && !read.degraded && !read.malformed;
  return { status: whole ? "not_in_files" : "unread", ...UNSHOWN };
}

/**
 * `itemFilesFor` for the tools: the same rule on the item facts of the stored set they already read. The set is not read
 * again, so one that disappears during the call cannot send it to the uploads (#2267).
 */
export function itemFilesFromFacts(itemId: number, facts: ItemFacts): Promise<ItemFilesRead> {
  return itemFilesFor(itemId, { ...SITE, showsTip: async (id) => (await shownNamesFromFacts(facts)).showsTip(id) });
}
