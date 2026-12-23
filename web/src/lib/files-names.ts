import type { AchievementEntry, ChainEntry, FactionEntry, TitleEntry } from "@kb/completion";
import { CLIENT_ACHIEVEMENTS } from "@/data/game-data/client-achievements";
import { CLIENT_FACTIONS } from "@/data/game-data/client-factions";
import { CLIENT_QUEST_LINES } from "@/data/game-data/client-quest-lines";

/*
 * The site is in English, and players run the game in every language it ships in. Three installs on a French client
 * agree on "Confrérie du thorium" as surely as three English ones agree on "Thorium Brotherhood", so agreement alone
 * cannot choose the words. The game files the site reads are the English ones and list the same ids: where they name
 * an id, that is the name shown. What players confirm is still that the entry is in the game.
 */

/** The agreed catalog: what three installs report alike, by id (kb/src/completion-rollup.ts). */
export interface AgreedNames {
  achievements: Map<number, AchievementEntry>;
  factions: Map<number, FactionEntry>;
  titles: Map<number, TitleEntry>;
  chains: Map<number, ChainEntry>;
}

/** What a faction is called when players report an id the English game files do not list, so its language is unknown. */
export const unnamedFaction = (id: number) => `Unnamed faction (ID ${id})`;

/** A game file's rows, or null when it cannot be read. */
function rows<T>(read: () => T): T | null {
  try { return read() ?? null; } catch { return null; }
}

const mapped = <T>(entries: Map<number, T>, change: (entry: T, id: number) => T) => new Map([...entries].map(([id, entry]) => [id, change(entry, id)]));

/** Same words, whatever the case or the spaces around them. */
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function englishFactions(agreed: Map<number, FactionEntry>): Map<number, FactionEntry> {
  const files = rows(() => CLIENT_FACTIONS.factions);
  if (!files) return agreed;
  const byId = new Map(files.map((f) => [f.id, f]));
  const names = new Set(files.map((f) => f.name));
  return mapped(agreed, (entry, id) => {
    const row = byId.get(id);
    const parent = row?.parentId === undefined ? undefined : byId.get(row.parentId)?.name;
    // The heading is text from the player's client too: kept only when it is a name the files hold.
    const header = entry.header && names.has(entry.header) ? entry.header : parent;
    return { ...entry, name: row?.name ?? unnamedFaction(id), header };
  });
}

function englishAchievements(agreed: Map<number, AchievementEntry>): Map<number, AchievementEntry> {
  const files = rows(() => CLIENT_ACHIEVEMENTS.achievements);
  if (!files) return agreed;
  const categories = rows(() => CLIENT_ACHIEVEMENTS.categories);
  return mapped(agreed, (entry, id) => {
    const row = files[String(id)];
    if (!row || same(row.title, entry.name)) return entry;
    const category = row.category === undefined ? undefined : categories?.[String(row.category)]?.name;
    // The criteria came from the same client as the name that was not the English one, so they go with it.
    const { criteria: _criteria, ...rest } = entry;
    return { ...rest, name: row.title, category: category ?? "" };
  });
}

function englishChains(agreed: Map<number, ChainEntry>): Map<number, ChainEntry> {
  const files = rows(() => CLIENT_QUEST_LINES.questLines);
  if (!files) return agreed;
  const byId = new Map(files.map((q) => [q.id, q.name]));
  return mapped(agreed, (entry, id) => ({ ...entry, name: byId.get(id) ?? entry.name }));
}

// Kept by the achievement map: the rollup's catalog hands out the same maps to every reader of one rollup.
const cache = new WeakMap<AgreedNames["achievements"], AgreedNames>();

/**
 * The agreed catalog with the English game files' names for every id they list. A faction id they do not list has no
 * name we can call English and says so. Titles keep the reported words: players report them under other ids than the
 * files use, and the title list matches the two by their words. A file that cannot be read changes nothing.
 */
export function withFilesNames<T extends AgreedNames>(agreed: T): AgreedNames {
  const hit = cache.get(agreed.achievements);
  if (hit) return hit;
  const out: AgreedNames = {
    achievements: englishAchievements(agreed.achievements),
    factions: englishFactions(agreed.factions),
    titles: agreed.titles,
    chains: englishChains(agreed.chains),
  };
  cache.set(agreed.achievements, out);
  return out;
}
