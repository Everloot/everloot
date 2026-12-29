import type { ItemFiles } from "@everloot/protocol";
import { formatCopper } from "./market.js";
import { categoryOf, type Taxonomy } from "./item-taxonomy.js";

/**
 * What a host's game files give for one item, without its quality, which the committed item table gives here.
 * The host decides the status under the same rule as the item's page tooltip: players reported the item, or its
 * name passes the item name rule; any other id may be unreleased and is withheld (docs/DATA_POLICY.md).
 */
export type ItemFilesRead = Omit<ItemFiles, "quality">;
export type ItemFilesLoader = (itemId: number) => Promise<ItemFilesRead>;

const UNSHOWN = { label: null, itemLevel: null, requiredLevel: null, binding: null, sellPriceCopper: null, stackSize: null } as const;

/** The item_page `files` part: the host's read (unread when it fails) with the item table's quality. */
export async function readItemFiles(loader: ItemFilesLoader, itemId: number, taxonomy: Taxonomy): Promise<ItemFiles> {
  const read = await loader(itemId).catch((): ItemFilesRead => ({ status: "unread", ...UNSHOWN }));
  const shown = read.status === "shown" ? read : { ...UNSHOWN, status: read.status };
  return { ...shown, quality: categoryOf(taxonomy, itemId)?.quality?.name ?? null };
}

const WHY: Record<Exclude<ItemFiles["status"], "shown">, string> = {
  withheld: "not shown; no player has reported this item and its name does not pass the item name rule, so it may be unreleased",
  not_in_files: "this build's item files hold no record for this item",
  unread: "[?]; the game files could not be read now",
};

/** The text answer's game-file lines; every fact keeps the files' label, and a missing fact says why. */
export function formatItemFiles(files: ItemFiles): string {
  const quality = `Quality: ${files.quality ?? "[?]; the game files' item table does not list this item"}.`;
  if (files.status !== "shown") return [`Game files: ${WHY[files.status]}.`, quality].join("\n");
  return [
    `Game files (${files.label ?? "found in game files, unconfirmed"})`,
    quality,
    `Item level: ${files.itemLevel ?? "none"}.`,
    `Required level: ${files.requiredLevel ?? "none"}.`,
    `Binding: ${files.binding ?? "none"}.`,
    `Vendor sell price: ${files.sellPriceCopper === null ? "none; a vendor will not buy it" : `${formatCopper(files.sellPriceCopper)} (${files.sellPriceCopper} copper) each`}.`,
    `Stack size: ${files.stackSize ?? "does not stack"}.`,
  ].join("\n");
}
