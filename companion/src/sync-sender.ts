import { parseBossKillRow, type BossKillRow } from "../../web/src/lib/boss-kill-sync";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseEverlootLua } from "../../web/src/lib/sv-parse";
import { linkRealmKey } from "../../web/src/lib/character-links";
import { currentLockoutRows, equipmentConditionOwned, equipmentConditionSnapshot, parseSyncRow, SYNC_CHARACTERS_PER_REQUEST, SYNC_ROWS_PER_REQUEST, type SyncCategory, type SyncRow } from "@everloot/protocol/private-sync";
import { receiptKeyForSite, type SentState } from "./sent-state";

/**
 * Private sync: sends the player's own linked characters' rows to the account's sync endpoint,
 * POST /api/me/characters/sync, with the account key, and nowhere else. The upload never carries lockout_owned,
 * boss_kill_owned or wealth_owned (web/src/lib/upload-batches.ts keeps them on the computer); this is the only sender of them.
 *
 * Private sync sends lockouts, boss kills, titles, lifetime gold, and slot condition, which Blizzard's API does not show.
 * Blizzard's character API supplies the rest (docs/design/specs/2026-11-17-blizzard-api-first.md), so the
 * gear, talents, professions, stats, pvp and reputations categories and the achievement rows of the achievements
 * category are no longer sent, even from a file an older addon wrote them into.
 *
 * Only characters this file linked are sent: the character_link rows `/everloot link` wrote name them, and their
 * completionKey ties the completion module's rows (characterKey) to that name and realm.
 *
 * The site keeps a category only when the account holds that character's live link and turned the category's sync
 * on. Whatever it answers for a capture (kept, already had, older, sync off, not linked), the same capture is not sent
 * again; a changed one is. Opt-in categories answered "sync off" are not sent for that
 * character for a few hours while the app runs, even when it changed, and nothing is said; then it is asked about again,
 * in case the player turned it on. A request that fails leaves its captures to go next run.
 */

export interface SyncSendOptions {
  /** Site origin, e.g. https://everloot.app. */
  endpoint: string;
  /** The account key checked against this site, or null when the app is not signed in to it: then nothing is sent. */
  key: string | null;
  state: SentState;
  fetch?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}

export interface SyncSendResult {
  /** Characters the site kept (or already had) at least one category of. */
  synced: string[];
  /** The categories the site kept (or already had) of any character this run. */
  categories: SendCategory[];
  /** Characters whose every category sent has its sync off on the site. */
  syncOff: string[];
  /** Characters the account holds no live link for. */
  notLinked: string[];
  /** Characters the site would not take: the class differs from the link's, or the rows are not one character. */
  refused: string[];
  /** Characters not answered this run: they go again next run. */
  waiting: number;
  /** One category of one character over the request limit: not sent. */
  tooLarge: number;
  /** Why captures wait, when a whole request did not go through. */
  problem: string | null;
}

/**
 * Answered captures are kept apart from the intake's and the links' receipts: one key per site and character, holding
 * `category|hash` of the last answered capture of each category. Two files that share an install id (a copied WTF
 * folder) each keep their own characters' answers.
 */
export const syncReceiptKey = (installId: string, endpoint: string, character: string) => `sync|${receiptKeyForSite(installId, endpoint)}|${character}`;

export type SendCategory = SyncCategory | "boss_kills";
type SendRow = SyncRow | BossKillRow;
/** The kinds sync sends, each keyed by the completion module's characterKey. */
const CATEGORY_OF: Record<string, SendCategory> = {
  boss_kill_owned: "boss_kills", lockout_owned: "raids", lockout_snapshot_owned: "raids", title_owned: "achievements", wealth_owned: "gold",
  equipment_condition_owned: "equipment_condition",
};

