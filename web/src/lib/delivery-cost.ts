import { CLIENT_CRATES } from "@/data/game-data/client-crates";

const PATH = "/tools/professions/delivery-cost";
const CRATES: Record<string, { bundles: readonly (readonly number[])[] }> = CLIENT_CRATES.crates;
/** A crate whose bundles the files do not settle, and every writ, are known by name alone. */
const DELIVERY_NAME = /\b(?:Waylaid Crate|Craftsman.s Writ)\b/i;

/**
 * Delivery cost opened on this crate or writ, or null for an item nobody delivers. A crate the files settle brings its
 * bundles along: the calculator reads them from the link, and an item ID alone opens it with nothing to price.
 */
export function deliveryCostHref(id: number, name?: string | null): string | null {
  const crate = Object.hasOwn(CRATES, id) ? CRATES[id] : undefined;
  if (!crate && !(name && DELIVERY_NAME.test(name))) return null;
  const search = new URLSearchParams({ entryItem: String(id) });
  crate?.bundles.forEach(([item, quantity], index) => {
    search.set(`item${index + 1}`, String(item));
    search.set(`quantity${index + 1}`, String(quantity));
  });
  return `${PATH}?${search}`;
}
