import type { Metadata } from "next";
import { qualityNamed } from "@/components/ui/quality";
import { toyEntries } from "@/lib/collectibles";
import { loadSiteAssets, readItemTips } from "@/lib/game-assets";
import { shownItemName } from "@/lib/items";
import { loadShownNames } from "@/lib/shown-item-names";
import { CollectibleList, collectibleListMetadata, type CollectibleRow } from "../collectible-list";
import type { Search } from "../list-parts";

const META = { title: "WoW Forever Toy List", description: "Toys in WoW: Forever, each linked to its item page. From the game files.", path: "/database/toys" };
export const dynamic = "force-dynamic";

export async function generateMetadata(props: { searchParams?: Promise<Search> }): Promise<Metadata> {
  return collectibleListMetadata(META, (await props.searchParams) ?? {});
}

/** A toy is an item: its row is named by the item name rule, as the item page names it, and links that page. */
export default async function ToyListPage(props: { searchParams?: Promise<Search> }) {
  const toys = toyEntries();
  const [shown, assets] = toys ? await Promise.all([loadShownNames(), loadSiteAssets()]) : [null, null];
  // The icon and quality of the toy's item, only where its item page shows them.
  const { tips, icons } = await readItemTips(assets, shown ? toys!.map((t) => t.itemId).filter(shown.showsTip) : []);
  const rows: (CollectibleRow & { itemId: number })[] | null = toys?.map((t) => {
    const name = shown && shownItemName(t.itemId, shown.agreed, shown.matched?.names)?.name;
    return {
      id: t.id, itemId: t.itemId, href: `/database/items/${t.itemId}`, name: name || `Item ${t.itemId}`, unnamed: !name,
      icon: icons.get(t.itemId), quality: qualityNamed(tips.get(t.itemId)?.quality),
    };
  }) ?? null;
  return (
    <CollectibleList
      path={META.path} title="Toys" noun={["toy", "toys"]} rows={rows} search={(await props.searchParams) ?? {}}
      note="Every toy the game files list. A toy is an item, so each links its item page and is named as that page names it."
      columns={[{ key: "item", header: "Item ID", numeric: true, cell: (r) => <span className="text-fg-2">{r.itemId}</span> }]}
    />
  );
}