/** A site that asked to wait, by origin: nothing goes to it before then. Kept while the app runs. */
const waitUntil = new Map<string, number>();
/** Categories that start off: "sync off" is the expected answer, so it is held back a while and not reported. */
const OPT_IN: ReadonlySet<SendCategory> = new Set(["gold"]);
/** How long an opt-in category answered "sync off" waits before it is sent again. */
const CONSENT_RECHECK_MS = 6 * 60 * 60_000;
/** Per sent-state: `origin|character|category` answered "sync off", and until when it is held back. Kept while the app runs. */
const offUntil = new WeakMap<SentState, Map<string, number>>();

interface Capture { category: SendCategory; records: SendRow[]; entry: string }
interface Character { id: string; label: string; name: string; realm: string; surname?: string; captures: Capture[] }
interface Group { character: Character; captures: Capture[] }

const characterId = (name: string, realm: string) => `${name.toLowerCase()}-${linkRealmKey(realm)}`;
const hashOf = (records: readonly SendRow[]) => createHash("sha256").update(JSON.stringify(records)).digest("hex").slice(0, 32);

/** The file's linked characters with their rows by category, in file order. */
function charactersOf(records: Array<Record<string, unknown>>, roster: unknown, installId: string): Character[] {
  // The newest link row names each character; its completionKey ties the keyed rows to it.
  const links = new Map<string, { name: string; realm: string; key: string; at: string }>();
  for (const r of records) {
    if (r.kind !== "character_link" || typeof r.name !== "string" || typeof r.realm !== "string" || typeof r.completionKey !== "string") continue;
    const id = characterId(r.name, r.realm.trim());
    const at = typeof r.capturedAt === "string" ? r.capturedAt : "";
    const had = links.get(id);
    if (!had || at >= had.at) links.set(id, { name: r.name, realm: r.realm.trim(), key: r.completionKey, at });
  }
  const byKey = new Map([...links].map(([id, l]) => [l.key, id]));
  const rows = new Map<string, SendRow[]>();
  for (const r of records) {
    const kind = String(r.kind);
    if (kind === "equipment_condition_owned" || !Object.hasOwn(CATEGORY_OF, kind)) continue;
    const id = typeof r.characterKey === "string" ? byKey.get(r.characterKey) : undefined;
    if (!id || !links.has(id)) continue;
    // Only a row the endpoint reads goes; it gets the row as the schema reads it, with nothing else of the file.
    const row = parseSyncRow(r) ?? parseBossKillRow(r);
    if (!row) continue;
    const list = rows.get(id) ?? [];
    list.push(row);
    rows.set(id, list);
  }
  const out: Character[] = [];
  for (const [id, link] of links) {
    const mine = rows.get(id) ?? [];
    const entry = (roster as Record<string, { name?: unknown; realm?: unknown; surname?: unknown; class?: unknown; level?: unknown; equipmentCondition?: unknown }> | null)?.[link.key];
    const sameCharacter = entry?.name === link.name && typeof entry.realm === "string" && linkRealmKey(entry.realm) === linkRealmKey(link.realm);
    const equipment = sameCharacter ? equipmentConditionSnapshot.safeParse(entry.equipmentCondition) : null;
    if (equipment?.success && equipment.data.serverClock) {
      const row = equipmentConditionOwned.safeParse({ kind: "equipment_condition_owned", installId, characterKey: link.key,
        class: entry?.class, level: entry?.level, capturedAt: new Date(equipment.data.observedAt * 1000).toISOString(), slots: equipment.data.slots });
      if (row.success) mine.push(row.data);
    }
    if (!mine.length) continue;
    const candidate = typeof entry?.surname === "string" ? entry.surname.normalize("NFC") : "";
    const surname = sameCharacter && /^\p{L}{2,24}$/u.test(candidate) ? candidate : undefined;
    const captures: Capture[] = [];
    for (const category of ["raids", "achievements", "boss_kills", "gold", "equipment_condition"] as const) {
      const records = category === "raids" ? currentLockoutRows(mine.filter((row) => row.kind !== "boss_kill_owned"))
        : mine.filter((r) => CATEGORY_OF[r.kind] === category);
      if (!records.length) continue;
      captures.push({ category, records, entry: `${category}|${hashOf(records)}${category === "boss_kills" && surname ? `|${surname}` : ""}` });
    }
    out.push({ id, label: `${link.name} of ${link.realm}`, name: link.name, realm: link.realm, surname, captures });
  }
  return out;
}

