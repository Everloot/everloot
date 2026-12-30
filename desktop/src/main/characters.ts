import { characterPath, rulesetOf } from "../../../web/src/lib/player-pages";
import { parseEverlootLua, parseEverlootTable } from "../../../web/src/lib/sv-parse";
import { savedInventory } from "../../../companion/src/inventory-sender";
import { readOnyxiaObservation } from "../../../companion/src/bridge/raid-readiness";
import { equipmentConditionSnapshot } from "../../../packages/protocol/src/equipment-condition";
import { currentLockoutRows, parseSyncRow } from "../../../packages/protocol/src/private-sync";
import { DAY_MS, directionOf, periodStart } from "../shared/ledger";
import type { CharacterDetails, CharacterQuestLog, CharacterRow, CharactersInfo, ProgressRow } from "../shared/types";

/**
 * What the addon knows about the player's own characters, read from the save file and shown only
 * here. This is the named data the upload never sends from the app (gold, progress); it stays
 * on the machine unless the player shares it on the website with a verified grant. Local roster summaries are
 * separate from the retired gear, talent, achievement, reputation and quest record kinds.
 */

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export const HISTORY_POINTS = 60;
// In and out follow the addon's ledger (addon/modules/ledger.lua, mirrored in shared/ledger.ts): `vendor` is money
// in, since the addon writes it only for gold gained at a merchant (addon/modules/gold.lua); `vendor_spend` is out.
// The nine uploaded categories read the same way on the website ledger (kb/src/gold-ledger.ts).
const WEEK_DAYS = 7;
const MONEY_DAYS = 30;
const RECEIPTS = 12;

/** Keeps at most `max` points of a series, always the first and the last. */
export function thin<T>(points: T[], max = HISTORY_POINTS): T[] {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]);
}

export function summarizeCharacters(text: string, now = Date.now()): CharactersInfo {
  const { ledger, roster, inventory, inventoryCapture } = parseEverlootTable(text);
  return charactersAt(collectCharacters(parseEverlootLua(text).records, { ledger, roster, inventory, inventoryCapture }), now);
}

type MoneyEvent = { at: string; ms: number; category: string; copper: number; direction: "in" | "out" };

/**
 * The part of the summary that depends on the file alone, kept per write by saveFacts. Its rows are shared between
 * calls and not changed after; charactersAt adds what depends on the time of the call.
 */
export interface CharacterBase extends CharactersInfo { money: Map<string, MoneyEvent[]> }

/**
 * Tables beside the records, joined by the same opaque character key inside one account's save.
 */
export interface LocalTables { ledger?: unknown; roster?: unknown; inventory?: unknown; inventoryCapture?: unknown }

type LedgerEvent = MoneyEvent & { key: string; character: string; realm: string };

