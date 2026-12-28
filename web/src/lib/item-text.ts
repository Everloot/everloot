// How a field that picks an item writes one: its name with its ID behind it, "Linen Cloth (2589)", since two items can
// share a name. Shared by the browser's field (components/ui/SearchBar.tsx) and the pages that read it (pick-item.ts).

/** The item as the field shows it; an item with no shown name is its ID alone. */
export const itemText = (id: number, name?: string | null) => (name ? `${name} (${id})` : String(id));

/** The name and ID of "Linen Cloth (2589)", or null for any other text. */
export function namedId(text: string): { id: number; name: string } | null {
  const match = /^(.*\S)\s*\(([1-9]\d{0,8})\)$/.exec(text.trim());
  return match ? { id: Number(match[2]), name: match[1]! } : null;
}