/** Captures into requests within the endpoint's limits. A character may span two requests, by category. */
function requestsOf(characters: readonly Character[], result: SyncSendResult): Group[][] {
  const requests: Group[][] = [];
  let current: Group[] = [];
  let rows = 0;
  for (const character of characters) {
    let group: Group | null = null;
    for (const capture of character.captures) {
      const n = capture.records.length;
      if (n > SYNC_ROWS_PER_REQUEST) { result.tooLarge++; continue; }
      if (rows + n > SYNC_ROWS_PER_REQUEST || (!group && current.length >= SYNC_CHARACTERS_PER_REQUEST)) {
        requests.push(current);
        current = [];
        rows = 0;
        group = null;
      }
      if (!group) { group = { character, captures: [] }; current.push(group); }
      group.captures.push(capture);
      rows += n;
    }
  }
  if (current.length) requests.push(current);
  return requests;
}

/** When a 429's Retry-After lets the next request go: seconds or an HTTP date. */
function retryAt(header: string | null, now: number): number {
  const value = header?.trim() ?? "";
  if (/^\d+$/.test(value)) return now + Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? date : now;
}

/** Why a whole request was turned away. */
function problemOf(status: number): string {
  if (status === 401) return "everloot.app refused your account key; it may have been revoked. Sign in again under Settings > Account.";
  if (status === 403) return "make a key with \"Sync my linked characters\" on everloot.app and sign in with it under Settings > Account.";
  if (status === 429) return "everloot.app asked to wait. Your characters sync again later.";
  return `everloot.app could not sync characters right now (HTTP ${status}). They go again next time.`;
}

type Answer = { index?: unknown; result?: unknown; categories?: unknown };

