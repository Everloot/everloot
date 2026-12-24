import { CLIENT_CRATES } from "@/data/game-data/client-crates";

/** A crate whose bundles the files do not settle, and every writ, are known by name alone. */
const DELIVERY_NAME = /\b(?:Waylaid Crate|Craftsman['’]s Writ)\b/i;

/** Delivery cost opened on this crate or writ, or null for an item nobody delivers. */
export const deliveryCostHref = (id: number, name?: string | null): string | null =>
  Object.hasOwn(CLIENT_CRATES.crates, id) || (name && DELIVERY_NAME.test(name)) ? `/tools/professions/delivery-cost?entryItem=${id}` : null;
