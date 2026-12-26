import { cache } from "react";
import { agreedCatalog } from "@kb/completion-rollup";
import type { AchievementEntry, ChainEntry, FactionEntry, TitleEntry } from "@kb/completion";
import { isDevelopmentAchievement as isDevelopmentFileAchievement } from "@kb/client-achievements";
import { isDevelopmentItemName } from "@kb/dev-item-names";
import { slugify } from "@kb/lore-slug";
import { CLIENT_ACHIEVEMENTS } from "@/data/game-data/client-achievements";
import { CLIENT_FACTIONS } from "@/data/game-data/client-factions";
import { CLIENT_QUEST_LINES } from "@/data/game-data/client-quest-lines";
import { CLIENT_TITLES } from "@/data/game-data/client-titles";
import { withFilesNames } from "./files-names";
import { uploadStore } from "./upload-store";

// The achievements, factions, titles and quest chains the database lists: the game files' entries (unconfirmed) merged with
// the completion rollup's agreed catalog (confirmed), the same three-reporter rule the collections tool and the MCP tool
// read (kb/src/completion-rollup.ts), in the English names of the game files (files-names.ts). The rollup's entry wins where both have an id. No owned progress is touched.

/**
 * An entry and whether player uploads confirm it (the rollup agrees on the same id); the rest come from the game files only.
 * `reporters` is how many installs back its best-supported version so far (3 or more once confirmed, 0 with no rollup), so a
 * page can draw the agreement meter short of three. `filesName`: players confirm the entry, but under other words than the
 * game files' name it is shown with, so the name is not theirs.
 */
export type Listed<T> = T & { confirmed: boolean; reporters: number; filesName?: true };

/**
 * `base` says whether any game file was read, even one with no eligible entry. `confirmations` says whether the
 * rollup was read: when false, no entry is known to be confirmed or unconfirmed, so a list must say "unrecorded".
 */
export interface CompletionCatalog { achievements: Listed<AchievementEntry>[]; factions: Listed<FactionEntry>[]; titles: Listed<TitleEntry>[]; chains: Listed<ChainEntry>[]; dataAsOf: string | null; base: boolean; confirmations: boolean }

/** Whether an achievement is a development leftover (kb's rule, on the committed files), which nothing on the site shows. */
export function isDevelopmentAchievement(id: number, name: string | null | undefined): boolean {
  try {
    return isDevelopmentFileAchievement(CLIENT_ACHIEVEMENTS, id, name);
  } catch {
    // The files cannot be read: only the name decides.
    return isDevelopmentFileAchievement({ achievements: {}, categories: {} }, id, name);
  }
}

/** Whether a game-file wrapper could be read; a file that is there but holds no eligible entry still counts. */
function readable(file: () => unknown): boolean {
  try { return file() != null; } catch { return false; }
}

/** The game-file entries by id, each unconfirmed until the rollup says otherwise, and whether any file was read. */
function baseEntries() {
  const achievements = new Map<number, Listed<AchievementEntry>>();
  const factions = new Map<number, Listed<FactionEntry>>();
  const titles = new Map<number, Listed<TitleEntry>>();
  const chains = new Map<number, Listed<ChainEntry>>();
  const read = [
    readable(() => {
      for (const [id, a] of Object.entries(CLIENT_ACHIEVEMENTS.achievements)) {
        if (a.statistic) continue;
        // The category the files name for it (found in game files, unconfirmed, like the rest of the entry); "" when none.
        const category = a.category === undefined ? "" : CLIENT_ACHIEVEMENTS.categories[String(a.category)]?.name ?? "";
        achievements.set(Number(id), { achievementId: Number(id), name: a.title, category, points: a.points, criteriaCount: a.criteria.length, confirmed: false, reporters: 0 });
      }
      return CLIENT_ACHIEVEMENTS.achievements;
    }),
    readable(() => {
      for (const f of CLIENT_FACTIONS.factions) if (f.shown) factions.set(f.id, { factionId: f.id, name: f.name, header: undefined, major: false, confirmed: false, reporters: 0 });
      return CLIENT_FACTIONS.factions;
    }),
    readable(() => {
      for (const t of CLIENT_TITLES.titles) titles.set(t.id, { titleId: t.id, name: t.name, confirmed: false, reporters: 0 });
      return CLIENT_TITLES.titles;
    }),
    readable(() => {
      for (const c of CLIENT_QUEST_LINES.questLines) chains.set(c.id, { questLineId: c.id, name: c.name, questIds: c.questIds, truncated: false, confirmed: false, reporters: 0 });
      return CLIENT_QUEST_LINES.questLines;
    }),
  ];
  return { achievements, factions, titles, chains, available: read.some(Boolean) };
}