export async function sendSync(file: string, options: SyncSendOptions): Promise<SyncSendResult> {
  const result: SyncSendResult = { synced: [], categories: [], syncOff: [], notLinked: [], refused: [], waiting: 0, tooLarge: 0, problem: null };
  // No key for this site, no sync: making a key with "Sync my linked characters" is the player's opt-in.
  if (!options.key) return result;
  const origin = new URL(options.endpoint).origin;
  const now = options.now ?? Date.now;
  if ((waitUntil.get(origin) ?? 0) > now()) return result;
  const text = readFileSync(file, "utf8");
  // Without a link row no character can be named; skip the parse.
  if (!text.includes("character_link")) return result;
  const parsed = parseEverlootLua(text, true);
  const receiptKey = (c: Character) => syncReceiptKey(parsed.installId, options.endpoint, c.id);
  const characters = charactersOf(parsed.records, parsed.roster, parsed.installId);
  // Only the current capture of each category is remembered; older answers are dropped.
  for (const c of characters) options.state.keepOnly(receiptKey(c), new Set(c.captures.map((x) => x.entry)));
  const held = offUntil.get(options.state) ?? new Map<string, number>();
  offUntil.set(options.state, held);
  const heldKey = (c: Character, category: SendCategory) => `${origin}|${c.id}|${category}`;
  const pending = characters
    .map((c) => ({ ...c, captures: c.captures.filter((x) => !options.state.has(receiptKey(c), x.entry) && (held.get(heldKey(c, x.category)) ?? 0) <= now()) }))
    .filter((c) => c.captures.length);
  if (!pending.length) return result;

  const url = new URL("/api/me/characters/sync", origin).href;
  const send = options.fetch ?? fetch;
  const keptCategories = new Set<SendCategory>();
  const kept = new Set<string>(), off = new Set<string>(), notLinked = new Set<string>(), refused = new Set<string>(), waiting = new Set<string>();
  const requests = requestsOf(pending, result);
  for (let n = 0; n < requests.length; n++) {
    const batch = requests[n]!;
    const rest = () => new Set(requests.slice(n).flat().map((g) => g.character.label));
    let response: Response, body: { characters?: unknown } | null;
    try {
      response = await send(url, {
        method: "POST",
        headers: { authorization: `Bearer ${options.key}`, "content-type": "application/json", "user-agent": "everloot-desktop" },
        body: JSON.stringify({ characters: batch.map((g) => ({ name: g.character.name, realm: g.character.realm,
          surname: g.captures.some((x) => x.category === "boss_kills") ? g.character.surname : undefined, records: g.captures.flatMap((x) => x.records) })) }),
        redirect: "error",
        signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
      });
      body = await response.json().catch(() => null);
    } catch {
      for (const label of rest()) waiting.add(label);
      result.problem = "could not reach everloot.app. Your characters sync next time.";
      break;
    }
    // The site's switch is off: nothing more goes this run, and nothing is said.
    if (response.status === 404) break;
    const answers = Array.isArray(body?.characters) ? (body.characters as Answer[]) : null;
    if (!answers || (response.status !== 200 && response.status !== 503)) {
      for (const label of rest()) waiting.add(label);
      if (response.status === 429) waitUntil.set(origin, retryAt(response.headers.get("retry-after"), now()));
      result.problem = problemOf(response.status);
      break;
    }
    batch.forEach((group, index) => {
      const answer = answers.find((a) => a?.index === index);
      const label = group.character.label;
      const answered: string[] = [];
      if (answer?.result === "synced") {
        const outcomes = (answer.categories && typeof answer.categories === "object" ? answer.categories : {}) as Record<string, unknown>;
        for (const capture of group.captures) {
          const outcome = outcomes[capture.category];
          if (outcome === "stored" || outcome === "duplicate" || outcome === "older") { kept.add(label); keptCategories.add(capture.category); }
          // Sync off is not remembered: the player may turn it on later, and the same capture must go then.
          else if (outcome === "no_consent") {
            if (capture.category === "equipment_condition") {
              // Its grant requires a fresh capture. Rechecking this snapshot would only defer the next usable one.
              answered.push(capture.entry);
            } else if (OPT_IN.has(capture.category)) held.set(heldKey(group.character, capture.category), now() + CONSENT_RECHECK_MS);
            else off.add(label);
            continue;
          }
          else { waiting.add(label); continue; }
          // Older sites and sites with Dungeon Progress off acknowledge kills without an identity receipt.
          answered.push(capture.entry);
        }
      } else if (answer?.result === "not_linked") {
        // Not remembered either: a link made or settled later must still get this capture.
        notLinked.add(label);
      } else if (answer?.result === "mismatch" || answer?.result === "invalid") {
        refused.add(label);
        answered.push(...group.captures.map((x) => x.entry));
      } else waiting.add(label);
      if (answered.length) options.state.add(receiptKey(group.character), answered);
    });
  }
  result.synced = [...kept];
  result.categories = [...keptCategories];
  result.syncOff = [...off].filter((l) => !kept.has(l));
  result.notLinked = [...notLinked];
  result.refused = [...refused];
  result.waiting = waiting.size;
  return result;
}

const characters = (n: number) => `${n} ${n === 1 ? "character" : "characters"}`;

/** One line for the app's status, or null when nothing was sent or said. */
export function syncSummary(r: SyncSendResult): string | null {
  const parts = [
    r.synced.length ? `synced ${characters(r.synced.length)}` : "",
    r.syncOff.length ? `${characters(r.syncOff.length)} not synced: turn sync on for ${r.syncOff.length === 1 ? "it" : "them"} on everloot.app` : "",
    r.notLinked.length ? `${r.notLinked.join(", ")} not linked to your account` : "",
    r.refused.length ? `${r.refused.join(", ")} not synced: the site did not match ${r.refused.length === 1 ? "it" : "them"} to the link` : "",
    r.tooLarge ? `${r.tooLarge} sync ${r.tooLarge === 1 ? "category" : "categories"} too large to send` : "",
    r.problem ? `sync: ${r.problem}` : r.waiting ? `${characters(r.waiting)} ${r.waiting === 1 ? "syncs" : "sync"} next time` : "",
  ].filter(Boolean);
  return parts.length ? parts.join("; ") : null;
}
