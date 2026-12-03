import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validGuildName } from "@everloot/protocol";
import { luaString } from "./bridge/lua";

const ADDON = "EverlootGuildDirectory";
const MAX_BYTES = 2_000_000;
/**
 * How long a written list counts as current. The game reads the file only at login or /reload, so the addon shows the
 * list's age from `generatedAt`; `expiresAt` is written a day ahead for addons 0.3.35 and older, which hide a list once
 * it passes.
 */
const DAY = 86_400;
/** A 429 whose Retry-After is at most this many seconds is waited out within the run; a longer one ends the run. */
export const RETRY_WAIT_MAX = 15;
/**
 * The realm the next run starts from, by addons folder: the first realm a run stopped by a 429 did not ask, so a realm
 * that keeps answering 429 cannot starve the realms after it.
 */
const resumeFrom = new Map<string, string>();

/** Retry-After in seconds (a number or an HTTP date), or null when absent or unreadable. */
function retryAfter(response: Response, nowMs: number): number | null {
  const value = response.headers.get("retry-after")?.trim();
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number(value);
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, Math.ceil((at - nowMs) / 1000)) : null;
}
/** `rosterReadAt`: when Blizzard's guild roster itself was read; absent from a site that predates it, null when unknown. */
type Armory = { read: number; level60: number; itemLevel: number | null; readAt: string; rosterReadAt?: string | null };
type Guild = {
  name: string;
  faction: "alliance" | "horde" | null;
  membersSeen: number | null;
  membersPublished: number | null;
  gear: { average: number; measured: number; roster: number } | null;
  dungeons: { cleared: number; total: number } | null;
  roster: { label: string; count: number }[];
  instances: { name: string; kind: "dungeon" | "raid"; killed: number; total: number }[];
  /** Absent from a site that predates it. */
  armory?: Armory | null;
};
type Directory = { schema: 1; asOf: string | null; capped: boolean; expiresAt: number; generatedAt?: number; guilds: Guild[] };

const count = (n: unknown, max = 100_000): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;
const nullableCount = (n: unknown) => n === null || count(n);
const realmKey = (realm: string) => realm.toLowerCase().replace(/’/g, "'").replace(/[\s-]+/g, " ").trim();
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function validArmory(a: Armory | null | undefined): boolean {
  if (a === undefined || a === null) return true;
  return !!a && count(a.read) && a.read > 0 && count(a.level60, a.read) &&
    (a.itemLevel === null || (Number.isFinite(a.itemLevel) && a.itemLevel > 0 && a.itemLevel <= 10_000)) &&
    typeof a.readAt === "string" && DATE.test(a.readAt) &&
    (a.rosterReadAt === undefined || a.rosterReadAt === null || (typeof a.rosterReadAt === "string" && DATE.test(a.rosterReadAt)));
}

function parseDirectory(raw: unknown, now: number): Directory {
  const data = raw as Partial<Directory> | null;
  if (!data || data.schema !== 1 || typeof data.capped !== "boolean" ||
    (data.asOf !== null && (typeof data.asOf !== "string" || data.asOf.length > 32 || !Number.isFinite(Date.parse(data.asOf)))) ||
    !count(data.expiresAt, now + DAY + 300) || data.expiresAt <= now ||
    (data.generatedAt !== undefined && (!count(data.generatedAt, now + 300) || data.generatedAt < now - DAY)) ||
    !Array.isArray(data.guilds) || data.guilds.length > 200) throw new Error("Invalid guild directory");
  for (const g of data.guilds) {
    if (!g || !validGuildName(g.name) || (g.faction !== null && g.faction !== "alliance" && g.faction !== "horde") ||
      !nullableCount(g.membersSeen) || !nullableCount(g.membersPublished) ||
      (g.gear !== null && (!g.gear || !Number.isFinite(g.gear.average) || g.gear.average <= 0 || g.gear.average > 10_000 ||
        !count(g.gear.roster) || !count(g.gear.measured, g.gear.roster) || g.gear.measured === 0)) ||
      (g.dungeons !== null && (!g.dungeons || !count(g.dungeons.total, 100) || g.dungeons.total === 0 ||
        !count(g.dungeons.cleared, g.dungeons.total))) ||
      !validArmory(g.armory) ||
      !Array.isArray(g.roster) || g.roster.length > 18 ||
      !Array.isArray(g.instances) || g.instances.length > 40) throw new Error("Invalid guild summary");
    for (const entry of g.roster) {
      if (!entry || typeof entry.label !== "string" || entry.label.length < 1 || entry.label.length > 30 ||
        !count(entry.count) || entry.count === 0) throw new Error("Invalid guild roster count");
    }
    for (const i of g.instances) {
      if (!i || typeof i.name !== "string" || i.name.length < 1 || i.name.length > 120 ||
        (i.kind !== "dungeon" && i.kind !== "raid") || !count(i.total, 100) || !count(i.killed, i.total) ||
        i.killed === 0) throw new Error("Invalid guild instance summary");
    }
  }
  return data as Directory;
}