/** The installs behind the best-supported version of an id in a rollup bucket; 0 when none reported it. */
type Bucket = Record<string, { v: unknown[] }[]> | undefined;
const reporters = (bucket: Bucket, id: number): number => (bucket?.[String(id)] ?? []).reduce((n, v) => Math.max(n, v.v.length), 0);

/**
 * The rollup's agreed entries replace the base entries of the same id, marked confirmed; every entry carries how many
 * installs reported it so far.
 */
function merge<T extends { name: string }>(base: Map<number, Listed<T>>, agreed: Map<number, T> | undefined, reported: Map<number, T> | undefined, bucket: Bucket): Listed<T>[] {
  const out = new Map(base);
  for (const [id, entry] of agreed ?? []) out.set(id, { ...entry, confirmed: true, reporters: 0, ...(reported?.get(id)?.name !== entry.name && { filesName: true as const }) });
  return [...out.values()].map((entry) => ({ ...entry, reporters: reporters(bucket, idOf(entry)) }));
}

/** The id an entry of any of the four kinds carries. */
const idOf = (e: object): number => (e as { achievementId?: number }).achievementId ?? (e as { factionId?: number }).factionId ?? (e as { titleId?: number }).titleId ?? (e as { questLineId: number }).questLineId;

/**
 * The lists the database shows: the game files' entries, unconfirmed, with the agreed rollup entries confirmed on top.
 * Null only when there is no game-file base and the rollup could not be read (unrecorded, not empty).
 * Read once per request (React `cache`): a page and its metadata share one read.
 */
export const loadCatalog = cache(async (): Promise<CompletionCatalog | null> => {
  const base = baseEntries();
  const read = await uploadStore.loadCompletion();
  if (!read.state && !base.available) return null;
  const reported = read.state ? agreedCatalog(read.state) : null;
  const agreed = reported && withFilesNames(reported);
  return {
    achievements: merge(base.achievements, agreed?.achievements, reported?.achievements, read.state?.catalog.a).filter((a) => !isDevelopmentAchievement(a.achievementId, a.name)),
    // The game files' entries are filtered when each file is built, by the rule of that day; a confirmed entry ("[DNT]
    // Test") or one a newer rule catches ("DNT Test Reputation") is filtered here, as the catalog index filters it.
    factions: merge(base.factions, agreed?.factions, reported?.factions, read.state?.catalog.f).filter((f) => !isDevelopmentItemName(f.name)),
    titles: merge(base.titles, agreed?.titles, reported?.titles, read.state?.catalog.t).filter((t) => !isDevelopmentItemName(t.name)),
    chains: merge(base.chains, agreed?.chains, reported?.chains, read.state?.catalog.q).filter((c) => !isDevelopmentItemName(c.name)),
    dataAsOf: read.state ? read.dataAsOf : null,
    base: base.available,
    confirmations: read.state !== null,
  };
});

/** `4-ten-quests`: the id, then the name's words. A name with no letters or digits leaves the bare id. */
export function idSegment(id: number, name: string): string {
  const words = slugify(name);
  return words ? `${id}-${words}` : String(id);
}
const segment = idSegment;
export const achievementHref = (id: number, name: string) => `/database/achievements/${segment(id, name)}`;

