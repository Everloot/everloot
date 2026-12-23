/*
 * What a page calls something it has no name for. A raw id ("NPC 5295") reads like a name, so the words come first and
 * the id follows as a detail. Not a name: nothing may store it, search by it or compare against it. Ask whether there
 * is a name instead. Safe for client components.
 */
const WORDS = {
  npc: "creature", vendor: "vendor", object: "object", item: "item", quest: "quest", spell: "spell",
  instance: "instance", encounter: "boss", faction: "faction", itemSet: "item set", zone: "zone",
} as const;

export type UnnamedKind = keyof typeof WORDS;

/** "Unnamed creature": the words alone, where the id stands beside them on its own. */
export const unnamedWords = (kind: UnnamedKind): string => `Unnamed ${WORDS[kind]}`;

/** "Unnamed creature (ID 5295)": for titles, labels and other plain text. */
export const unnamed = (kind: UnnamedKind, id: number | string): string => `${unnamedWords(kind)} (ID ${id})`;

/** The label the APIs and stored files give an item or spell with no name. */
const RAW = { item: "Item", spell: "Spell" } as const;

/** What a page shows for a name from an API or a stored file: that label ("Item 117") reads as no name. */
export const pageName = (kind: keyof typeof RAW, id: number, name: string): string => (name === `${RAW[kind]} ${id}` ? unnamed(kind, id) : name);

/** "Rabbit (npc 721)": the first line of a page's copied text. A title that already ends in its id says it once. */
export const copyTitle = (title: string, type: string, id: number): string => (title.endsWith(`(ID ${id})`) ? title : `${title} (${type} ${id})`);

/** The rows that have a name first, each half in the order it came: a list never opens on rows it cannot name. */
export function namedFirst<T>(rows: readonly T[], named: (row: T) => boolean): T[] {
  return [...rows.filter(named), ...rows.filter((row) => !named(row))];
}

/**
 * Whether a name is written in the Latin alphabet, as every name on the English client is. One install's report may come
 * from a client in another language; the English pages leave that name out. A letter every script shares, such as the
 * apostrophe in "Zul\u02bcGurub", does not count against it.
 */
export const isLatinName = (name: string): boolean => !/(?![\p{Script=Latin}\p{Script=Common}])\p{L}/u.test(name);
