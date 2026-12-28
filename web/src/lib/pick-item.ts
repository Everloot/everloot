import { namedId } from "@/lib/item-text";
import { loadSearchShown, type SearchShown } from "@/lib/shown-search-names";
import { suggest } from "@/lib/site-search";

// Reads what a form's item field sent: an ID, a picked "Name (ID)", or a typed name. It runs on the server, so a name
// works with no script on the page too, on the same names and the same search as the type-ahead under the field.

export interface ItemChoice { id: number; label: string; quality?: number | null }
export type PickedItem =
  | { state: "empty" }
  | { state: "item"; id: number; name?: string }
  /** The text names no single item: the closest ones, for the visitor to choose from. */
  | { state: "choose"; text: string; choices: ItemChoice[] }
  | { state: "none"; text: string }
  /** The names could not be read, which says nothing about the item. */
  | { state: "unread"; text: string };

/** The names the site's own search matches, or null when they could not be read. */
export async function loadPickNames(): Promise<SearchShown | null> {
  const shown = await loadSearchShown().catch(() => null);
  return shown?.names.items.size ? shown : null;
}

export async function pickItem(raw: string, shown: SearchShown | null): Promise<PickedItem> {
  const text = raw.trim();
  if (!text) return { state: "empty" };
  const known = (id: number): PickedItem => {
    const name = shown?.names.items.get(id);
    return { state: "item", id, ...(name ? { name } : {}) };
  };
  const typed = /^#?([1-9]\d{0,8})$/.exec(text);
  if (typed) return known(Number(typed[1]));
  const named = namedId(text);
  if (named) {
    // The name may have been edited after the item was picked: the two must still be the same item. An ID with no shown
    // name proves nothing about the text in front of it, so that text is searched first (below).
    const name = shown?.names.items.get(named.id);
    if (!shown || name?.toLowerCase() === named.name.toLowerCase()) return known(named.id);
  }
  if (!shown) return { state: "unread", text };
  const name = named?.name ?? text;
  const rows = await suggest(name, "item", shown.names, { tolerant: true });
  const choices = rows.flatMap((r) => (r.type === "item" ? [{ id: r.id, label: r.label, quality: r.quality }] : []));
  // Two items can share a name, so only a single match is taken without asking: the one exact name, or the one item the
  // text finds at all. A near match never overrides an ID the visitor also gave: that one is asked.
  const exact = choices.filter((c) => c.label.toLowerCase() === name.toLowerCase());
  const found = exact.length ? exact : choices;
  if (found.length === 1 && (exact.length || !named)) return known(found[0]!.id);
  if (found.length) return { state: "choose", text, choices: found };
  // Nothing goes by that name: an ID with no shown name is then all there is to go on, and is shown as its number.
  return named && !shown.names.items.has(named.id) ? known(named.id) : { state: "none", text };
}