/** An achievement's points in words. WoW: Forever's files give nearly every one 0, so 0 reads as none, never "0 points". */
export const NO_POINTS = "No points in this game";
export const pointsText = (points: number) => (points === 0 ? NO_POINTS : `${points} ${points === 1 ? "point" : "points"}`);
export const factionHref = (id: number, name: string) => `/database/factions/${segment(id, name)}`;
/** The `%s` in a game-file title name: where the game puts the character's name. */
const NAME_SLOT = /%s/g;
/** The made-up character name a title is shown with. It reads as an example; `<Name>` read as a page that failed to fill it in. */
export const SAMPLE_NAME = "Yourname";
/** A title as the database shows it, with the sample name where the game puts the character's: "Sergeant Yourname". */
export const titleDisplayName = (name: string) => name.replace(NAME_SLOT, SAMPLE_NAME).trim();
/** The slug leaves the name slot out: `144-bloodsail-admiral`, not `144-bloodsail-admiral-s`. */
export const titleHref = (id: number, name: string) => `/database/titles/${segment(id, name.replace(NAME_SLOT, " "))}`;
export const chainHref = (id: number, name: string) => `/database/quest-chains/${segment(id, name)}`;

/** What the collections tool needs before it can show a character's progress; the tool and the entry pages say it alike. */
export const TRACKER_NEEDS = "Progress needs the addon's completion tracker (on in a new install; older installs keep their choice) and an upload that shares your collection ownership.";

/**
 * What the game files say of a faction beyond its name: the parent they name for it, and whether they name it as
 * another faction's parent (a header of the reputation pane). Null when the file could not be read.
 */
export function factionInFiles(id: number): { parent: { id: number; name: string } | null; header: boolean } | null {
  let factions: typeof CLIENT_FACTIONS.factions;
  try { factions = CLIENT_FACTIONS.factions; } catch { return null; }
  const row = factions.find((f) => f.id === id);
  if (!row) return null;
  const parent = row.parentId === undefined ? undefined : factions.find((f) => f.id === row.parentId);
  return { parent: parent ? { id: parent.id, name: parent.name } : null, header: factions.some((f) => f.parentId === id) };
}

/** The factions the game files name this one as parent of, that have a reputation pane slot (and so a page); [] when none or unreadable. */
export function factionChildren(id: number): { id: number; name: string }[] {
  try {
    return CLIENT_FACTIONS.factions.filter((f) => f.parentId === id && f.shown).map((f) => ({ id: f.id, name: f.name }));
  } catch { return []; }
}

/**
 * Where a title goes, from the `%s` the game fills with the character's name: before it (a prefix, "Private %s") or after
 * it (a suffix, "%s the Alchemist"). Null for a name with no slot: the files do not say.
 */
export function titlePlacement(name: string): "prefix" | "suffix" | null {
  const at = name.indexOf("%s");
  if (at < 0) return null;
  return name.slice(at + 2).trim() ? "suffix" : name.slice(0, at).trim() ? "prefix" : null;
}

/** A title's words without the name slot, for matching and sorting: "Corporal %s" and "Corporal" are both "Corporal". */
export const titleWords = (name: string) => name.replace(NAME_SLOT, " ").replace(/^[\s,]+|[\s,]+$/g, "").replace(/\s+/g, " ");

/**
 * The title list's rows: players report a title under the game's own id with its words alone ("Corporal", 9) while the
 * files list it under their row id with its slot ("Corporal %s", 1259). A confirmed title and the files' row of the same
 * words are one row: the confirmed id and mark, the files' name (so its kind). Words the files list more than once
 * ("Sergeant %s", Alliance and Horde) pair only when as many reported titles carry them, in id order; else both stay.
 */
export function titleRows(titles: readonly Listed<TitleEntry>[]): TitleListRow[] {
  const { named, folded } = foldTitles(titles);
  return titles.filter((t) => !folded.has(t)).map((t) => {
    const files = named.get(t);
    return files ? { ...t, name: files.name, filesId: files.titleId } : { ...t, filesId: t.confirmed ? null : t.titleId };
  });
}

/** A title list row: `filesId` is the files' own row for it (its id when only the files list it), or null when none matched. */
export type TitleListRow = Listed<TitleEntry> & { filesId: number | null };

/**
 * The side of a PvP rank title, by the files' row: CharTitles lists the Alliance ladder (Private to Grand Marshal,
 * 1258-1270, and Knight-Captain, 1309) and the Horde ladder (Scout to High Warlord, 1271-1284) as separate rows, so
 * "Sergeant %s" is there twice. Null for any other row: the files give no side.
 */
export function titleSide(filesId: number | null): "Alliance" | "Horde" | null {
  if (filesId === null) return null;
  if ((filesId >= 1258 && filesId <= 1270) || filesId === 1309) return "Alliance";
  return filesId >= 1271 && filesId <= 1284 ? "Horde" : null;
}