const whole = (v: unknown, least: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= least;
const savedNumber = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
const savedDate = (v: unknown): string | null => whole(v, 1) && v <= 2_147_483_647 ? new Date(v * 1000).toISOString() : null;
const object = (v: unknown): Record<string, unknown> | undefined =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
const ROSTER_STATS = ["strength", "agility", "stamina", "intellect", "spirit", "armor", "health", "resource",
  "attackPower", "rangedAttackPower", "spellPower", "healing", "crit", "spellCrit", "dodge", "parry", "block"] as const;

function savedQuestLog(value: unknown): CharacterQuestLog | undefined {
  const row = object(value);
  const capturedAt = savedDate(row?.observedAt);
  const entries = row?.quests;
  if (!capturedAt || !Array.isArray(entries) || entries.length > 100) return undefined;
  const seen = new Set<number>();
  const quests = entries.flatMap((entry: unknown) => {
    const quest = object(entry), id = quest?.id, title = str(quest?.title).trim();
    if (!whole(id, 1) || id > 2_000_000_000 || !title || title.length > 160 || seen.has(id)) return [];
    seen.add(id);
    const rawObjectives = Array.isArray(quest?.objectives) && quest.objectives.length <= 20 ? quest.objectives : undefined;
    const objectives = rawObjectives?.flatMap((entry: unknown) => {
      const objective = object(entry), text = str(objective?.text).trim();
      if (!text || text.length > 240 || typeof objective?.finished !== "boolean") return [];
      const have = whole(objective.have, 0) && objective.have <= 1_000_000 ? objective.have : undefined;
      const need = whole(objective.need, 1) && objective.need <= 1_000_000 ? objective.need : undefined;
      return [{ text, have, need, finished: objective.finished }];
    });
    return [{ id, title, ready: typeof quest?.ready === "boolean" ? quest.ready : undefined,
      objectives: objectives?.length === rawObjectives?.length ? objectives : undefined }];
  });
  return { capturedAt, complete: row?.complete === true && quests.length === entries.length, quests };
}

/** Only fields the own-character view uses, with no location, macro, or mail data. */
function rosterDetails(row: Record<string, unknown>, stock: unknown): CharacterDetails {
  const stats: CharacterDetails["stats"] = {};
  const savedStats = object(row.stats);
  for (const stat of ROSTER_STATS) {
    const value = savedNumber(savedStats?.[stat]);
    if (value !== null) stats[stat] = value;
  }
  const professions = Array.isArray(row.professions) ? row.professions.slice(0, 6).flatMap((v: unknown) => {
    const p = object(v), name = str(p?.name).slice(0, 60), rank = p?.rank, maxRank = p?.maxRank;
    return name && whole(rank, 0) && whole(maxRank, 1) && maxRank <= 1000 && rank <= maxRank ? [{ name, rank, maxRank }] : [];
  }) : null;
  const condition = equipmentConditionSnapshot.safeParse(row.equipmentCondition);
  const fire = object(row.fireResistance);
  const fireAt = savedDate(fire?.observedAt);
  const onyxia = readOnyxiaObservation(row.onyxia);
  const onyxiaAt = savedDate(object(row.onyxia)?.observedAt);
  const questLog = savedQuestLog(row.questLog);
  return {
    className: str(row.className || row.class), race: str(row.race), faction: str(row.faction), level: savedNumber(row.level),
    xp: savedNumber(row.xp), xpMax: savedNumber(row.xpMax), rested: savedNumber(row.rested),
    itemLevel: savedNumber(row.itemLevel), itemLevelSource: row.itemLevelSource === "occupied" || row.itemLevelSource === "equipped" ? row.itemLevelSource : null,
    ...(condition.success ? { equipmentCondition: {
      capturedAt: new Date(condition.data.observedAt * 1000).toISOString(), slots: condition.data.slots,
    } } : {}),
    ...(fireAt && whole(fire?.value, 0) && fire.value <= 1_000_000 ? { fireResistance: { value: fire.value, capturedAt: fireAt } } : {}),
    ...(onyxia && onyxiaAt ? { onyxia: { ...onyxia, capturedAt: onyxiaAt } } : {}),
    ...(questLog ? { questLog } : {}),
    seenAt: savedDate(row.lastSeen), statsAt: savedDate(row.statsSeen), stats, professions,
    inventory: savedInventory(stock).map(({ location, capturedAt, items }) => ({
      location, capturedAt, distinctItems: items.length, totalItems: items.reduce((total, item) => total + item.count, 0),
    })),
  };
}

/**
 * The ledger's money events as the rows the Gold tab counts, each with its character's name and realm from the
 * roster. A row the roster cannot name, or that does not read cleanly, is left out, as the addon leaves out an
 * uploaded row it cannot key (addon/modules/ledger.lua, recordRows).
 */
function ledgerEvents({ ledger, roster }: LocalTables): LedgerEvent[] {
  const events = ledger && typeof ledger === "object" ? (ledger as { events?: unknown }).events : undefined;
  if (!Array.isArray(events) || !roster || typeof roster !== "object" || Array.isArray(roster)) return [];
  const rows = roster as Record<string, unknown>;
  const out: LedgerEvent[] = [];
  for (const e of events as unknown[]) {
    if (!e || typeof e !== "object") continue;
    const { key, at, category, copper } = e as Record<string, unknown>;
    const who = typeof key === "string" ? rows[key] : undefined;
    const character = who && typeof who === "object" ? str((who as Record<string, unknown>).name) : "";
    const realm = who && typeof who === "object" ? str((who as Record<string, unknown>).realm) : "";
    if (!character || !realm || !whole(at, 0) || !whole(copper, 1) || !str(category)) continue;
    const ms = at * 1000;
    const cat = str(category);
    out.push({ key: key as string, character, realm, at: new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z"), ms, category: cat, copper, direction: directionOf(cat) });
  }
  return out;
}

/** The roster keys that carry each name and realm ("name\0realm"), from the file's local roster. */
function keysByName(roster: unknown): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!roster || typeof roster !== "object" || Array.isArray(roster)) return out;
  for (const [key, who] of Object.entries(roster as Record<string, unknown>)) {
    const name = who && typeof who === "object" ? `${str((who as Record<string, unknown>).name)}\0${str((who as Record<string, unknown>).realm)}` : "";
    if (name !== "\0") out.set(name, [...(out.get(name) ?? []), key]);
  }
  return out;
}

/**
 * Everything in the summary but the last seven days, the 30 days and the receipts, from records already read.
 * A row is one character: a roster key, or an install id with a name and realm when the roster cannot tell which
 * key a record belongs to. Records join a roster key's row only when the roster names exactly one key that way.
 * Money comes from the ledger when the file has one; `money_event` records count only from before the ledger's
 * oldest event, the way the Gold tab reads them, so a file from before the ledger still shows its money.
 */
export function collectCharacters(records: Array<Record<string, unknown>>, local: LocalTables = {}): CharacterBase {
  const ledger = ledgerEvents(local);
  const ledgerFrom = ledger.reduce((min, e) => Math.min(min, e.ms), Infinity);
  const byName = keysByName(local.roster);
  const named = new Map<string, CharacterRow>();
  const keyed = new Map<string, ProgressRow>();
  const money = new Map<string, MoneyEvent[]>();
  const row = (r: Record<string, unknown>, key?: string): CharacterRow | null => {
    const character = str(r.character), realm = str(r.realm);
    if (!character || !realm) return null;
    const keys = byName.get(`${character}\0${realm}`) ?? [];
    const id = key ? `key:${key}` : keys.length === 1 ? `key:${keys[0]}` : `install:${str(r.installId)}\0${character}\0${realm}`;
    let c = named.get(id);
    if (!c) { c = { id, character, realm, gold: null, peakGold: null, spent: {}, earned: {}, history: [], week: { earned: 0, spent: 0 }, days: [], receipts: [] }; named.set(id, c); }
    return c;
  };
  const prog = (r: Record<string, unknown>): ProgressRow | null => {
    const key = str(r.characterKey);
    if (!key) return null;
    let p = keyed.get(key);
    if (!p) { p = { key, class: str(r.class) || "?", level: num(r.level), titles: 0, missingTitles: null, linkedAs: null, lockouts: [] }; keyed.set(key, p); }
    if (num(r.level) > p.level) p.level = num(r.level);
    if (str(r.class)) p.class = str(r.class);
    return p;
  };
  const titles = new Map<string, Set<number>>();
  const lockouts = new Map<string, Array<Record<string, unknown>>>();
  // Every title the file's catalog rows list, and the newest link row for each completion key.
  const catalog = new Set<number>();
  const links = new Map<string, { name: string; realm: string; at: string }>();
  for (const r of records) {
    switch (r.kind) {
      case "gold_snapshot": {
        const c = row(r); if (!c) break;
        c.gold = num(r.currentCopper); c.peakGold = Math.max(c.peakGold ?? 0, num(r.peakCopper));
        if (str(r.capturedAt)) c.history.push({ at: str(r.capturedAt), copper: num(r.currentCopper) });
        break;
      }
      case "money_event": {
        const at = Date.parse(str(r.capturedAt));
        // With a ledger, an uploaded row counts only when it is dated before the ledger's first event.
        if (ledger.length && !(Number.isFinite(at) && at < ledgerFrom)) break;
        const c = row(r); if (!c) break;
        const cat = str(r.category), copper = num(r.copper);
        const direction = directionOf(cat);
        const bucket = direction === "out" ? c.spent : c.earned;
        bucket[cat] = (bucket[cat] ?? 0) + copper;
        if (Number.isFinite(at)) {
          const id = c.id;
          const list = money.get(id) ?? [];
          list.push({ at: str(r.capturedAt), ms: at, category: cat, copper, direction });
          money.set(id, list);
        }
        break;
      }
      case "title_catalog": if (num(r.titleId) > 0) catalog.add(num(r.titleId)); break;
      case "character_link": {
        const key = str(r.completionKey), name = str(r.name), realm = str(r.realm).trim(), at = str(r.capturedAt);
        if (!key || !name || !realm) break;
        const had = links.get(key);
        if (!had || at >= had.at) links.set(key, { name, realm, at });
        break;
      }
      case "title_owned": { const p = prog(r); if (!p) break; const s = titles.get(p.key) ?? new Set<number>(); for (const id of (Array.isArray(r.titleIds) ? r.titleIds : []) as unknown[]) s.add(num(id)); titles.set(p.key, s); break; }
      case "lockout_owned":
      case "lockout_snapshot_owned": {
        const key = str(r.characterKey);
        if (!key) break;
        const rows = lockouts.get(key) ?? [];
        rows.push(r);
        lockouts.set(key, rows);
        break;
      }
      default: break;
    }
  }
  for (const group of lockouts.values()) {
    const markers = group.filter((row) => row.kind === "lockout_snapshot_owned");
    let rows = group;
    if (markers.length) {
      const parsed = group.flatMap((row) => { const accepted = parseSyncRow(row); return accepted ? [accepted] : []; });
      const p = prog(markers[0]!);
      if (parsed.filter((row) => row.kind === "lockout_snapshot_owned").length !== markers.length) continue;
      const selected = currentLockoutRows(parsed);
      const marker = selected.find((row) => row.kind === "lockout_snapshot_owned");
      if (marker) {
        const captured = Date.parse(marker.capturedAt);
        const members = group.filter((row) => row.kind === "lockout_owned" && row.installId === marker.installId && Date.parse(str(row.capturedAt)) === captured);
        if (members.length !== marker.lockoutCount) continue;
        if (p) p.lockoutsCapturedAt = new Date(captured).toISOString();
      }
      rows = selected;
    }
    const locks = new Map<string, ProgressRow["lockouts"][number]>();
    let progress: ProgressRow | null = null;
    for (const r of rows) {
      if (r.kind !== "lockout_owned") continue;
      const instance = str(r.instance), killed = r.bossesKilledCount, total = r.bossesTotal, resetAt = str(r.resetAt);
      if (!instance || !whole(killed, 0) || !whole(total, 1) || killed > total || !Number.isFinite(Date.parse(resetAt))) continue;
      progress = prog(r);
      const difficulty = str(r.difficulty);
      const identity = JSON.stringify([whole(r.instanceId, 1) ? r.instanceId : instance, whole(r.difficultyId, 0) ? r.difficultyId : difficulty]);
      locks.set(identity, { instance, difficulty, killed, total, resetAt });
    }
    if (progress) progress.lockouts = [...locks.values()];
  }
  for (const e of ledger) {
    const c = row(e, e.key); if (!c) continue;
    const bucket = e.direction === "out" ? c.spent : c.earned;
    bucket[e.category] = (bucket[e.category] ?? 0) + e.copper;
    const id = c.id;
    const list = money.get(id) ?? [];
    list.push({ at: e.at, ms: e.ms, category: e.category, copper: e.copper, direction: e.direction });
    money.set(id, list);
  }
  for (const [key, p] of keyed) {
    const owned = titles.get(key) ?? new Set<number>();
    p.titles = owned.size;
    p.missingTitles = catalog.size ? [...catalog].filter((id) => !owned.has(id)).length : null;
    const link = links.get(key);
    p.linkedAs = link ? { name: link.name, realm: link.realm, path: characterPath(rulesetOf(link.realm), link.realm, link.name) } : null;
  }
  const inventory = local.inventoryCapture === true ? object(local.inventory) : undefined;
  for (const [key, value] of Object.entries(object(local.roster) ?? {})) {
    const roster = object(value);
    if (!roster || !/^[0-9a-f]{8}$/.test(key)) continue;
    const character = row({ character: roster.name, realm: roster.realm }, key);
    if (!character) continue;
    character.gold ??= savedNumber(roster.copper);
    character.peakGold ??= savedNumber(roster.peakCopper);
    character.details = rosterDetails(roster, inventory?.[key]);
    const recorded = keyed.get(key);
    if (recorded) {
      character.progression = {
        titles: titles.has(key) ? recorded.titles : null,
        missingTitles: titles.has(key) ? recorded.missingTitles : null,
        lockouts: recorded.lockouts,
        ...(recorded.lockoutsCapturedAt ? { lockoutsCapturedAt: recorded.lockoutsCapturedAt } : {}),
      };
    }
  }
  for (const c of named.values()) c.history = thin(c.history.sort((a, b) => a.at.localeCompare(b.at)));
  return {
    characters: [...named.values()].sort((a, b) => (b.gold ?? 0) - (a.gold ?? 0)),
    progress: [...keyed.values()].sort((a, b) => b.level - a.level),
    money,
  };
}

/** The summary at `now`: each character's last seven days, 30 days and latest receipts, on a copy of its row. */
export function charactersAt(base: CharacterBase, now = Date.now()): CharactersInfo {
  const start = periodStart(now, MONEY_DAYS);
  const characters = base.characters.map((c) => {
    const all = base.money.get(c.id) ?? [];
    // The Gold tab's "7 days": today and the six whole UTC days before it (addon/modules/ledger.lua, L.Period).
    const weekStart = periodStart(now, WEEK_DAYS);
    const week = { earned: 0, spent: 0 };
    for (const e of all) if (e.ms >= weekStart && e.ms <= now) week[e.direction === "out" ? "spent" : "earned"] += e.copper;
    const events = all.filter((e) => e.ms >= start && e.ms <= now).sort((a, b) => a.ms - b.ms);
    const days = Array.from({ length: MONEY_DAYS }, (_, i) => ({ date: new Date(start + i * DAY_MS).toISOString().slice(0, 10), earned: 0, spent: 0 }));
    const where = new Map(days.map((d, i) => [d.date, i]));
    for (const e of events) {
      const i = where.get(new Date(e.ms).toISOString().slice(0, 10));
      if (i === undefined) continue;
      if (e.direction === "out") days[i].spent += e.copper; else days[i].earned += e.copper;
    }
    const receipts = events.slice(-RECEIPTS).reverse().map((e) => ({ at: e.at, category: e.category, copper: e.copper, direction: e.direction }));
    const progression = c.progression;
    return { ...c, week, days, receipts, ...(progression ? {
      progression: { ...progression, lockouts: progression.lockouts.filter((l) => Date.parse(l.resetAt) > now) },
    } : {}) };
  });
  // A lockout past its reset is over in the game too, whenever the addon last read the list.
  const progress = base.progress.map((p) => ({ ...p, lockouts: p.lockouts.filter((l) => Date.parse(l.resetAt) > now) }));
  return { characters, progress };
}