function render(g: Guild) {
  const gear = g.gear ? `{average=${g.gear.average},measured=${g.gear.measured},roster=${g.gear.roster}}` : "nil";
  const dungeons = g.dungeons ? `{cleared=${g.dungeons.cleared},total=${g.dungeons.total}}` : "nil";
  const a = g.armory;
  const armory = a ? `{read=${a.read},level60=${a.level60},itemLevel=${a.itemLevel ?? "nil"},readAt=${luaString(a.readAt)},` +
    `rosterReadAt=${a.rosterReadAt ? luaString(a.rosterReadAt) : "nil"}}` : "nil";
  const roster = g.roster.map((entry) => `{label=${luaString(entry.label)},count=${entry.count}}`).join(",");
  const instances = g.instances.map((i) =>
    `{name=${luaString(i.name)},kind=${luaString(i.kind)},killed=${i.killed},total=${i.total}}`).join(",");
  return `{name=${luaString(g.name)},faction=${g.faction ? luaString(g.faction) : "nil"},` +
    `membersSeen=${g.membersSeen ?? "nil"},membersPublished=${g.membersPublished ?? "nil"},gear=${gear},dungeons=${dungeons},` +
    `armory=${armory},roster={${roster}},instances={${instances}}}`;
}

const HEAD = "EverlootGuildDirectoryDB = {schema=1,realms={\n";
const TAIL = "\n}}\n";

/**
 * Each realm's block in the file the last refresh wrote, by its quoted key, so a realm whose list cannot be fetched now
 * keeps the one it had. Guild lines start with "{", realm blocks with "[".
 */
function previousRows(path: string): Map<string, string> {
  const rows = new Map<string, string>();
  let text: string;
  try { text = readFileSync(path, "utf8"); } catch { return rows; }
  if (!text.startsWith(HEAD) || !text.endsWith(TAIL)) return rows;
  for (const row of text.slice(HEAD.length, -TAIL.length).split(/,\n(?=\[")/)) {
    const key = /^\[("(?:[^"\\\n]|\\.)*")\]=\{/.exec(row)?.[1];
    if (key) rows.set(key, row);
  }
  return rows;
}

/**
 * Writes the directory for the given realms on every run. A realm whose list fails keeps its block from the last file;
 * the failures are thrown after the file is written, for the log. A 429 with a short Retry-After (RETRY_WAIT_MAX) is
 * waited out and the realm asked once more; any other 429, or a retry that throws, stops the asking, and the next run
 * starts from the first realm this one did not ask.
 */
export async function refreshGuildDirectory(options: {
  realms: string[]; endpoint: string; addonsDir: string; current: () => boolean; fetch?: typeof fetch; now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}) {
  const dir = join(options.addonsDir, ADDON);
  const previous = previousRows(join(dir, `${ADDON}.lua`));
  const rows: string[] = [];
  const failures: string[] = [];
  const nowMs = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const realms = [...new Set(options.realms.map(realmKey))];
  const start = Math.max(0, realms.indexOf(resumeFrom.get(options.addonsDir) ?? ""));
  const order = [...realms.slice(start), ...realms.slice(0, start)];
  let stoppedAt: number | null = null;
  for (const [index, realm] of order.entries()) {
    if (!options.current()) return;
    const key = luaString(realm);
    const keep = (why: string) => {
      failures.push(`${realm}: ${why}`);
      const row = previous.get(key);
      if (row) rows.push(row);
    };
    if (stoppedAt !== null) { keep("not asked after HTTP 429"); continue; }
    try {
      const url = new URL("/api/progression/guilds", options.endpoint);
      url.searchParams.set("realm", realm);
      const ask = () => (options.fetch ?? fetch)(url, { redirect: "error", signal: AbortSignal.timeout(15_000) });
      let response = await ask();
      const wait = response.status === 429 ? retryAfter(response, nowMs()) : null;
      if (wait !== null && wait <= RETRY_WAIT_MAX) {
        await sleep(wait * 1000);
        if (!options.current()) return;
        // A retry that fails outright is the site still turning us away: stop, as a second 429 would.
        response = await ask().catch((err: unknown) => { stoppedAt = index; throw err; });
      }
      if (response.status === 404) continue;
      if (!response.ok) {
        if (response.status === 429) stoppedAt = index;
        keep(`HTTP ${response.status}`);
        continue;
      }
      const body = await response.text();
      if (Buffer.byteLength(body) > MAX_BYTES) throw new Error("exceeds size limit");
      const now = Math.floor(nowMs() / 1000);
      const data = parseDirectory(JSON.parse(body), now);
      const generatedAt = data.generatedAt ?? now;
      const asOf = data.asOf === null ? "nil" : luaString(data.asOf);
      rows.push(`[${key}]={generatedAt=${generatedAt},expiresAt=${generatedAt + DAY},asOf=${asOf},capped=${data.capped},guilds={\n` +
        `${data.guilds.map(render).join(",\n")}\n}}`);
    } catch (err) {
      keep(err instanceof Error ? err.message : String(err));
    }
  }
  if (!options.current()) return;
  if (stoppedAt === null) resumeFrom.delete(options.addonsDir);
  else resumeFrom.set(options.addonsDir, order[(stoppedAt + 1) % order.length]!);
  mkdirSync(dir, { recursive: true });
  for (const [file, body] of [
    [`${ADDON}.lua`, `${HEAD}${rows.join(",\n")}${TAIL}`],
    [`${ADDON}.toc`, `## Interface: 16001\n## Title: Everloot Guild Directory\n## Notes: Public guild summaries refreshed by Everloot Desktop.\n${ADDON}.lua\n`],
  ] as const) {
    const path = join(dir, file);
    writeFileSync(`${path}.tmp`, body);
    renameSync(`${path}.tmp`, path);
  }
  if (failures.length) throw new Error(`kept the last list where there was one; ${failures.join("; ")}`);
}