/** The id of the title a game-files row merged into (titleRows), so its page can send readers to the one the list links. */
export function titleMergedInto(titles: readonly Listed<TitleEntry>[], id: number): Listed<TitleEntry> | null {
  for (const [files, into] of foldTitles(titles).folded) if (files.titleId === id) return { ...into, name: files.name };
  return null;
}

function foldTitles(titles: readonly Listed<TitleEntry>[]) {
  const files = new Map<string, Listed<TitleEntry>[]>();
  for (const t of titles) if (!t.confirmed && t.name.includes("%s")) files.set(titleWords(t.name), [...(files.get(titleWords(t.name)) ?? []), t]);
  const reported = new Map<string, Listed<TitleEntry>[]>();
  for (const t of titles) if (t.confirmed && !t.name.includes("%s")) reported.set(titleWords(t.name), [...(reported.get(titleWords(t.name)) ?? []), t]);
  const named = new Map<Listed<TitleEntry>, Listed<TitleEntry>>();
  const folded = new Map<Listed<TitleEntry>, Listed<TitleEntry>>();
  for (const [words, list] of reported) {
    const match = files.get(words);
    if (!match || match.length !== list.length) continue;
    const byId = (a: Listed<TitleEntry>, b: Listed<TitleEntry>) => a.titleId - b.titleId;
    const pieces = [...match].sort(byId);
    [...list].sort(byId).forEach((t, i) => { named.set(t, pieces[i]!); folded.set(pieces[i]!, t); });
  }
  return { named, folded };
}

/**
 * The achievement list's rows: the files carry some achievements twice under two ids with the same name, description,
 * category and criteria ("Novice Spelunker" 62031 and 64016). Those are one achievement: the confirmed row stays (else the
 * lowest id) and a files-only twin folds into it. Two confirmed twins both stay: players reported each.
 */
export function achievementRows(list: readonly Listed<AchievementEntry>[]): Listed<AchievementEntry>[] {
  const folded = foldAchievements(list);
  return list.filter((a) => !folded.has(a));
}

/** The achievement a files-only twin folded into (achievementRows), so its page can send readers to the listed one. */
export function achievementMergedInto(list: readonly Listed<AchievementEntry>[], id: number): Listed<AchievementEntry> | null {
  for (const [twin, into] of foldAchievements(list)) if (twin.achievementId === id) return into;
  return null;
}

function foldAchievements(list: readonly Listed<AchievementEntry>[]): Map<Listed<AchievementEntry>, Listed<AchievementEntry>> {
  const folded = new Map<Listed<AchievementEntry>, Listed<AchievementEntry>>();
  let files: typeof CLIENT_ACHIEVEMENTS.achievements;
  try { files = CLIENT_ACHIEVEMENTS.achievements; } catch { return folded; }
  const twins = new Map<string, Listed<AchievementEntry>[]>();
  for (const a of list) {
    const f = files[String(a.achievementId)];
    if (!f) continue;
    const key = JSON.stringify([f.title, f.description ?? "", f.category ?? null, f.criteria.map((c) => c.text)]);
    twins.set(key, [...(twins.get(key) ?? []), a]);
  }
  for (const group of twins.values()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || a.achievementId - b.achievementId);
    for (const twin of sorted.slice(1)) if (!twin.confirmed) folded.set(twin, sorted[0]!);
  }
  return folded;
}

/** The files' own name for a title id (with its `%s`), or null when the file is unreadable or does not list it. */
export function titleFilesName(id: number): string | null {
  try { return CLIENT_TITLES.titles.find((t) => t.id === id)?.name ?? null; } catch { return null; }
}

/** A header the files list without a standing of its own: no player reported one, so its page is noindex and out of the sitemap. */
export const factionHeaderOnly = (entry: Listed<FactionEntry>): boolean => !entry.confirmed && (factionInFiles(entry.factionId)?.header ?? false);

/** The id in an `<id>-<slug>` segment, or null when the segment does not start with one. */
export function parseSegment(value: string): number | null {
  const m = /^([1-9]\d{0,8})(?:-[a-z0-9-]*)?$/.exec(value);
  return m ? Number(m[1]) : null;
}
